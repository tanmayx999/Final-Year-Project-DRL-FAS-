import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Mic, MicOff, Volume2, RotateCcw } from "lucide-react";
import { useTextToSpeech } from "@/hooks/useTextToSpeech";
import { useVoiceRecognition } from "@/hooks/useVoiceRecognition";
import { Button } from "@/components/ui/button";

interface VoiceGuidanceProps {
  isActive: boolean;
  currentChallenge?: string;
  onCommand?: (command: string) => void;
  disableVoice?: boolean;
}

const CHALLENGE_GUIDANCE: Record<string, string> = {
  blink: "Please blink naturally. Look directly at the camera.",
  "turn-left": "Please turn your head to the left and hold for a moment.",
  "turn-right": "Please turn your head to the right and hold for a moment.",
  idle: "Position your face in the center of the frame. Make sure you are in good lighting.",
};

const VOICE_COMMANDS = {
  HELP: "help",
  SKIP: "skip",
  RESTART: "restart",
  SPEAK: "speak",
};

export function VoiceGuidance({
  isActive,
  currentChallenge = "idle",
  onCommand,
  disableVoice = false,
}: VoiceGuidanceProps) {
  const { speak, stop: stopSpeech, isSpeaking } = useTextToSpeech({
    rate: 1,
    volume: 0.8,
  });

  const { isListening, transcript, startListening, stopListening, toggleListening } =
    useVoiceRecognition({
      language: "en-US",
      onResult: handleVoiceCommand,
    });

  const [voiceEnabled, setVoiceEnabled] = useState(!disableVoice);
  const [showGuidance, setShowGuidance] = useState(false);

  function handleVoiceCommand(command: string) {
    const lowerCommand = command.toLowerCase().trim();

    if (lowerCommand.includes("help")) {
      speak("Available voice commands: Say help, skip, or restart.");
      onCommand?.(VOICE_COMMANDS.HELP);
    } else if (lowerCommand.includes("skip")) {
      speak("Skipping to next challenge.");
      onCommand?.(VOICE_COMMANDS.SKIP);
    } else if (lowerCommand.includes("restart")) {
      speak("Restarting verification process.");
      onCommand?.(VOICE_COMMANDS.RESTART);
    }
  }

  // Auto-play guidance when challenge changes
  useEffect(() => {
    if (isActive && voiceEnabled && currentChallenge && !isSpeaking) {
      const guidance = CHALLENGE_GUIDANCE[currentChallenge] || "Continue with the current challenge.";
      setTimeout(() => {
        speak(guidance);
      }, 800);
    }
  }, [currentChallenge, isActive, voiceEnabled, speak, isSpeaking]);

  if (!isActive) return null;

  return (
    <AnimatePresence>
      <motion.div
        className="fixed bottom-6 right-6 z-40 space-y-3"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 20 }}
      >
        {/* Voice Status Card */}
        <motion.div
          className="glass-panel p-4 rounded-xl w-64 shadow-xl"
          layout
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-cyan-400" />
              <span className="text-sm font-semibold">Voice Guidance</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setVoiceEnabled(!voiceEnabled)}
              className="h-6 w-6 p-0"
            >
              {voiceEnabled ? (
                <Mic className="w-4 h-4" />
              ) : (
                <MicOff className="w-4 h-4 opacity-50" />
              )}
            </Button>
          </div>

          {voiceEnabled && (
            <>
              {/* Current Guidance */}
              <div className="mb-3 p-2 bg-black/30 rounded text-xs text-muted-foreground">
                <p className="italic">
                  {currentChallenge ? CHALLENGE_GUIDANCE[currentChallenge] : "Ready to begin..."}
                </p>
              </div>

              {/* Voice Recognition Status */}
              <div className="flex items-center justify-between gap-2 mb-2">
                <button
                  onClick={toggleListening}
                  className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg transition-all ${
                    isListening
                      ? "bg-red-500/20 border border-red-500 text-red-400"
                      : "bg-cyan-500/10 border border-cyan-500 text-cyan-400 hover:bg-cyan-500/20"
                  }`}
                >
                  <Mic className="w-4 h-4" />
                  <span className="text-xs font-medium">
                    {isListening ? "Listening..." : "Listen"}
                  </span>
                </button>
              </div>

              {/* Transcript Display */}
              {transcript && (
                <motion.div
                  className="p-2 bg-green-500/10 border border-green-500/50 rounded text-xs text-green-300 mb-2"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                >
                  <p className="font-mono">{transcript}</p>
                </motion.div>
              )}

              {/* Speaking Indicator */}
              {isSpeaking && (
                <motion.div
                  className="text-xs text-cyan-300 flex items-center gap-2"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                >
                  <span className="w-2 h-2 bg-cyan-400 rounded-full" />
                  Speaking...
                </motion.div>
              )}

              {/* Voice Commands Hint */}
              <div className="mt-3 pt-3 border-t border-white/10 text-xs text-muted-foreground space-y-1">
                <p className="font-semibold mb-1">Voice Commands:</p>
                <p>• Say "Help" for assistance</p>
                <p>• Say "Skip" to skip challenge</p>
                <p>• Say "Restart" to restart</p>
              </div>
            </>
          )}
        </motion.div>

        {/* Minimize/Expand Button */}
        <motion.button
          onClick={() => setShowGuidance(!showGuidance)}
          className="w-full glass-panel p-2 rounded-xl hover:bg-white/10 transition-colors"
          whileHover={{ scale: 1.05 }}
        >
          <RotateCcw className="w-4 h-4 mx-auto" />
        </motion.button>
      </motion.div>
    </AnimatePresence>
  );
}
