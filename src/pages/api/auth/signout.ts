import type { APIRoute } from "astro";
import { logWarn } from "@/lib/log";
import { createClient } from "@/lib/supabase";
import { isSessionMissing } from "@/lib/supabase-errors";

export const POST: APIRoute = async (context) => {
  const supabase = createClient(context.request.headers, context.cookies);
  if (supabase) {
    const { error } = await supabase.auth.signOut();
    if (error && !isSessionMissing(error)) {
      logWarn("auth.signout_failed", { route: "/api/auth/signout" }, error);
    }
  }
  return context.redirect("/");
};
