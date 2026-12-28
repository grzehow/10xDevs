const NETWORK_MESSAGE = /^(TypeError|FetchError|AbortError)\b/;

const field = (error: unknown, key: string): unknown =>
  typeof error === "object" && error !== null ? (error as Record<string, unknown>)[key] : undefined;

/** True when the auth or database service could not be reached or failed server-side (not "user not signed in"). */
export function isUnavailable(error: unknown): boolean {
  const status = field(error, "status");
  if (field(error, "name") === "AuthRetryableFetchError") return true;
  if (typeof status === "number" && (status === 0 || status >= 500)) return true;
  const message = field(error, "message");
  return field(error, "code") === "" && typeof message === "string" && NETWORK_MESSAGE.test(message);
}

/** 408 and 429 are 4xx but say nothing about the credentials: a timeout or a rate limit is not "signed out". */
const TRANSIENT_CLIENT_STATUSES: readonly number[] = [408, 429];

/** True for a 4xx that means the request itself was rejected (stale or invalid token), not a timeout or rate limit. */
export function isClientError(error: unknown): boolean {
  const status = field(error, "status");
  return typeof status === "number" && status >= 400 && status < 500 && !TRANSIENT_CLIENT_STATUSES.includes(status);
}

/** True for the auth error returned when the request carries no (valid) session. */
export function isSessionMissing(error: unknown): boolean {
  return field(error, "name") === "AuthSessionMissingError";
}
