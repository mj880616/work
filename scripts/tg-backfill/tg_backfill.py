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
  - 방 폴더는 수집기가 이미 만든 폴더(이름이 '<방 번호>_'로 시작)를 찾아 쓴다. 없으면 그 방은 건너뛴다(설정의 folder로 직접 지정 가능).
  - (TGBACK ②) 시작할 때 대화 목록을 한 번 읽어 방 찾기 캐시를 채운다(새 로그인 세션은 단체방·채널을 번호만으로 못 찾음).
    그래도 못 찾는 방은 건너뛰고 순번으로만 적는다.
  - (TGBACK ②) 방 여러 곳 × 해 여러 개: 설정 from~to를 해마다 나눠 최근 해부터 돈다. 해마다 상태·결과 한 줄(로그 파일)을 남긴다.
  - (TGBACK ②) 시간 창(기본 한국 0~6시) 밖이면 시작하지 않고, 도는 중에 창이 닫히면 상태를 저장하고 멈춘다(다음에 이어 함).
  - 드라이브 폴더(수집 원문 폴더)에만 쓴다. 앱·서버로는 아무것도 보내지 않는다(사용자 결정 12/16). 원장 후보 생성에도 넣지 않는다.
  - 결과 기록(측정 파일)에는 개수·용량·시간만 적는다. 방 이름·방 번호·글·사람은 적지 않는다(방은 설정 순번으로만).
  - 방 이름·계정·폴더 경로·api 값은 저장소에 쓰지 않는다. 설정 파일은 사용자 PC에만 둔다(*.local.json은 git이 무시).

쓰는 법(자세한 순서: docs/ops/tg-backfill.md)
  python tg_backfill.py --config backfill.local.json --measure   # 쓰지 않고 세기만(메시지 수·문서 수·문서 용량·시간)
  python tg_backfill.py --config backfill.local.json             # 실제로 저장
  python tg_backfill.py --config backfill.local.json --status    # 상태 파일만 보기(숫자)
  python tg_backfill.py --config backfill.local.json --ignore-window   # 이번 한 번만 시간 창 무시

  텔레그램 앱 값(api_id·api_hash)은 환경 변수 TG_API_ID·TG_API_HASH 또는 Windows 자격 증명(설정 credential, keyring)으로만 받는다
  (파일·명령 인자에 쓰지 않음).
  필요한 라이브러리: pip install telethon  (선택: pip install cryptg — 첨부 받기가 빨라짐, pip install keyring — 자격 증명 읽기)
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


def room_state_key(room_id: int, day_from: str, day_to: str) -> str:
    """상태 열쇠: 방 번호 + 구간(한 해). 설정의 방 순서를 바꿔도 이어 한다. 상태 파일은 사용자 PC에만 있다(*.local.json)."""
    return f"{room_id}:{day_from}:{day_to}"


def year_segments(day_from: str, day_to: str) -> list[tuple[str, str]]:
    """구간 [from, to]를 해마다 나눈다(최근 해부터 옛 해로). 해마다 따로 상태·결과 한 줄을 남겨, 끊겨도 해 단위로 이어 한다."""
    a, b = parse_day(day_from), parse_day(day_to)
    if a > b:
        raise ValueError("시작 날짜가 끝 날짜보다 늦다")
    out = []
    for y in range(b.year, a.year - 1, -1):
        f = max(a, date(y, 1, 1))
        t = min(b, date(y, 12, 31))
        out.append((f.isoformat(), t.isoformat()))
    return out


DEFAULT_WINDOW = (0, 6)   # 한국 시각 0시 ≤ 지금 < 6시에만 돈다(수집기 7~23시 매시와 겹치지 않게). 설정 window로 바꾸거나 null로 끈다.


def parse_window(value=DEFAULT_WINDOW):
    """설정 window → (시작 시, 끝 시) 또는 None(시간 제한 없음). {"start":0,"end":6} 또는 [0,6]. 끝 시는 포함하지 않는다. 시작 > 끝이면 자정을 넘는 창(예: 22~6)."""
    if value is None or value is False:
        return None
    if isinstance(value, dict):
        value = (value.get("start"), value.get("end"))
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise ValueError("window는 {\"start\": 시, \"end\": 시} 또는 null")
    a, b = value
    if not all(isinstance(x, int) and not isinstance(x, bool) and 0 <= x <= 24 for x in (a, b)) or a == b:
        raise ValueError("window 시각은 0~24 숫자, 시작과 끝이 달라야 함")
    return (a, b)


def in_window(now: datetime, window) -> bool:
    """지금(어느 시간대든) 한국 시각이 시간 창 안인가. window None이면 늘 참."""
    if window is None:
        return True
    a, b = window
    h = now.astimezone(KST).hour
    return a <= h < b if a < b else (h >= a or h < b)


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
    """설정 검사. rooms: [{id(방 번호, 숫자), from, to, folder?}] 1~20개(from~to가 여러 해면 해마다 나눠 돈다).
    그 밖의 칸은 out_root·state_path·session·month_tz·max_file_mb·pause·window(기본 0~6시, null이면 시간 제한 없음)."""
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
    cfg["window"] = parse_window(cfg["window"]) if "window" in cfg else DEFAULT_WINDOW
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

def find_room_folder(out_root: str, room: dict) -> str | None:
    """방 폴더(수집기가 만든 '<방 번호>_…' 폴더 또는 설정 folder). 하나로 찾지 못하면 None(그 방은 건너뜀)."""
    if room.get("folder"):
        p = os.path.join(out_root, room["folder"])
        return p if os.path.isdir(p) else None
    if not os.path.isdir(out_root):
        return None
    prefix = f"{room['id']}_"
    hits = [n for n in os.listdir(out_root) if n.startswith(prefix) and os.path.isdir(os.path.join(out_root, n))]
    return os.path.join(out_root, hits[0]) if len(hits) == 1 else None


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
# 텔레그램 클라이언트는 아래 메서드만 쓴다(시험은 같은 이름의 가짜 클라이언트로 돈다):
#   get_dialogs(limit=None) · get_entity(id) · get_messages(entity, limit=, offset_id=, offset_date=) · download_media(msg, file=)
# 텔레그램·디스크에 지우기·보내기는 없다. 앱·서버로도 보내지 않는다(드라이브 폴더에만 쓴다, 사용자 결정 12/16).

class WindowClosed(Exception):
    """시간 창이 닫혀 멈춤(상태는 저장됨, 다음에 같은 명령으로 이어 함)."""


def _flood_error_class():
    try:
        from telethon.errors import FloodWaitError  # type: ignore
        return FloodWaitError
    except ImportError:   # 시험(텔레그램 라이브러리 없음)
        class _NoFlood(Exception):
            seconds = 0
        return _NoFlood


async def with_flood(fn, stats: dict, log, sleep=asyncio.sleep):
    flood = _flood_error_class()
    while True:
        try:
            return await fn()
        except flood as e:
            wait = int(getattr(e, "seconds", 0) or 0) + 1
            stats["flood_waits"] += 1
            stats["flood_wait_seconds"] += wait
            log(f"  텔레그램이 {wait}초 기다리라고 함(FLOOD_WAIT {stats['flood_waits']}번째). 기다렸다 같은 자리에서 이어 함.")
            if wait > 6 * 3600:
                raise SystemExit("기다림이 6시간을 넘어 멈춥니다. 다음 날 다시 실행하면 이어서 합니다.")
            await sleep(wait)


def _peer_key(value) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


async def warm_dialogs(client, stats: dict, log) -> dict:
    """
    대화 목록을 한 번 읽는다. 새 로그인 세션은 대화 캐시가 비어 있어 단체방·채널을 번호만으로 못 찾는다(get_entity 실패).
    목록을 읽으면 Telethon이 세션에 방 정보를 채우고, 여기서도 '방 번호 → 방' 표를 만들어 둔다(표준 번호·내부 번호 둘 다).
    """
    dialogs = await with_flood(lambda: client.get_dialogs(limit=None), stats, log)
    table = {}
    for d in dialogs or []:
        ent = getattr(d, "entity", None)
        if ent is None:
            continue
        for k in (_peer_key(getattr(d, "id", None)), _peer_key(getattr(ent, "id", None))):
            if k is not None:
                table.setdefault(k, ent)
    log(f"대화 목록 {len(dialogs or [])}개를 읽었습니다(방 찾기 준비).")
    return table


async def resolve_entity(client, room_id: int, table: dict, stats: dict, log):
    """방 번호 → 방. 대화 목록 표 → get_entity 순서. 그래도 못 찾으면 None(그 방은 건너뜀)."""
    if room_id in table:
        return table[room_id]
    try:
        return await with_flood(lambda: client.get_entity(room_id), stats, log)
    except (ValueError, TypeError, KeyError):
        return None


def chat_info(room_id: int, entity) -> dict:
    # 앱 스크립트 tgFeedChatKindOf와 같은 값: 1:1 = user, 채널·슈퍼그룹(Channel) = channel, 옛 작은 그룹(Chat) = group
    cls = entity.__class__.__name__
    kind = "user" if cls == "User" else ("channel" if cls == "Channel" else "group")
    return {"peer_id": room_id, "entity_id": getattr(entity, "id", None), "kind": kind,
            "name": getattr(entity, "title", None) or " ".join(x for x in (getattr(entity, "first_name", None), getattr(entity, "last_name", None)) if x)}


async def run_segment(client, cfg, entity, chat, room_dir, seg_from, seg_to, rs, state, state_path, measure, log,
                      now=None, sleep=asyncio.sleep) -> dict:
    """방 하나·구간 하나(보통 한 해). 쪽마다 시간 창을 보고, 닫히면 상태를 저장하고 WindowClosed를 던진다."""
    now = now or (lambda: datetime.now(timezone.utc))
    start_utc, end_utc = range_bounds(seg_from, seg_to)
    month_tz = cfg.get("month_tz", "kst")
    max_bytes = int(cfg.get("max_file_mb", MAX_FILE_BYTES // (1024 * 1024))) * 1024 * 1024
    pause = float(cfg.get("pause", DEFAULT_PAUSE))
    window = cfg.get("window", DEFAULT_WINDOW)
    stats = blank_stats()
    t0 = time.monotonic()
    offset_id = 0 if measure else next_offset(rs)
    since_save = 0

    def finish():
        stats["seconds"] = round(time.monotonic() - t0, 1)
        return stats

    while True:
        if not in_window(now(), window):
            if not measure:
                rs["oldest_id"] = offset_id
                save_state(state_path, state)
            finish()
            raise WindowClosed(stats)
        page = await with_flood(lambda: client.get_messages(entity, limit=PAGE_SIZE, offset_id=offset_id,
                                                            offset_date=None if offset_id else end_utc), stats, log, sleep)
        stats["pages"] += 1
        if not page:
            break
        reached_start = False
        for msg in page:
            if msg.date < start_utc:
                reached_start = True
                break
            offset_id = msg.id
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
                    got = await with_flood(lambda: client.download_media(msg, file=tmp_path), stats, log, sleep)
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
        await sleep(pause)
    if not measure:
        rs["done"] = True
        save_state(state_path, state)
    return finish()


def segment_line(idx: int, seg_from: str, seg_to: str, st: dict) -> str:
    """방·해마다 결과 한 줄(숫자만: 시간·메시지·문서·용량·기다림). 방 이름·번호는 쓰지 않는다."""
    span = seg_from[:4] + "년" if seg_from[5:] == "01-01" and seg_to[5:] == "12-31" and seg_from[:4] == seg_to[:4] else f"{seg_from}~{seg_to}"
    mb = st.get("doc_bytes", 0) / (1024 * 1024)
    return (f"방 {idx} · {span}: {st.get('seconds', 0)}초 · 메시지 {st.get('messages_seen', 0)}개"
            f"(새로 씀 {st.get('messages_written', 0)}, 이미 있음 {st.get('skipped_existing', 0)}) · 문서 {st.get('docs', 0)}개"
            f" · 문서 용량 {mb:.1f}MB · 기다림 {st.get('flood_waits', 0)}번")


async def run_all(client, cfg, state, state_path, measure, log, now=None, sleep=asyncio.sleep) -> dict:
    """
    설정의 방을 차례로, 방마다 해를 최근부터 옛 해로 돈다.
      - 시작할 때 대화 목록을 한 번 읽어 방 찾기 캐시를 채운다.
      - 못 찾는 방·폴더 없는 방은 건너뛰고 순번으로만 적는다.
      - 이미 끝난 해(상태 파일 done)는 건너뛴다. 멈췄던 해는 읽던 자리부터 이어 한다. 이미 있는 메시지 파일은 건너뛴다.
      - 시간 창(기본 한국 0~6시)이 닫히면 상태를 저장하고 멈춘다.
    돌려주는 것: {"segments": [...], "skipped_rooms": [...], "stopped": None|"window", "total": {...}} (숫자·순번만).
    """
    now = now or (lambda: datetime.now(timezone.utc))
    window = cfg.get("window", DEFAULT_WINDOW)
    total = blank_stats()
    out = {"segments": [], "skipped_rooms": [], "stopped": None, "total": total}
    if not in_window(now(), window):
        out["stopped"] = "window"
        log(f"지금은 시간 창({window[0]}~{window[1]}시) 밖이라 시작하지 않습니다.")
        return out
    table = await warm_dialogs(client, total, log)
    rooms_state = state.setdefault("rooms", {})
    for idx, room in enumerate(cfg["rooms"], 1):
        entity = await resolve_entity(client, room["id"], table, total, log)
        if entity is None:
            out["skipped_rooms"].append({"room": idx, "reason": "not_found"})
            log(f"방 {idx}: 텔레그램에서 찾지 못함 — 건너뜀(대화 목록에 그 방이 있는지 확인)")
            continue
        room_dir = None
        if not measure:
            room_dir = find_room_folder(cfg["out_root"], room)
            if room_dir is None:
                out["skipped_rooms"].append({"room": idx, "reason": "folder"})
                log(f"방 {idx}: 원문 폴더 안에서 방 폴더를 하나로 찾지 못함 — 건너뜀(설정에 folder를 직접 적기)")
                continue
        chat = chat_info(room["id"], entity)
        for seg_from, seg_to in year_segments(room["from"], room["to"]):
            key = room_state_key(room["id"], seg_from, seg_to)
            rs = rooms_state.setdefault(key, {"oldest_id": 0, "done": False}) if not measure else {"oldest_id": 0, "done": False}
            if rs.get("done"):
                log(f"방 {idx} · {seg_from[:4]}년: 이미 끝남 — 건너뜀")
                continue
            log(f"방 {idx} · {seg_from}~{seg_to} 시작{' — 세기만' if measure else ''}")
            try:
                st = await run_segment(client, cfg, entity, chat, room_dir, seg_from, seg_to, rs, state, state_path, measure, log, now, sleep)
            except WindowClosed as e:
                st = e.args[0]
                out["segments"].append({"room": idx, "from": seg_from, "to": seg_to, "done": False, **st})
                add_stats(total, st)
                log(segment_line(idx, seg_from, seg_to, st) + " — 시간 창이 닫혀 멈춤(다음에 같은 명령으로 이어 함)")
                out["stopped"] = "window"
                return out
            out["segments"].append({"room": idx, "from": seg_from, "to": seg_to, "done": True, **st})
            add_stats(total, st)
            log(segment_line(idx, seg_from, seg_to, st))
    return out


def append_lines(path: str, lines: list[str]) -> None:
    with open(path, "a", encoding="utf-8") as fh:
        for ln in lines:
            fh.write(ln + "\n")


def api_values(cfg: dict, env=None, keyring_get=None) -> tuple[str, str]:
    """
    텔레그램 앱 값(api_id·api_hash). 1) 환경 변수 TG_API_ID·TG_API_HASH 2) 없으면 설정 credential
    {"service": 자격 증명 이름, "id_user": …, "hash_user": …}로 Windows 자격 증명 관리자에서 읽는다(keyring, 더블클릭 실행용).
    값은 이 프로세스 안에서만 쓰고 화면·파일에 쓰지 않는다.
    """
    env = os.environ if env is None else env
    a, h = env.get("TG_API_ID", ""), env.get("TG_API_HASH", "")
    if a and h:
        return a, h
    cred = cfg.get("credential")
    if not isinstance(cred, dict) or not all(isinstance(cred.get(k), str) and cred.get(k) for k in ("service", "id_user", "hash_user")):
        return a, h
    if keyring_get is None:
        try:
            import keyring  # type: ignore
        except ImportError:
            return a, h
        keyring_get = keyring.get_password
    return (keyring_get(cred["service"], cred["id_user"]) or "").strip(), (keyring_get(cred["service"], cred["hash_user"]) or "").strip()


async def main_async(args) -> int:  # pragma: no cover - 텔레그램 필요
    with open(args.config, "r", encoding="utf-8") as fh:
        cfg = load_config(fh.read())
    if args.ignore_window:
        cfg["window"] = None
    base = os.path.dirname(os.path.abspath(args.config))
    state_path = cfg.get("state_path") or os.path.join(base, "tg_backfill_state.local.json")
    state = load_state(state_path)
    if args.status:
        rooms = state.get("rooms", {})
        print(json.dumps({"구간": len(rooms), "끝남": sum(1 for v in rooms.values() if v.get("done"))}, ensure_ascii=False))
        return 0
    api_id, api_hash = api_values(cfg)
    if not api_id.isdigit() or not api_hash:
        print("텔레그램 앱 값이 없습니다: 환경 변수 TG_API_ID·TG_API_HASH 또는 설정 credential(Windows 자격 증명 이름)이 필요합니다(값은 화면·파일에 쓰지 마세요).")
        return 2
    from telethon import TelegramClient
    session = cfg.get("session") or os.path.join(base, "tg_backfill.session")
    client = TelegramClient(session, int(api_id), api_hash)
    client.flood_sleep_threshold = 0   # FLOOD_WAIT을 직접 받아 센다(with_flood)
    log_path = args.log or os.path.join(base, "tg_backfill_log.local.txt")
    stamp = datetime.now(KST).strftime("%Y-%m-%d %H:%M")

    def log(line: str) -> None:
        print(line, flush=True)
        append_lines(log_path, [f"[{datetime.now(KST).strftime('%m-%d %H:%M')}] {line}"])

    log(f"── {stamp} 시작({'세기만' if args.measure else '저장'}) ──")
    async with client:
        result = await run_all(client, cfg, state, state_path, args.measure, log)
    t = result["total"]
    log(f"모두: 메시지 {t['messages_seen']}개 · 문서 {t['docs']}개 · 문서 용량 {t['doc_bytes'] / (1024 * 1024):.1f}MB"
        f" · 기다림 {t['flood_waits']}번 · 건너뛴 방 {len(result['skipped_rooms'])}곳"
        + (" · 시간 창 밖이라 멈춤" if result["stopped"] else ""))
    report = {"at": stamp, "mode": "measure" if args.measure else "write", **result}
    out = args.report or os.path.join(base, "tg_backfill_report.local.json")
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
    p.add_argument("--ignore-window", action="store_true", help="시간 창(기본 0~6시)을 이번 한 번만 무시")
    p.add_argument("--report", help="측정 기록 파일 경로(기본: 설정 옆 tg_backfill_report.local.json)")
    p.add_argument("--log", help="결과 줄 기록 파일(기본: 설정 옆 tg_backfill_log.local.txt)")
    args = p.parse_args()
    return asyncio.run(main_async(args))


if __name__ == "__main__":
    sys.exit(main())
