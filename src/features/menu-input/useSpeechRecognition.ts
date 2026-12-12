"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Browser voice input.
 *
 * Feature-detects `SpeechRecognition` / `webkitSpeechRecognition`. This is the
 * browser's own speech engine (Chrome/Edge today); DukaanLive does not upload
 * audio to any cloud service and does not claim Tamil, Hindi or mixed-language
 * support. When the API is missing, the caller falls back to typed input.
 */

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
      return "Microphone access was blocked. Allow it in your browser settings, or type your note instead.";
    case "no-speech":
      return "No speech was heard. Try again, or type your note instead.";
    case "audio-capture":
      return "No microphone was found. Type your note instead.";
    case "network":
      return "Browser voice input needs a network connection. Type your note instead.";
    default:
      return "Voice input stopped. You can type your note instead.";
  }
}

export type SpeechRecognitionState = {
  support: SpeechSupport;
  listening: boolean;
  interim: string;
  error: string | null;
  start: () => void;
  stop: () => void;
  clearError: () => void;
};

export function useSpeechRecognition(
  onFinalTranscript: (transcript: string) => void,
): SpeechRecognitionState {
  const [support, setSupport] = useState<SpeechSupport>("checking");
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const transcriptHandlerRef = useRef(onFinalTranscript);
  transcriptHandlerRef.current = onFinalTranscript;

  useEffect(() => {
    setSupport(getConstructor() ? "available" : "unavailable");
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

  const stop = useCallback(() => {
    recognitionRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Constructor = getConstructor();
    if (!Constructor) {
      setSupport("unavailable");
      return;
    }

    recognitionRef.current?.abort();
    setError(null);
    setInterim("");

    const recognition = new Constructor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    // Follow the device language; the UI never promises a specific language.
    if (typeof navigator !== "undefined" && navigator.language) {
      recognition.lang = navigator.language;
    }

    recognition.onresult = (event) => {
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
      setInterim(interimText.trim());
      const cleaned = finalText.trim();
      if (cleaned.length > 0) {
        transcriptHandlerRef.current(cleaned);
      }
    };

    recognition.onerror = (event) => {
      const message = messageForError(event.error);
      if (message) setError(message);
    };

    recognition.onend = () => {
      setListening(false);
      setInterim("");
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
      setError("Voice input could not start. Type your note instead.");
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { support, listening, interim, error, start, stop, clearError };
}
