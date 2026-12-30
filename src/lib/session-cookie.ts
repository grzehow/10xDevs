/** A session cookie dies this long after it was last written; Supabase rewrites it on each token refresh (hourly). */
export const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

/**
 * The options a Supabase session cookie is written with, replacing the library's script-readable, 400-day defaults.
 * A `maxAge` of 0 is the library removing the cookie, so it is kept.
 */
export function sessionCookieOptions<T extends { maxAge?: number | undefined }>(options: T, secure: boolean) {
  return {
    ...options,
    maxAge: options.maxAge === 0 ? 0 : SESSION_MAX_AGE_SECONDS,
    httpOnly: true,
    secure,
  };
}
