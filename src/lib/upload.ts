import { logError, logWarn } from "./log.ts";
import { MAX_BYTES, rankTickets, type ParseRejection, type RankedTicket, type Weights } from "./ranking.ts";

export type UploadReason = "file_too_large" | "unreadable_upload";
export type Rejection = { reason: UploadReason } | ParseRejection;

export type UploadResult =
  | { ok: false; error: "file"; rejection: Rejection }
  | { ok: false; error: "weights" }
  | { ok: true; tickets: RankedTicket[]; weights: Weights };

/** The one place a rejected file is logged. Only the reason and the row count go out, never file content. */
function rejected(rejection: Rejection, cause?: unknown): UploadResult {
  const fields =
    "rows" in rejection ? { reason: rejection.reason, rows: rejection.rows } : { reason: rejection.reason };
  logWarn("upload.rejected", fields, cause);
  return { ok: false, error: "file", rejection };
}

export async function rankUpload(request: Request, loadWeights: () => Promise<Weights | null>): Promise<UploadResult> {
  // formData() buffers the whole body, so refuse oversized requests first (64 KiB covers multipart overhead).
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES + 65_536) {
    return rejected({ reason: "file_too_large" });
  }

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch (error) {
    return rejected({ reason: "unreadable_upload" }, error);
  }
  if (!(file instanceof File)) return rejected({ reason: "unreadable_upload" });
  if (file.size > MAX_BYTES) return rejected({ reason: "file_too_large" });

  let weights: Weights | null;
  try {
    weights = await loadWeights();
  } catch (error) {
    logError("upload.weights_load_threw", {}, error);
    weights = null;
  }
  if (!weights) return { ok: false, error: "weights" };

  const ranked = rankTickets(await file.text(), weights);
  return ranked.ok ? { ok: true, tickets: ranked.tickets, weights } : rejected(ranked.rejection);
}
