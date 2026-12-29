/* eslint-disable no-console -- the only place in the app that writes to the platform logs */

/**
 * The only fields a log line may carry: a fixed whitelist, so an unlisted key is dropped at runtime and a free-form
 * payload cannot ride along. The values are still caller-supplied (`string | number`), so never pass an email, a ticket
 * id, file contents or a weight value; AGENTS.md makes that a review rule.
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
 * AuthError always carries a `status` key (possibly undefined), Postgrest errors always carry `details`. A gateway or
 * proxy answering with a non-JSON body makes postgrest-js return a bare `{ message: body }` (no `details`, no `code`, the
 * HTTP status only on the result), so a plain non-Error object with a string `message` is treated the same way.
 */
const isSupabaseError = (error: object) =>
  "status" in error ||
  "details" in error ||
  (!(error instanceof Error) && typeof (error as Record<string, unknown>).message === "string");

/** A gateway body can be a whole HTML page, so a logged message is cut to this many characters. */
const MAX_MESSAGE_LENGTH = 200;

/** Reduce any caught value to fields that are safe to log. */
export function describeError(cause: unknown): ErrorDescription {
  if (typeof cause !== "object" || cause === null) return { name: typeof cause };

  if (isSupabaseError(cause)) {
    const raw = asRecord(cause);
    const description: ErrorDescription = { name: typeof raw.name === "string" ? raw.name : "PostgrestError" };
    if (typeof raw.status === "number") description.status = raw.status;
    const code = typeof raw.code === "string" || typeof raw.code === "number" ? raw.code : "";
    if (code !== "") description.code = code;
    // A Postgres message can echo row values, so it is logged only when there is no error code: network failures and
    // gateway or auth-server bodies. Those can carry server-supplied text, hence the length cap.
    if (code === "" && typeof raw.message === "string") description.message = raw.message.slice(0, MAX_MESSAGE_LENGTH);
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
