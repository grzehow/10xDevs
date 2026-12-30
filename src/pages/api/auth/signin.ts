import type { APIRoute } from "astro";
import { logError, logWarn } from "@/lib/log";
import { signInErrorPath } from "@/lib/signin-errors";
import { createClient } from "@/lib/supabase";
import { isUnavailable } from "@/lib/supabase-errors";

export const POST: APIRoute = async (context) => {
  // A body that is not a form would otherwise throw and answer 500.
  const form = await context.request.formData().catch(() => null);
  if (!form) return context.redirect(signInErrorPath("failed"));
  const email = form.get("email") as string;
  const password = form.get("password") as string;

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return context.redirect(signInErrorPath("not_configured"));
  }
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    if (isUnavailable(error)) {
      logError("auth.signin_unavailable", { route: "/api/auth/signin" }, error);
      return context.redirect(signInErrorPath("unavailable"));
    }
    if (error.code === "invalid_credentials") return context.redirect(signInErrorPath("invalid"));
    logWarn("auth.signin_failed", { route: "/api/auth/signin" }, error);
    return context.redirect(signInErrorPath("failed"));
  }

  return context.redirect("/");
};
