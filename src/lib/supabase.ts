import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import type { AstroCookies } from "astro";
import { SUPABASE_URL, SUPABASE_KEY } from "astro:env/server";
import { logError } from "./log.ts";
import { sessionCookieOptions } from "./session-cookie.ts";

let missingConfigLogged = false;

export function createClient(requestHeaders: Headers, cookies: AstroCookies) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    if (!missingConfigLogged) {
      missingConfigLogged = true;
      const reason =
        !SUPABASE_URL && !SUPABASE_KEY
          ? "missing both"
          : !SUPABASE_URL
            ? "missing SUPABASE_URL"
            : "missing SUPABASE_KEY";
      logError("supabase.client_unavailable", { reason });
    }
    return null;
  }
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll() {
        return parseCookieHeader(requestHeaders.get("Cookie") ?? "");
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          cookies.set(name, value, sessionCookieOptions(options, import.meta.env.PROD));
        });
      },
    },
  });
}
