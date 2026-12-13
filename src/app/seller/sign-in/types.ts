export type SignInState = {
  error: string;
  /** Present when the account exists but its email is not confirmed yet. */
  code?: "email_not_confirmed";
} | null;
