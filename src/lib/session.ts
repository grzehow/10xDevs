import { logError, logWarn } from "./log.ts";
import { isSessionMissing, isUnavailable } from "./supabase-errors.ts";

export type SessionRole = "operator" | "admin";

/** The user fields `resolveSession` reads; the real `User` from supabase-js satisfies it. */
export interface SessionUser {
  id: string;
  app_metadata: Record<string, unknown>;
}

/** The slice of SupabaseClient that `resolveSession` needs, so it can be unit-tested with a stub. */
export interface SessionSource<U extends SessionUser> {
  auth: {
    getUser(): PromiseLike<{ data: { user: U | null }; error: unknown }>;
  };
}

export type Session<U extends SessionUser> =
  | { status: "ok"; user: U; role: SessionRole }
  | { status: "anonymous" }
  | { status: "unavailable" }
  | { status: "role-rejected" };

const MAX_REASON_LENGTH = 32;

const isClientError = (error: unknown) => {
  const status = typeof error === "object" && error !== null ? (error as Record<string, unknown>).status : undefined;
  return typeof status === "number" && status >= 400 && status < 500;
};

/**
 * Work out who the request belongs to. Tells an auth outage (`unavailable`, logged as `auth.unavailable`) apart from
 * a missing or stale session (`anonymous`, silent) and from a user without a known role (`role-rejected`, logged as
 * `auth.role_rejected`). Fails closed: only `ok` carries a user. A thrown exception is not caught here.
 */
export async function resolveSession<U extends SessionUser>(supabase: SessionSource<U>): Promise<Session<U>> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error) {
    if (isSessionMissing(error)) return { status: "anonymous" };
    if (isUnavailable(error)) {
      logError("auth.unavailable", {}, error);
      return { status: "unavailable" };
    }
    // A 4xx from the auth server is a stale or invalid token: the visitor is simply signed out.
    if (isClientError(error)) return { status: "anonymous" };
    logWarn("auth.unexpected_error", {}, error);
    return { status: "anonymous" };
  }

  if (!user) return { status: "anonymous" };

  const role: unknown = user.app_metadata.role;
  if (role === "operator" || role === "admin") return { status: "ok", user, role };

  const reason = typeof role === "string" && role.length <= MAX_REASON_LENGTH ? role : typeof role;
  logWarn("auth.role_rejected", { userId: user.id, reason });
  return { status: "role-rejected" };
}
