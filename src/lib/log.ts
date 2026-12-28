/* eslint-disable no-console -- the only place in the app that writes to the platform logs */

/**
 * The only fields a log line may carry. Free-form text is deliberately not accepted: callers cannot leak emails,
 * ticket ids, file contents or weight values by accident.
 */
export interface LogFields {
  route?: string | number | undefined;
  reason?: string | number | undefined;
  role?: string | number | undefined;
  userId?: string | number | undefined;
  rows?: string | number | undefined;
  status?: string | number | undefined;
  code?: string | number | undefined;
  name?: string | number | undefined;
}

const FIELD_NAMES = ["route", "reason", "role", "userId", "rows", "status", "code", "name"] as const;

export interface ErrorDescription {
  name: string;
  status?: number;
  code?: string | number;
  message?: string;
  stack?: string;
}

const asRecord = (value: object) => value as Record<string, unknown>;

/**
 * Supabase errors are told apart from a thrown JS error by shape, not by class: AuthError and PostgrestError both
 * extend Error, but a Postgrest result is a plain object ({ message, details, hint, code } without a name, with
 * `code: ""` for network failures), and a bare TypeError ("fetch failed") has neither a `status` nor a `details` key.
 * AuthError always carries a `status` key (possibly undefined), Postgrest errors always carry `details`.
 */
const isSupabaseError = (error: object) => "status" in error || "details" in error;

/** Reduce any caught value to fields that are safe to log. */
export function describeError(cause: unknown): ErrorDescription {
  if (typeof cause !== "object" || cause === null) return { name: typeof cause };

  if (isSupabaseError(cause)) {
    const raw = asRecord(cause);
    const description: ErrorDescription = { name: typeof raw.name === "string" ? raw.name : "PostgrestError" };
    if (typeof raw.status === "number") description.status = raw.status;
    const code = typeof raw.code === "string" || typeof raw.code === "number" ? raw.code : "";
    if (code !== "") description.code = code;
    // A Postgres message can echo row values, so it is logged only for code-less (network) failures.
    if (code === "" && typeof raw.message === "string") description.message = raw.message;
    return description;
  }

  if (cause instanceof Error) {
    const description: ErrorDescription = { name: cause.name, message: cause.message };
    if (cause.stack !== undefined) description.stack = cause.stack;
    return description;
  }

  return { name: "object" };
}

function buildEntry(event: string, fields: LogFields, cause: unknown) {
  const entry: Record<string, unknown> = { event };
  for (const key of FIELD_NAMES) {
    const value = fields[key];
    if (value !== undefined) entry[key] = value;
  }
  if (cause !== undefined) entry.error = describeError(cause);
  return entry;
}

export function logError(event: string, fields: LogFields = {}, cause?: unknown): void {
  console.error(buildEntry(event, fields, cause));
}

export function logWarn(event: string, fields: LogFields = {}, cause?: unknown): void {
  console.warn(buildEntry(event, fields, cause));
}
