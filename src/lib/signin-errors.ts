import { UNAVAILABLE_MESSAGE } from "./service-unavailable.ts";

// Only these codes travel in `?error=`. The page shows its own text for them, so a crafted link cannot put words into
// the app's error box.
const MESSAGES = {
  invalid: "Nieprawidłowy e-mail lub hasło.",
  unavailable: UNAVAILABLE_MESSAGE,
  not_configured: "Supabase nie jest skonfigurowany",
  failed: "Nie udało się zalogować. Spróbuj ponownie za chwilę.",
};

export type SignInError = keyof typeof MESSAGES;

export const signInErrorPath = (code: SignInError) => `/auth/signin?error=${code}`;

/** The text for a code from the URL, or `null` for no code and for anything that is not one of ours. */
export const signInErrorMessage = (code: string | null) =>
  code !== null && Object.hasOwn(MESSAGES, code) ? MESSAGES[code as SignInError] : null;
