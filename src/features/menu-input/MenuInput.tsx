"use client";

import { useId, useState, type FormEvent } from "react";

import type { MenuProposal } from "@/lib/contracts";
import { MAX_PROPOSAL_TEXT, parseMenuProposal } from "@/lib/validation";

import { useSpeechRecognition } from "./useSpeechRecognition";

export type MenuInputProps = {
  shopSlug: string;
  onProposal: (proposal: MenuProposal) => void;
};

function errorMessage(code: string, status: number): string {
  switch (code) {
    case "menu_ai_unconfigured":
      return "AI suggestions are not configured on this deployment. You can still edit the menu manually.";
    case "menu_ai_timeout":
      return "The assistant took too long to reply. Try again, or edit the menu manually.";
    case "menu_ai_failed":
    case "menu_ai_invalid":
    case "service_unavailable":
      return "The assistant could not produce a usable draft. Edit the menu manually.";
    case "unauthenticated":
      return "Your session expired. Sign in again.";
    case "cross_origin":
      return "This request was blocked for security. Reload the page and try again.";
    case "not_found":
      return "This shop is not available for your account.";
    case "stale_revision":
      return "The menu changed while you were working. Refresh the menu and try again.";
    default:
      return status >= 500
        ? "The assistant is unavailable right now. Edit the menu manually."
        : "That note could not be turned into a draft. Try rephrasing, or edit manually.";
  }
}

function errorCodeFrom(payload: unknown): string {
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof (payload as { error: unknown }).error === "string"
  ) {
    return (payload as { error: string }).error;
  }
  return "unknown";
}

/**
 * MenuInput — typed or spoken menu-change note, sent to the Adaption-backed
 * proposals endpoint. It only produces a draft: the dashboard owns review,
 * manual editing and the explicit publish step.
 */
export function MenuInput({ shopSlug, onProposal }: MenuInputProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const headingId = useId();
  const textareaId = useId();
  const helpId = useId();
  const speechHelpId = useId();

  const speech = useSpeechRecognition((transcript) => {
    setText((previous) => {
      const merged =
        previous.trim().length > 0 ? `${previous.trim()} ${transcript}` : transcript;
      return merged.slice(0, MAX_PROPOSAL_TEXT);
    });
  });

  const canSubmit = text.trim().length > 0 && !sending;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      setError('Type or say what changed, for example "Dosa is sold out today".');
      return;
    }

    setSending(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(
        `/api/seller/${encodeURIComponent(shopSlug)}/proposals`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ text: trimmed }),
        },
      );
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(errorMessage(errorCodeFrom(payload), response.status));
        return;
      }

      const parsed = parseMenuProposal(payload);
      if (!parsed.ok) {
        setError(
          "The assistant returned an unexpected draft. Edit the menu manually.",
        );
        return;
      }

      onProposal(parsed.value);
      setNotice("Draft ready. Review the changes and publish when they look right.");
      setText("");
    } catch {
      setError(
        "Could not reach the menu assistant. Check your connection, or edit the menu manually.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="surface p-5" aria-labelledby={headingId}>
      <h2 id={headingId} className="text-lg font-semibold">
        Describe a menu change
      </h2>
      <p className="mt-1 text-sm text-ink-muted">
        Price, stock and sold-out changes to existing items. Nothing is saved
        until you publish.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <label htmlFor={textareaId} className="block text-sm font-medium">
          What changed?
        </label>
        <textarea
          id={textareaId}
          name="menu-note"
          value={text}
          onChange={(event) => setText(event.target.value.slice(0, MAX_PROPOSAL_TEXT))}
          rows={3}
          maxLength={MAX_PROPOSAL_TEXT}
          aria-describedby={helpId}
          placeholder="The chocolate cake is sold out today. Veg puffs are now ₹25."
          className="w-full rounded-control border border-line bg-cream px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70"
        />
        <p id={helpId} className="text-xs text-ink-muted">
          {text.length}/{MAX_PROPOSAL_TEXT} characters. AI drafts are suggestions:
          you review and publish them.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded-control bg-brand px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {sending ? "Asking the assistant…" : "Get AI draft"}
          </button>
          <button
            type="button"
            onClick={speech.listening ? speech.stop : speech.start}
            disabled={speech.support !== "available"}
            aria-pressed={speech.listening}
            aria-describedby={speechHelpId}
            className="rounded-control border border-line bg-card px-4 py-2 text-sm font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            {speech.phase === "starting"
              ? "Starting microphone…"
              : speech.listening
                ? "Stop listening"
                : "Speak instead"}
          </button>
        </div>

        <p id={speechHelpId} aria-live="polite" className="text-xs text-ink-muted">
          {speech.support === "checking"
            ? "Checking browser voice support…"
            : speech.support === "unavailable"
              ? "Voice input is not available in this browser. Type your note instead."
              : speech.phase === "starting"
                ? "Starting microphone…"
                : speech.phase === "listening"
                  ? "Listening — speak now."
                  : "Voice input uses your browser's speech recognition in your device language. Audio is handled by the browser; DukaanLive does not store it."}
        </p>

        {speech.interim ? (
          <p className="text-sm italic text-ink-muted" aria-live="polite">
            Listening: {speech.interim}
          </p>
        ) : null}

        {speech.error ? (
          <div className="flex flex-wrap items-center gap-3 rounded-control bg-warning-soft px-3 py-2">
            <p role="alert" className="text-sm text-warning">
              {speech.error}
            </p>
            <button
              type="button"
              onClick={speech.start}
              className="text-sm font-semibold text-ink underline"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={speech.clearError}
              className="text-sm font-semibold text-ink underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        <div aria-live="polite">
          {notice ? (
            <p className="rounded-control bg-success-soft px-3 py-2 text-sm text-success">
              {notice}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
              {error}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
