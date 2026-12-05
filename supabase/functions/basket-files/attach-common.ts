// 첨부 공용 두 가지 — 화면 올리기(handler.ts)와 Claude 첨부(mcp-attach.ts)가 같은 검사·같은 폴더를 쓰게 한 곳에 둔다.
// (MCP-Claude쓰기 ③, 설계 docs/design/mcp-claude-write.md 11.2: 새 업로드 구현 없이 기존 경로 재사용)
import { UploadError } from "../_shared/drive-upload.ts";
import type { createDriveUpload } from "../_shared/drive-upload.ts";
import { NOTE_FILES_FOLDER } from "./ocr.ts";

export const MAX_FILE = 100 * 1024 * 1024;
// 노트 한 개에 붙는 첨부 개수의 상한은 없다(2026-12-05 사용자 결정 "한도를 없애"). 이 값은 요청 한 번에 함께 보내는 파일 수의 보호선일 뿐이다
// (formData가 요청 전체를 메모리에 읽고 파일을 Drive로 차례로 올리므로 한 요청의 시간·메모리를 묶는다). 화면은 파일 하나씩 보낸다.
export const MAX_FILES_PER_REQUEST = 20;
const characters = (text: string) => [...text].length;

export function validateFiles(files: FormDataEntryValue[]): File[] {
  if (!files.length || files.some((f) => !(f instanceof File))) {
    throw new UploadError(400, "file_missing", "validate");
  }
  if (files.length > MAX_FILES_PER_REQUEST) {
    throw new UploadError(400, "too_many_attachments", "validate");
  }
  for (const f of files as File[]) {
    if (f.size <= 0) throw new UploadError(400, "file_empty", "validate");
    if (f.size > MAX_FILE) {
      throw new UploadError(413, "file_too_large", "validate");
    }
    if (
      characters(f.name) < 1 || characters(f.name) > 255 ||
      !/^[^/\s]{1,127}\/[^/\s]{1,127}$/.test(
        f.type || "application/octet-stream",
      )
    ) {
      throw new UploadError(400, "file_metadata_invalid", "validate");
    }
  }
  return files as File[];
}

// 첨부 폴더: 노트(kind=note)는 맨 위 앱 폴더 안 '노트 첨부'(NOTE-첨부폴더, 사용자 결정 2026-11-28 — 맨 위 앱 폴더를 모르거나 못 쓰거나
// 그 '노트 첨부'가 공유돼 있으면 예전 자리인 바구니 안 '노트 첨부'), 보드 사진(place=board)은 '보드 사진', 보드에 올린 다른 파일(place=board_file)은
// '보드에서 올린 파일'(둘 다 못 쓰면 위 '노트 첨부'),
// 그 밖(업데이트 등)은 바구니 폴더. 폴더는 저장된 행의 종류로만 정한다(요청의 폴더 id는 읽지 않는다).
// 공유된 폴더에는 올리지 않는다: 새 자리가 공유돼 있으면 쓰지 않고, 예전 자리가 공유돼 있으면 올리기 전에 거절된다(ensurePrivate*).
export async function attachmentFolder(
  drive: ReturnType<typeof createDriveUpload>,
  workspaceId: string,
  token: string,
  noteKind: string,
  place: string | null = null,
): Promise<string> {
  const root = await drive.ensurePrivateRootFolder(workspaceId, token);
  // BOARD-파일바로: 보드에 올린 사진 아닌 파일(place=board_file)은 '보드에서 올린 파일'(못 쓰면 아래 '노트 첨부' — 보드 사진과 같은 규칙).
  const board = noteKind !== "note"
    ? null
    : place === "board"
    ? await drive.boardPhotoFolder(workspaceId, token)
    : place === "board_file"
    ? await drive.boardFilesFolder(workspaceId, token)
    : null;
  if (board) return board;
  if (noteKind !== "note") return root;
  return (await drive.noteFilesFolder(workspaceId, token)) ??
    await drive.ensurePrivateChildFolder(root, NOTE_FILES_FOLDER, token);
}
