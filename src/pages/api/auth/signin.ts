import type { APIRoute } from "astro";
import { logError } from "@/lib/log";
import { UNAVAILABLE_MESSAGE } from "@/lib/service-unavailable";
import { createClient } from "@/lib/supabase";
import { isUnavailable } from "@/lib/supabase-errors";

export const POST: APIRoute = async (context) => {
  const form = await context.request.formData();
  const email = form.get("email") as string;
  const password = form.get("password") as string;

  const supabase = createClient(context.request.headers, context.cookies);
  if (!supabase) {
    return context.redirect(`/auth/signin?error=${encodeURIComponent("Supabase nie jest skonfigurowany")}`);
  }
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    if (isUnavailable(error)) {
      logError("auth.signin_unavailable", { route: "/api/auth/signin" }, error);
      return context.redirect(`/auth/signin?error=${encodeURIComponent(UNAVAILABLE_MESSAGE)}`);
    }
    return context.redirect(`/auth/signin?error=${encodeURIComponent(error.message)}`);
  }

  return context.redirect("/");
};
