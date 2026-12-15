#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
텔레그램 과거 백필(TGBACK ①, 요청 #4524) — 사용자 PC에서 돌리는 '과거 거슬러 읽기' 스크립트.

하는 일
  설정 파일에 적은 방마다 [시작 날짜, 끝 날짜] 구간의 옛 메시지를 텔레그램에서 거슬러 읽어,
  지금 수집기와 같은 자리·같은 모양으로 저장한다.
    <out_root>/<방 폴더>/messages/<YYYY-MM>/<message_id>.json   (메시지 1개 = 파일 1개, "backfill": true)
    <out_root>/<방 폴더>/files/<YYYY-MM>/<message_id>_<원래 이름>  (문서 첨부만: hwp·pdf·엑셀·발표자료 등)
  사진·영상·음성은 받지 않는다(JSON에 media_type만 남긴다). 메시지 기록은 전부 남긴다.

지키는 것
  - 이미 있는 메시지 파일·첨부는 건드리지 않는다(방 + 메시지 번호가 같은 파일이 있으면 건너뜀 = 중복 방지).
  - 방마다 '어디까지 거슬러 읽었는지'(가장 오래 읽은 메시지 번호)를 상태 파일에 적는다. 멈췄다 다시 돌리면 거기서 이어 한다.
  - 텔레그램이 기다리라고 하면(FLOOD_WAIT) 그만큼 기다렸다가 같은 자리에서 다시 한다. 몇 번·몇 초 기다렸는지 센다.
  - 방 폴더는 수집기가 이미 만든 폴더(이름이 '<방 번호>_'로 시작)를 찾아 쓴다. 없으면 멈춘다(설정의 folder로 직접 지정 가능).
  - 결과 기록(측정 파일)에는 개수·용량·시간만 적는다. 방 이름·방 번호·글·사람은 적지 않는다(방은 설정 순번으로만).
  - 방 이름·계정·폴더 경로·api 값은 저장소에 쓰지 않는다. 설정 파일은 사용자 PC에만 둔다(*.local.json은 git이 무시).

쓰는 법(자세한 순서: docs/ops/tg-backfill.md)
  python tg_backfill.py --config backfill.local.json --measure   # 쓰지 않고 세기만(메시지 수·문서 수·문서 용량·시간)
  python tg_backfill.py --config backfill.local.json             # 실제로 저장
  python tg_backfill.py --config backfill.local.json --status    # 상태 파일만 보기(숫자)

  텔레그램 앱 값(api_id·api_hash)은 환경 변수 TG_API_ID·TG_API_HASH로만 받는다(파일·명령 인자에 쓰지 않음).
  필요한 라이브러리: pip install telethon  (선택: pip install cryptg — 첨부 받기가 빨라짐)
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import shutil
import sys
import tempfile
import time
from datetime import date, datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))

# 문서로 보고 받는 확장자(앱 스크립트 TG_ARCHIVE_DOC_EXT와 같은 목록). 그 밖(사진·영상·음성·압축 등)은 받지 않는다.
DOC_EXT = (
    "hwp", "hwpx", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
    "txt", "rtf", "odt", "ods", "odp", "csv", "md",
)
PAGE_SIZE = 100            # messages.getHistory 한 번에 받는 최대 수(텔레그램 문서: 보통 1~100)
DEFAULT_PAUSE = 1.0        # 쪽 사이 쉬는 초(Telethon 문서: 3000개 넘게 읽으면 기본 1초씩 쉰다)
STATE_SAVE_EVERY = 200     # 메시지 이만큼마다 상태 저장
MAX_FILE_BYTES = 200 * 1024 * 1024   # 문서 하나가 이보다 크면 받지 않고 개수만 센다(설정 max_file_mb로 바꿈)
NAME_BAD = re.compile(r'[\\/:*?"<>|\x00-\x1f\x7f]')


# ── 순수 함수(텔레그램·디스크 없음, tests/security/tg-backfill-script.test.mjs가 시험) ─────────────────────

def parse_day(value: str) -> date:
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("날짜는 YYYY-MM-DD")
    return date.fromisoformat(value)


def range_bounds(day_from: str, day_to: str) -> tuple[datetime, datetime]:
    """한국 날짜 [from, to] → UTC 시각 [시작, 끝+1일) 경계. from > to면 오류."""
    a, b = parse_day(day_from), parse_day(day_to)
    if a > b:
        raise ValueError("시작 날짜가 끝 날짜보다 늦다")
    start = datetime(a.year, a.month, a.day, tzinfo=KST).astimezone(timezone.utc)
    end = (datetime(b.year, b.month, b.day, tzinfo=KST) + timedelta(days=1)).astimezone(timezone.utc)
    return start, end


def month_of(dt_utc: datetime, tz: str = "kst") -> str:
    """메시지 시각 → 달 폴더 이름(YYYY-MM). 수집기가 어느 시간대로 달을 나누는지는 설정 month_tz로 맞춘다."""
    d = dt_utc.astimezone(KST if tz == "kst" else timezone.utc)
    return f"{d.year:04d}-{d.month:02d}"


def ext_of(name: str | None) -> str:
    m = re.search(r"\.([A-Za-z0-9]{1,8})$", name or "")
    return m.group(1).lower() if m else ""


def is_doc(name: str | None, doc_ext=DOC_EXT) -> bool:
    return ext_of(name) in doc_ext


def safe_name(name: str, limit: int = 120) -> str:
    """첨부 이름을 파일 이름으로 쓸 수 있게(경로 글자·제어문자 제거, 길이 제한). 확장자는 남긴다."""
    s = NAME_BAD.sub("_", str(name or "")).strip().strip(".") or "file"
    if len(s) <= limit:
        return s
    ext = ext_of(s)
    keep = limit - (len(ext) + 1 if ext else 0)
    return s[:keep] + ("." + ext if ext else "")


def iso_utc(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S+00:00")


def iso_kst(dt: datetime) -> str:
    return dt.astimezone(KST).strftime("%Y-%m-%dT%H:%M:%S+09:00")


def build_record(m: dict, chat: dict, attachment_path: str | None, month_tz: str = "kst") -> dict:
    """
    정리된 메시지(m: normalize_message 결과) → 수집기와 같은 칸의 JSON + "backfill": true.
    보낸 사람(sender_id)·전달 여부(forwarded)와 전달 원본(forward_from_id·forward_from_name·forward_date_utc)을 메시지마다 남긴다.
    """
    dt = m["date"]
    rec = {
        "message_id": m["id"],
        "date_utc": iso_utc(dt),
        "date_kst": iso_kst(dt),
        "edit_date_utc": iso_utc(m.get("edit_date")),
        "chat_peer_id": chat.get("peer_id"),
        "chat_entity_id": chat.get("entity_id"),
        "chat_name": chat.get("name"),
        "chat_kind": chat.get("kind"),
        "sender_id": m.get("sender_id"),
        "sender_name": m.get("sender_name") or None,
        "sender_is_self": bool(m.get("out")),
        "out": bool(m.get("out")),
        "text": m.get("text") or "",
        "reply_to_message_id": m.get("reply_to"),
        "grouped_id": m.get("grouped_id"),
        "forwarded": bool(m.get("forwarded")),
        "forward_from_id": m.get("forward_from_id"),
        "forward_from_name": m.get("forward_from_name") or None,
        "forward_date_utc": iso_utc(m.get("forward_date")),
        "service_action": m.get("service_action"),
        "media_type": m.get("media_type"),
        "original_filename": m.get("file_name"),
        "file_extension": ext_of(m.get("file_name")) or None,
        "file_size": m.get("file_size"),
        "attachment_path": attachment_path,
        "attachment_pending": False,
        "attachment_skipped": m.get("skip_reason"),
        "backfill": True,
        "backfill_kind": "history",   # 수집기의 원래 backfill 칸과 구분(앱 스크립트는 이 값이 있을 때만 서버에 백필로 알린다)
        "backfill_month": month_of(dt, month_tz),
    }
    return rec


def plan_attachment(m: dict, doc_ext=DOC_EXT, max_bytes: int = MAX_FILE_BYTES) -> str | None:
    """첨부를 받을지: None이면 받는다. 아니면 받지 않는 이유(no_media·photo·video·audio·not_doc·too_big)."""
    kind = m.get("media_type")
    if not kind:
        return "no_media"
    if kind in ("photo", "video", "video_note", "animation", "sticker", "voice", "audio"):
        return {"video_note": "video", "animation": "video", "sticker": "photo", "voice": "audio"}.get(kind, kind)
    if not is_doc(m.get("file_name"), doc_ext):
        return "not_doc"
    size = m.get("file_size")
    if isinstance(size, int) and size > max_bytes:
        return "too_big"
    return None


def room_state_key(room_index: int, day_from: str, day_to: str) -> str:
    """상태 열쇠: 설정 순번 + 구간. 구간을 바꾸면 새로 시작한다(옛 구간 기록은 남김)."""
    return f"{room_index}:{day_from}:{day_to}"


def next_offset(state: dict | None) -> int:
    """이어 읽을 자리: 지금까지 읽은 가장 오래된 메시지 번호(그보다 작은 번호부터 읽는다). 처음이면 0(끝 날짜 기준으로 시작)."""
    if not state:
        return 0
    v = state.get("oldest_id")
    return int(v) if isinstance(v, int) and v > 0 else 0


def blank_stats() -> dict:
    return {
        "seconds": 0.0, "pages": 0, "messages_seen": 0, "messages_written": 0, "skipped_existing": 0, "service": 0,
        "json_bytes": 0, "docs": 0, "docs_downloaded": 0, "doc_bytes": 0, "docs_too_big": 0, "docs_existing": 0,
        "media_skipped": {"photo": 0, "video": 0, "audio": 0, "not_doc": 0},
        "forwarded": 0, "own": 0, "flood_waits": 0, "flood_wait_seconds": 0,
    }


def add_stats(total: dict, part: dict) -> dict:
    for k, v in part.items():
        if isinstance(v, dict):
            total.setdefault(k, {})
            for kk, vv in v.items():
                total[k][kk] = total[k].get(kk, 0) + vv
        else:
            total[k] = total.get(k, 0) + v
    return total


def load_config(text: str) -> dict:
    """설정 검사. rooms: [{id(방 번호, 숫자), from, to, folder?}] 1~20개. 그 밖의 칸은 out_root·state_path·session·month_tz·max_file_mb·pause."""
    cfg = json.loads(text)
    if not isinstance(cfg, dict):
        raise ValueError("설정은 객체")
    rooms = cfg.get("rooms")
    if not isinstance(rooms, list) or not 1 <= len(rooms) <= 20:
        raise ValueError("rooms는 1~20개")
    for r in rooms:
        if not isinstance(r, dict) or not isinstance(r.get("id"), int):
            raise ValueError("rooms[].id는 숫자(방 번호)")
        range_bounds(r.get("from"), r.get("to"))
        if "folder" in r and (not isinstance(r["folder"], str) or "/" in r["folder"] or "\\" in r["folder"]):
            raise ValueError("rooms[].folder는 폴더 이름 하나")
    if not isinstance(cfg.get("out_root"), str) or not cfg["out_root"]:
        raise ValueError("out_root(원문 폴더 경로)가 필요")
    if cfg.get("month_tz", "kst") not in ("kst", "utc"):
        raise ValueError("month_tz는 kst 또는 utc")
    return cfg


# ── 텔레그램 메시지 → 정리된 dict(Telethon 객체를 다루는 유일한 곳) ───────────────────────────────

def normalize_message(msg) -> dict:  # pragma: no cover - Telethon 객체가 필요
    media_type, file_name, file_size = None, None, None
    if getattr(msg, "photo", None):
        media_type = "photo"
    elif getattr(msg, "video_note", None):
        media_type = "video_note"
    elif getattr(msg, "gif", None):
        media_type = "animation"
    elif getattr(msg, "video", None):
        media_type = "video"
    elif getattr(msg, "voice", None):
        media_type = "voice"
    elif getattr(msg, "audio", None):
        media_type = "audio"
    elif getattr(msg, "sticker", None):
        media_type = "sticker"
    elif getattr(msg, "document", None):
        media_type = "document"
    elif getattr(msg, "media", None) is not None:
        media_type = "other"
    f = getattr(msg, "file", None)
    if f is not None and media_type:
        file_name = getattr(f, "name", None)
        file_size = getattr(f, "size", None)
    fwd = getattr(msg, "fwd_from", None)
    fwd_id = None
    if fwd is not None and getattr(fwd, "from_id", None) is not None:
        pid = fwd.from_id
        fwd_id = getattr(pid, "user_id", None) or getattr(pid, "channel_id", None) or getattr(pid, "chat_id", None)
    reply = getattr(msg, "reply_to", None)
    sender = getattr(msg, "sender", None)
    sname = None
    if sender is not None:
        sname = " ".join(x for x in (getattr(sender, "first_name", None), getattr(sender, "last_name", None)) if x) or getattr(sender, "title", None)
    action = getattr(msg, "action", None)
    return {
        "id": msg.id, "date": msg.date, "edit_date": getattr(msg, "edit_date", None),
        "sender_id": getattr(msg, "sender_id", None), "sender_name": sname, "out": bool(getattr(msg, "out", False)),
        "text": getattr(msg, "message", None) or "", "reply_to": getattr(reply, "reply_to_msg_id", None) if reply else None,
        "grouped_id": getattr(msg, "grouped_id", None),
        "forwarded": fwd is not None, "forward_from_id": fwd_id, "forward_from_name": getattr(fwd, "from_name", None) if fwd else None,
        "forward_date": getattr(fwd, "date", None) if fwd else None,
        "service_action": type(action).__name__ if action is not None else None,
        "media_type": media_type, "file_name": file_name, "file_size": file_size,
    }


# ── 디스크 ────────────────────────────────────────────────────────────────────────────────

def find_room_folder(out_root: str, room: dict) -> str:
    if room.get("folder"):
        p = os.path.join(out_root, room["folder"])
        if not os.path.isdir(p):
            raise SystemExit("설정의 folder가 원문 폴더 안에 없습니다(방 순번만 확인하세요).")
        return p
    prefix = f"{room['id']}_"
    hits = [n for n in os.listdir(out_root) if n.startswith(prefix) and os.path.isdir(os.path.join(out_root, n))]
    if len(hits) != 1:
        raise SystemExit("방 폴더를 하나로 찾지 못했습니다(없거나 둘 이상). 설정에 folder를 직접 적어 주세요.")
    return os.path.join(out_root, hits[0])


def write_json_new(path: str, obj: dict) -> int:
    """없을 때만 쓴다(있으면 0). 임시 파일에 쓴 뒤 옮겨, 반쯤 쓴 파일이 동기화되지 않게 한다."""
    if os.path.exists(path):
        return 0
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = json.dumps(obj, ensure_ascii=False, indent=1).encode("utf-8")
    fd, tmp = tempfile.mkstemp(prefix=".tgbf-", dir=tempfile.gettempdir())
    with os.fdopen(fd, "wb") as fh:
        fh.write(data)
    shutil.move(tmp, path)
    return len(data)


def existing_attachment(folder: str, msg_id: int) -> str | None:
    if not os.path.isdir(folder):
        return None
    pre = f"{msg_id}_"
    for n in os.listdir(folder):
        if n.startswith(pre):
            return n
    return None


def load_state(path: str) -> dict:
    try:
        with open(path, "r", encoding="utf-8") as fh:
            st = json.load(fh)
        return st if isinstance(st, dict) else {}
    except FileNotFoundError:
        return {}


def save_state(path: str, st: dict) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(st, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


# ── 실행 ─────────────────────────────────────────────────────────────────────────────────

async def with_flood(fn, stats: dict, log):  # pragma: no cover - 텔레그램 필요
    from telethon.errors import FloodWaitError
    while True:
        try:
            return await fn()
        except FloodWaitError as e:
            wait = int(getattr(e, "seconds", 0) or 0) + 1
            stats["flood_waits"] += 1
            stats["flood_wait_seconds"] += wait
            log(f"  텔레그램이 {wait}초 기다리라고 함(FLOOD_WAIT {stats['flood_waits']}번째). 기다렸다 같은 자리에서 이어 함.")
            if wait > 6 * 3600:
                raise SystemExit("기다림이 6시간을 넘어 멈춥니다. 다음 날 다시 실행하면 이어서 합니다.")
            await asyncio.sleep(wait)


async def run_room(client, cfg, idx, room, state, state_path, measure, log):  # pragma: no cover - 텔레그램 필요
    start_utc, end_utc = range_bounds(room["from"], room["to"])
    key = room_state_key(idx, room["from"], room["to"])
    rs = state.setdefault("rooms", {}).setdefault(key, {"oldest_id": 0, "done": False})
    if rs.get("done") and not measure:
        log(f"방 {idx}: 이미 끝난 구간 — 건너뜀")
        return blank_stats()
    month_tz = cfg.get("month_tz", "kst")
    max_bytes = int(cfg.get("max_file_mb", MAX_FILE_BYTES // (1024 * 1024))) * 1024 * 1024
    pause = float(cfg.get("pause", DEFAULT_PAUSE))
    room_dir = None if measure else find_room_folder(cfg["out_root"], room)
    stats = blank_stats()
    t0 = time.monotonic()
    entity = await with_flood(lambda: client.get_entity(room["id"]), stats, log)
    # 앱 스크립트 tgFeedChatKindOf와 같은 값: 1:1 = user, 채널·슈퍼그룹(Channel) = channel, 옛 작은 그룹(Chat) = group
    cls = entity.__class__.__name__
    kind = "user" if cls == "User" else ("channel" if cls == "Channel" else "group")
    chat = {"peer_id": room["id"], "entity_id": getattr(entity, "id", None), "kind": kind,
            "name": getattr(entity, "title", None) or " ".join(x for x in (getattr(entity, "first_name", None), getattr(entity, "last_name", None)) if x)}
    offset_id = 0 if measure else next_offset(rs)
    since_save = 0
    while True:
        page = await with_flood(lambda: client.get_messages(entity, limit=PAGE_SIZE, offset_id=offset_id,
                                                            offset_date=None if offset_id else end_utc), stats, log)
        stats["pages"] += 1
        if not page:
            break
        reached_start = False
        for msg in page:
            offset_id = msg.id
            if msg.date < start_utc:
                reached_start = True
                break
            if msg.date >= end_utc:
                continue
            m = normalize_message(msg)
            stats["messages_seen"] += 1
            if m["service_action"]:
                stats["service"] += 1
            if m["forwarded"]:
                stats["forwarded"] += 1
            if m["out"]:
                stats["own"] += 1
            skip = plan_attachment(m, tuple(cfg.get("doc_ext", DOC_EXT)), max_bytes)
            m["skip_reason"] = None if skip in (None, "no_media") else skip
            if skip in stats["media_skipped"]:
                stats["media_skipped"][skip] += 1
            if skip is None or skip == "too_big":
                stats["docs"] += 1
                if skip == "too_big":
                    stats["docs_too_big"] += 1
            month = month_of(m["date"], month_tz)
            if measure:
                if skip is None:
                    stats["doc_bytes"] += int(m.get("file_size") or 0)
                continue
            json_path = os.path.join(room_dir, "messages", month, f"{m['id']}.json")
            if os.path.exists(json_path):
                stats["skipped_existing"] += 1
                continue
            att_rel = None
            if skip is None:
                files_dir = os.path.join(room_dir, "files", month)
                have = existing_attachment(files_dir, m["id"])
                if have:
                    stats["docs_existing"] += 1
                    att_rel = f"files/{month}/{have}"
                else:
                    fname = f"{m['id']}_{safe_name(m.get('file_name') or 'file')}"
                    os.makedirs(files_dir, exist_ok=True)
                    tmp_dir = tempfile.mkdtemp(prefix=".tgbf-")
                    tmp_path = os.path.join(tmp_dir, fname)
                    got = await with_flood(lambda: client.download_media(msg, file=tmp_path), stats, log)
                    if got and os.path.exists(tmp_path):
                        stats["docs_downloaded"] += 1
                        stats["doc_bytes"] += os.path.getsize(tmp_path)
                        shutil.move(tmp_path, os.path.join(files_dir, fname))
                        att_rel = f"files/{month}/{fname}"
                    shutil.rmtree(tmp_dir, ignore_errors=True)
            n = write_json_new(json_path, build_record(m, chat, att_rel, month_tz))
            if n:
                stats["messages_written"] += 1
                stats["json_bytes"] += n
            since_save += 1
            if since_save >= STATE_SAVE_EVERY:
                rs["oldest_id"] = m["id"]
                save_state(state_path, state)
                since_save = 0
        if not measure:
            rs["oldest_id"] = offset_id
            save_state(state_path, state)
        if reached_start or len(page) < PAGE_SIZE:
            break
        await asyncio.sleep(pause)
    if not measure:
        rs["done"] = True
        save_state(state_path, state)
    stats["seconds"] = round(time.monotonic() - t0, 1)
    return stats


async def main_async(args) -> int:  # pragma: no cover - 텔레그램 필요
    with open(args.config, "r", encoding="utf-8") as fh:
        cfg = load_config(fh.read())
    state_path = cfg.get("state_path") or os.path.join(os.path.dirname(os.path.abspath(args.config)), "tg_backfill_state.local.json")
    state = load_state(state_path)
    if args.status:
        rooms = state.get("rooms", {})
        print(json.dumps({"구간": len(rooms), "끝남": sum(1 for v in rooms.values() if v.get("done"))}, ensure_ascii=False))
        return 0
    api_id, api_hash = os.environ.get("TG_API_ID", ""), os.environ.get("TG_API_HASH", "")
    if not api_id.isdigit() or not api_hash:
        print("환경 변수 TG_API_ID·TG_API_HASH가 필요합니다(값은 화면·파일에 쓰지 마세요).")
        return 2
    from telethon import TelegramClient
    session = cfg.get("session") or os.path.join(os.path.dirname(os.path.abspath(args.config)), "tg_backfill.session")
    client = TelegramClient(session, int(api_id), api_hash)
    client.flood_sleep_threshold = 0   # FLOOD_WAIT을 직접 받아 센다(with_flood)
    log = print
    total = blank_stats()
    per_room = []
    async with client:
        for idx, room in enumerate(cfg["rooms"], 1):
            log(f"방 {idx} 시작({room['from']} ~ {room['to']}){' — 세기만' if args.measure else ''}")
            st = await run_room(client, cfg, idx, room, state, state_path, args.measure, log)
            per_room.append({"room": idx, "from": room["from"], "to": room["to"], **st})
            add_stats(total, {k: v for k, v in st.items()})
            log(f"방 {idx} 끝: 메시지 {st['messages_seen']}개 · 문서 {st['docs']}개 · 문서 용량 {st['doc_bytes']}B · {st['seconds']}초 · 기다림 {st['flood_waits']}번")
    report = {"at": datetime.now(KST).strftime("%Y-%m-%d %H:%M"), "mode": "measure" if args.measure else "write", "rooms": per_room, "total": total}
    out = args.report or os.path.join(os.path.dirname(os.path.abspath(args.config)), "tg_backfill_report.local.json")
    prev = []
    try:
        with open(out, "r", encoding="utf-8") as fh:
            prev = json.load(fh)
    except (FileNotFoundError, ValueError):
        prev = []
    prev = prev if isinstance(prev, list) else []
    prev.append(report)
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(prev, fh, ensure_ascii=False, indent=1)
    log("측정 기록(숫자만)을 저장했습니다: " + os.path.basename(out))
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description="텔레그램 과거 백필(TGBACK)")
    p.add_argument("--config", required=True)
    p.add_argument("--measure", action="store_true", help="쓰지 않고 세기만")
    p.add_argument("--status", action="store_true", help="상태 파일 숫자만 보기")
    p.add_argument("--report", help="측정 기록 파일 경로(기본: 설정 옆 tg_backfill_report.local.json)")
    args = p.parse_args()
    return asyncio.run(main_async(args))


if __name__ == "__main__":
    sys.exit(main())
