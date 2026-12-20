"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Browser voice input.
 *
 * Feature-detects `SpeechRecognition` / `webkitSpeechRecognition`. This is the
 * browser's own speech engine (Chrome/Edge today); DukaanLive does not upload
 * audio to any cloud service. An explicit BCP-47 `lang` (e.g. `en-IN`, `hi-IN`,
 * `ta-IN`) can be passed via options, otherwise the device language is used.
 * When the API is missing, the caller falls back to typed input.
 *
 * `onaudiostart` moves the phase from "starting" to "listening", so the UI can
 * tell "Starting microphone" apart from "Listening — speak now". An error ends
 * the session; nothing restarts on its own, and the seller can retry or type.
 */

export type SpeechLanguageOption = {
  code: string;
  label: string;
  nativeLabel: string;
};

export const SPEECH_LANGUAGES: readonly SpeechLanguageOption[] = [
  { code: "en-IN", label: "English (India)", nativeLabel: "English" },
  { code: "hi-IN", label: "Hindi / Hinglish", nativeLabel: "हिन्दी" },
  { code: "ta-IN", label: "Tamil", nativeLabel: "தமிழ்" },
  { code: "te-IN", label: "Telugu", nativeLabel: "తెలుగు" },
  { code: "kn-IN", label: "Kannada", nativeLabel: "ಕನ್ನಡ" },
  { code: "mr-IN", label: "Marathi", nativeLabel: "मराठी" },
  { code: "bn-IN", label: "Bengali", nativeLabel: "বাংলা" },
  { code: "ml-IN", label: "Malayalam", nativeLabel: "മലയാളം" },
] as const;

export type UseSpeechRecognitionOptions = {
  lang?: string;
};

type SpeechAlternative = { transcript: string; confidence: number };
type SpeechResult = {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechAlternative;
};
type SpeechResultList = { length: number; [index: number]: SpeechResult };
type SpeechResultEvent = { resultIndex: number; results: SpeechResultList };
type SpeechErrorEvent = { error: string; message?: string };

type SpeechRecognitionInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onaudiostart: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

export type SpeechSupport = "checking" | "available" | "unavailable";

/** "starting" until the microphone opens, then "listening" until it ends. */
export type SpeechPhase = "idle" | "starting" | "listening";

function getConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const speechWindow = window as SpeechWindow;
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

function messageForError(code: string): string | null {
  switch (code) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked in this browser. Allow the microphone for this site, or type the note instead.";
    case "no-speech":
      return "No speech was heard. Check which microphone your browser is using, then retry and wait for “Listening” before speaking. You can also type the note.";
    case "audio-capture":
      return "No microphone was found. Type the note instead.";
    case "network":
      return "Browser voice input needs a network connection. Try again, or type the note instead.";
    default:
      return "Voice input stopped before it heard anything. Press Speak and try again, or type the note instead.";
  }
}

export type SpeechRecognitionState = {
  support: SpeechSupport;
  phase: SpeechPhase;
  /** True while a session is starting or listening. */
  listening: boolean;
  interim: string;
  error: string | null;
  start: () => void;
  stop: () => void;
  clearError: () => void;
};

export function useSpeechRecognition(
  onFinalTranscript: (transcript: string) => void,
  options?: UseSpeechRecognitionOptions,
): SpeechRecognitionState {
  const [support, setSupport] = useState<SpeechSupport>("checking");
  const [phase, setPhase] = useState<SpeechPhase>("idle");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  /** Bumped when a session ends, so late engine events are ignored. */
  const sessionRef = useRef(0);
  const transcriptHandlerRef = useRef(onFinalTranscript);
  transcriptHandlerRef.current = onFinalTranscript;
  const langRef = useRef(options?.lang);
  langRef.current = options?.lang;

  const detach = useCallback((recognition: SpeechRecognitionInstance) => {
    recognition.onaudiostart = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
  }, []);

  const abortCurrent = useCallback(() => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (!recognition) return;
    detach(recognition);
    try {
      recognition.abort();
    } catch {
      // The engine may already have ended; nothing to clean up.
    }
  }, [detach]);

  useEffect(() => {
    setSupport(getConstructor() ? "available" : "unavailable");
    return () => {
      sessionRef.current += 1;
      abortCurrent();
    };
  }, [abortCurrent]);

  const stop = useCallback(() => {
    const recognition = recognitionRef.current;
    setPhase("idle");
    setInterim("");
    if (!recognition) return;
    recognition.onaudiostart = null;
    try {
      recognition.stop();
    } catch {
      // Some engines throw when stopped before audio starts; end locally.
      sessionRef.current += 1;
      recognitionRef.current = null;
      detach(recognition);
    }
  }, [detach]);

  const start = useCallback(() => {
    const Constructor = getConstructor();
    if (!Constructor) {
      setSupport("unavailable");
      return;
    }

    sessionRef.current += 1;
    const session = sessionRef.current;
    abortCurrent();

    setError(null);
    setInterim("");
    setPhase("starting");

    const recognition = new Constructor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    const explicitLang = langRef.current?.trim();
    if (explicitLang) {
      recognition.lang = explicitLang;
    } else if (typeof navigator !== "undefined" && navigator.language) {
      recognition.lang = navigator.language.startsWith("en") ? "en-IN" : navigator.language;
    } else {
      recognition.lang = "en-IN";
    }

    let pendingInterim = "";
    let retrySilence = false;
    let silenceRetries = 0;
    let stopped = false;
    const originalStop = recognition.stop.bind(recognition);
    recognition.stop = () => { stopped = true; originalStop(); };
    const flushInterim = () => {
      const text = pendingInterim.trim();
      pendingInterim = "";
      if (text) transcriptHandlerRef.current(text);
    };
    const isCurrent = () => sessionRef.current === session;

    recognition.onaudiostart = () => {
      if (!isCurrent()) return;
      setPhase("listening");
    };

    recognition.onresult = (event) => {
      if (!isCurrent()) return;
      let finalText = "";
      let interimText = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (!result) continue;
        const alternative = result[0];
        if (!alternative) continue;
        if (result.isFinal) {
          finalText += `${alternative.transcript} `;
        } else {
          interimText += alternative.transcript;
        }
      }
      pendingInterim = interimText.trim();
      setInterim(pendingInterim);
      const cleaned = finalText.trim();
      if (cleaned.length > 0) {
        transcriptHandlerRef.current(cleaned);
      }
    };

    recognition.onerror = (event) => {
      if (!isCurrent()) return;
      if (event.error === "no-speech" && !stopped && silenceRetries < 1 && !pendingInterim) {
        silenceRetries += 1;
        retrySilence = true;
        setPhase("starting");
        return;
      }
      flushInterim();
      const message = messageForError(event.error);
      if (message) setError(message);
      sessionRef.current += 1;
      recognitionRef.current = null;
      detach(recognition);
      setPhase("idle");
      setInterim("");
    };

    recognition.onend = () => {
      if (!isCurrent()) return;
      if (retrySilence && !stopped) {
        retrySilence = false;
        try { recognition.start(); return; } catch {
          setError("Microphone retry failed. Try again or dictate using your keyboard microphone.");
        }
      }
      flushInterim();
      sessionRef.current += 1;
      recognitionRef.current = null;
      detach(recognition);
      setPhase("idle");
      setInterim("");
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      if (!isCurrent()) return;
      sessionRef.current += 1;
      recognitionRef.current = null;
      detach(recognition);
      setPhase("idle");
      setError("Voice input could not start. Type the note instead.");
    }
  }, [abortCurrent, detach]);

  const clearError = useCallback(() => setError(null), []);

  return {
    support,
    phase,
    listening: phase !== "idle",
    interim,
    error,
    start,
    stop,
    clearError,
  };
}
