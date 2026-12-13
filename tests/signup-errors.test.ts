import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CANNOT_SEND_VERIFICATION,
  signUpErrorMessage,
} from "@/app/seller/sign-up/errors";
import { MIN_PASSWORD } from "@/lib/validation";

describe("sign-up error wording", () => {
  it("reports a restricted recipient by code as an email delivery gap", () => {
    const message = signUpErrorMessage({
      code: "email_address_not_authorized",
      message: "Email address not authorized",
    });
    assert.equal(message, CANNOT_SEND_VERIFICATION);
    assert.match(message, /cannot send a verification email/);
    assert.match(message, /SMTP/);
    assert.doesNotMatch(message, /valid email address/);
  });

  it("recognises restricted-recipient wording without an error code", () => {
    const message = signUpErrorMessage({ message: "Email address not authorized" });
    assert.equal(message, CANNOT_SEND_VERIFICATION);
  });

  it("reports a failed confirmation send as the same delivery gap", () => {
    assert.equal(
      signUpErrorMessage({
        code: "unexpected_failure",
        message: "Error sending confirmation email",
      }),
      CANNOT_SEND_VERIFICATION,
    );
    assert.equal(
      signUpErrorMessage({ message: "Failed to send email" }),
      CANNOT_SEND_VERIFICATION,
    );
  });

  it("still names an actually invalid address", () => {
    assert.equal(
      signUpErrorMessage({
        code: "email_address_invalid",
        message: "Unable to validate email address: invalid format",
      }),
      "Enter a valid email address.",
    );
    assert.equal(
      signUpErrorMessage({ message: "invalid email" }),
      "Enter a valid email address.",
    );
  });

  it("keeps the existing mappings for the other sign-up failures", () => {
    assert.equal(
      signUpErrorMessage({ code: "user_already_exists", message: "User already registered" }),
      "An account with this email already exists. Sign in instead.",
    );
    assert.equal(
      signUpErrorMessage({
        code: "over_email_send_rate_limit",
        message: "email rate limit exceeded",
      }),
      "Too many attempts just now. Wait a minute and try again.",
    );
    assert.equal(
      signUpErrorMessage({ code: "signup_disabled", message: "Signups not allowed" }),
      "New seller accounts are closed on this deployment.",
    );
    assert.equal(
      signUpErrorMessage({ code: "weak_password", message: "Password should be stronger" }),
      `Choose a password with at least ${MIN_PASSWORD} characters.`,
    );
    assert.equal(
      signUpErrorMessage({ code: "unexpected_failure", message: "boom" }),
      "We could not create your account. Please try again.",
    );
  });
});
