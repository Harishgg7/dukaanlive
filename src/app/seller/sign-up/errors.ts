/**
 * Pure mapping from Supabase Auth sign-up failures to seller-facing wording.
 *
 * Kept outside the "use server" actions module so it stays unit-testable, and so
 * no provider detail (status, raw message, recipient address) is echoed to the
 * browser.
 */

import { MIN_PASSWORD } from "@/lib/validation";

/** The parts of a Supabase `AuthError` this flow reads. */
export type SignUpAuthError = {
  code?: string | null;
  message?: string | null;
};

/**
 * Supabase's built-in email service only delivers to project team members, and
 * a failed SMTP send surfaces as a generic provider error. Both mean this
 * deployment cannot send that person a verification email yet. The address may
 * be perfectly valid, so the wording never calls it invalid.
 */
export const CANNOT_SEND_VERIFICATION =
  "This deployment cannot send a verification email to that address yet, so the account cannot be confirmed. A real email provider (SMTP) has to be configured before sellers outside the project team can sign up.";

/** Restricted recipient or a failed confirmation send, by error code or wording. */
function isEmailDeliveryFailure(code: string, message: string): boolean {
  if (code === "email_address_not_authorized") return true;
  if (message.includes("not authorized") || message.includes("not authorised")) {
    return true;
  }
  // GoTrue reports a failed confirmation send as "Error sending confirmation email".
  return (
    message.includes("confirmation email") ||
    message.includes("confirmation mail") ||
    (message.includes("send") && message.includes("email"))
  );
}

export function signUpErrorMessage(error: SignUpAuthError): string {
  const code = (error.code ?? "").toLowerCase();
  const message = (error.message ?? "").toLowerCase();

  if (
    code === "email_exists" ||
    code === "user_already_exists" ||
    message.includes("already registered") ||
    message.includes("already exists")
  ) {
    return "An account with this email already exists. Sign in instead.";
  }

  if (
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit" ||
    message.includes("rate limit") ||
    message.includes("too many")
  ) {
    return "Too many attempts just now. Wait a minute and try again.";
  }

  // Checked before any "invalid email" wording: the restricted-recipient error
  // reads "Email address not authorized" and must never be reported as a bad
  // address, because the address itself is fine.
  if (isEmailDeliveryFailure(code, message)) {
    return CANNOT_SEND_VERIFICATION;
  }

  if (
    code === "signup_disabled" ||
    code === "email_provider_disabled" ||
    message.includes("signups not allowed") ||
    message.includes("signup is disabled")
  ) {
    return "New seller accounts are closed on this deployment.";
  }

  if (code === "weak_password" || message.includes("password")) {
    return `Choose a password with at least ${MIN_PASSWORD} characters.`;
  }

  if (
    code === "email_address_invalid" ||
    message.includes("invalid email") ||
    message.includes("invalid format")
  ) {
    return "Enter a valid email address.";
  }

  return "We could not create your account. Please try again.";
}
