import { useState, useEffect, useCallback, useRef } from 'react';
import { toast } from "sonner";

// Extend Window interface for Speech Recognition
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultLike[];
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

type CommandMap = {
  [key: string]: () => void;
};

export function useVoiceCommands(commands: CommandMap, isActive: boolean = true) {
  const [isListening, setIsListening] = useState(false);
  const [supported, setSupported] = useState(true);
  const commandsRef = useRef<CommandMap>(commands);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Update ref when commands change without triggering effect
  useEffect(() => {
    commandsRef.current = commands;
  }, [commands]);

  const startListening = useCallback(() => {
    if (!isActive) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSupported(false);
      return;
    }

    if (recognitionRef.current) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      setIsListening(true);
      console.log("🎙️ Voice recognition active");
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      const current = event.resultIndex;
      const transcript = event.results[current][0].transcript.toLowerCase().trim();
      
      console.log(`🎙️ Voice heard: "${transcript}"`);

      // Check if transcript contains any of our command keywords
      for (const [commandText, action] of Object.entries(commandsRef.current)) {
        if (transcript.includes(commandText.toLowerCase())) {
          toast.success(`Voice Command Recognized: "${commandText}"`);
          action();
          break; // Stop after first match
        }
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      // Only log real errors, not permission denials (which spam the console)
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setSupported(false);
        setIsListening(false);
        // Don't log - this is expected when mic permission is not granted
        return;
      }
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        console.warn("Speech recognition error:", event.error);
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
      recognitionRef.current = null;
      // Only auto-restart if supported and active (don't restart after permission denied)
      if (isActive && supported) {
        setTimeout(() => {
          if (isActive) startListening();
        }, 2000);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (e) {
      // Silently handle - speech recognition is optional
      recognitionRef.current = null;
      setSupported(false);
    }
  }, [isActive, supported]);

  useEffect(() => {
    if (isActive) {
      startListening();
    } else {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    }

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    };
  }, [isActive, startListening]);

  return { isListening, supported };
}
