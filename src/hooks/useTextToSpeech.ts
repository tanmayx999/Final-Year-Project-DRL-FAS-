import { useState, useCallback, useRef } from "react";

interface UseTextToSpeechOptions {
  rate?: number;
  pitch?: number;
  volume?: number;
  language?: string;
}

export function useTextToSpeech(options: UseTextToSpeechOptions = {}) {
  const { rate = 1, pitch = 1, volume = 1, language = "en-US" } = options;
  
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isBrowserSupported, setIsBrowserSupported] = useState(true);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  // Check browser support
  const synth = typeof window !== "undefined" ? window.speechSynthesis : null;

  if (!synth) {
    setIsBrowserSupported(false);
  }

  const speak = useCallback(
    (text: string) => {
      if (!synth) {
        console.warn("Text-to-speech not supported in this browser");
        return;
      }

      // Cancel any ongoing speech
      synth.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = rate;
      utterance.pitch = pitch;
      utterance.volume = volume;
      utterance.lang = language;

      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);

      utteranceRef.current = utterance;
      synth.speak(utterance);
    },
    [rate, pitch, volume, language, synth]
  );

  const stop = useCallback(() => {
    if (synth) {
      synth.cancel();
      setIsSpeaking(false);
    }
  }, [synth]);

  const pause = useCallback(() => {
    if (synth && isSpeaking) {
      synth.pause();
    }
  }, [synth, isSpeaking]);

  const resume = useCallback(() => {
    if (synth && isSpeaking) {
      synth.resume();
    }
  }, [synth, isSpeaking]);

  return {
    speak,
    stop,
    pause,
    resume,
    isSpeaking,
    isBrowserSupported,
  };
}
