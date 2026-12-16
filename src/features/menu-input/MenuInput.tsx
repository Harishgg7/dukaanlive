"use client";

import { useEffect, useId, useState, type FormEvent } from "react";

import type { MenuProposal } from "@/lib/contracts";
import { MAX_PROPOSAL_TEXT, parseMenuProposal } from "@/lib/validation";

import {
  SPEECH_LANGUAGES,
  useSpeechRecognition,
  type SpeechLanguageOption,
} from "./useSpeechRecognition";

export { SPEECH_LANGUAGES, type SpeechLanguageOption };

const SPEECH_LANG_STORAGE_KEY = "dukaanlive:speech-lang";
const DEFAULT_SPEECH_LANG = "en-IN";

const QUICK_EXAMPLE_CHIPS: readonly {
  lang: string;
  badge: string;
  text: string;
}[] = [
  {
    lang: "en-IN",
    badge: "EN",
    text: "Lemon rice is now 65 rupees",
  },
  {
    lang: "hi-IN",
    badge: "HI",
    text: "Aaj dosa 70 rupaye aur 12 plate",
  },
  {
    lang: "en-IN",
    badge: "EN",
    text: "Idli sold out",
  },
  {
    lang: "ta-IN",
    badge: "TA",
    text: "Dosa 60 roopai, lemon rice 5 left",
  },
];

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
    case "rate_limited":
      return "Too many AI draft requests right now. Please wait a few seconds and try again, or edit the menu manually.";
    case "unauthenticated":
      return "Your session expired. Sign in again.";
    case "cross_origin":
      return "This request was blocked for security. Reload the page and try again.";
    case "not_found":
      return "This shop is not available for your account.";
    case "stale_revision":
      return "The menu changed while you were working. Refresh the menu and try again.";
    default:
      if (status === 429) {
        return "Too many AI draft requests right now. Please wait a few seconds and try again, or edit the menu manually.";
      }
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
  const [selectedLang, setSelectedLang] = useState<string>(DEFAULT_SPEECH_LANG);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const headingId = useId();
  const textareaId = useId();
  const helpId = useId();
  const speechHelpId = useId();
  const langLabelId = useId();

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SPEECH_LANG_STORAGE_KEY);
      if (saved && SPEECH_LANGUAGES.some((item) => item.code === saved)) {
        setSelectedLang(saved);
      }
    } catch {
      // Ignore storage failures in private browsing or restricted contexts.
    }
  }, []);

  function handleSelectLang(code: string) {
    setSelectedLang(code);
    try {
      window.localStorage.setItem(SPEECH_LANG_STORAGE_KEY, code);
    } catch {
      // Ignore storage failures.
    }
  }

  const speech = useSpeechRecognition(
    (transcript) => {
      setText((previous) => {
        const merged =
          previous.trim().length > 0 ? `${previous.trim()} ${transcript}` : transcript;
        return merged.slice(0, MAX_PROPOSAL_TEXT);
      });
    },
    { lang: selectedLang },
  );

  const activeLanguage =
    SPEECH_LANGUAGES.find((item) => item.code === selectedLang) ?? SPEECH_LANGUAGES[0];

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
        <div>
          <span
            id={langLabelId}
            className="block text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted"
          >
            Voice language
          </span>
          <div
            role="group"
            aria-labelledby={langLabelId}
            className="mt-1.5 flex flex-wrap gap-1.5"
          >
            {SPEECH_LANGUAGES.map((langOption) => {
              const active = langOption.code === selectedLang;
              return (
                <button
                  key={langOption.code}
                  type="button"
                  onClick={() => handleSelectLang(langOption.code)}
                  aria-pressed={active}
                  disabled={speech.listening}
                  className={`rounded-full border px-2.5 py-1 text-xs transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    active
                      ? "border-brand bg-brand-soft font-semibold text-brand-strong"
                      : "border-line bg-card text-ink-muted hover:border-brand/40 hover:text-ink"
                  }`}
                >
                  {langOption.nativeLabel === langOption.label
                    ? langOption.label
                    : `${langOption.nativeLabel} · ${langOption.label}`}
                </button>
              );
            })}
          </div>
        </div>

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

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-ink-muted">
            Tap an example to try:
          </span>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_EXAMPLE_CHIPS.map((chip) => (
              <button
                key={chip.text}
                type="button"
                onClick={() => {
                  setText(chip.text);
                  setError(null);
                  setNotice(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-cream px-2.5 py-1 text-xs text-ink transition hover:border-brand/50 hover:bg-brand-soft/60"
              >
                <span className="rounded bg-card px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-strong">
                  {chip.badge}
                </span>
                <span>{chip.text}</span>
              </button>
            ))}
          </div>
        </div>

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
                : `Speak (${activeLanguage?.nativeLabel ?? "Voice"})`}
          </button>
        </div>

        <p id={speechHelpId} aria-live="polite" className="text-xs text-ink-muted">
          {speech.support === "checking"
            ? "Checking browser voice support…"
            : speech.support === "unavailable"
              ? "Live browser speech recognition is unavailable here (Safari and iOS restrict Web Speech in some views). Tap your phone keyboard's microphone button to dictate, or type / tap an example above."
              : speech.phase === "starting"
                ? "Starting microphone…"
                : speech.phase === "listening"
                  ? `Listening in ${activeLanguage?.label ?? selectedLang} — speak now.`
                  : `Voice input uses your browser's speech recognition (${activeLanguage?.label ?? selectedLang}). Audio is handled by the browser; DukaanLive does not store it.`}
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
