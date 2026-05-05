import { motion, AnimatePresence } from "framer-motion";
import {
  Eye,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Smile,
  ScanFace,
  Loader2,
} from "lucide-react";
import { ReactNode } from "react";

export type ChallengeType =
  | "blink"
  | "turn-left"
  | "turn-right"
  | "smile"
  | "raise-eyebrows"
  | "open-mouth"
  | "look-up"
  | "look-down"
  | "idle"
  | "complete";

interface ChallengeIndicatorProps {
  currentChallenge: ChallengeType;
  isProcessing?: boolean;
  progress?: number;
  isInputActive?: boolean;
  challengeOrder?: ChallengeType[];
  currentIndex?: number;
  totalCount?: number;
}

/* 🔐 Single source of truth */
const CHALLENGE_ORDER: ChallengeType[] = [
  "blink",
  "turn-left",
  "turn-right",
  "smile",
];

const challengeConfig: Record<
  ChallengeType,
  { icon: ReactNode; label: string; instruction: string }
> = {
  idle: {
    icon: <Eye className="w-8 h-8" />,
    label: "Ready",
    instruction: "Position your face inside the frame",
  },
  blink: {
    icon: <Eye className="w-8 h-8" />,
    label: "Blink",
    instruction: "Please blink your eyes naturally",
  },
  "turn-left": {
    icon: <ArrowLeft className="w-8 h-8" />,
    label: "Turn Left",
    instruction: "Slowly turn your head to the left",
  },
  "turn-right": {
    icon: <ArrowRight className="w-8 h-8" />,
    label: "Turn Right",
    instruction: "Slowly turn your head to the right",
  },
  smile: {
    icon: <Smile className="w-8 h-8" />,
    label: "Smile",
    instruction: "Smile naturally while facing the camera",
  },
  "raise-eyebrows": {
    icon: <ScanFace className="w-8 h-8" />,
    label: "Raise Eyebrows",
    instruction: "Raise your eyebrows and hold for a moment",
  },
  "open-mouth": {
    icon: <Smile className="w-8 h-8" />,
    label: "Open Mouth",
    instruction: "Open your mouth naturally and keep your face centered",
  },
  "look-up": {
    icon: <ArrowUp className="w-8 h-8" />,
    label: "Look Up",
    instruction: "Tilt your gaze slightly upward",
  },
  "look-down": {
    icon: <ArrowDown className="w-8 h-8" />,
    label: "Look Down",
    instruction: "Tilt your gaze slightly downward",
  },
  complete: {
    icon: <CheckCircle2 className="w-8 h-8" />,
    label: "Verified",
    instruction: "Liveness successfully confirmed",
  },
};

function ChallengeIndicator({
  currentChallenge,
  isProcessing = false,
  progress = 0,
  isInputActive = false,
  challengeOrder,
  currentIndex,
  totalCount,
}: ChallengeIndicatorProps) {
  const config = challengeConfig[currentChallenge];
  const orderedChallenges = (challengeOrder && challengeOrder.length > 0
    ? challengeOrder
    : CHALLENGE_ORDER
  ).filter((challenge) => challenge !== "idle" && challenge !== "complete");

  const activeIndex = orderedChallenges.indexOf(currentChallenge);
  const isActiveChallenge =
    currentChallenge !== "idle" && currentChallenge !== "complete";

  return (
    <div className="glass-panel p-6 space-y-4 rounded-xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="font-display text-sm text-muted-foreground uppercase tracking-wider">
          Challenge Response
        </h3>
        {isProcessing && (
          <Loader2 className="w-4 h-4 text-primary animate-spin" />
        )}
      </div>

      {/* Challenge */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentChallenge}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -16 }}
          transition={{ duration: 0.25 }}
          className="flex flex-col items-center gap-4 py-4"
        >
          <motion.div
            className={`p-4 rounded-full ${
              currentChallenge === "complete"
                ? "bg-success/20 text-success"
                : "bg-primary/20 text-primary"
            }`}
            animate={
              isActiveChallenge
                ? { scale: [1, 1.12, 1] }
                : { scale: 1 }
            }
            transition={
              isActiveChallenge
                ? { duration: 1, repeat: Infinity }
                : undefined
            }
          >
            {config.icon}
          </motion.div>

          <div className="text-center">
            <h4
              className={`font-display text-xl font-semibold ${
                currentChallenge === "complete"
                  ? "text-success glow-text"
                  : "text-foreground"
              }`}
            >
              {config.label}
            </h4>
            <p className="text-muted-foreground text-sm mt-1">
              {config.instruction}
            </p>
          </div>
        </motion.div>
      </AnimatePresence>

      {isInputActive && isActiveChallenge && (
        <div className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-xs text-primary">
          Camera input is active. Perform the action while looking at the camera. Keep movement smooth for best matching.
        </div>
      )}

      {isActiveChallenge && (
        <div className="rounded-md border border-white/10 bg-black/20 px-3 py-2 text-xs text-muted-foreground">
          Action {(typeof currentIndex === "number" ? currentIndex : orderedChallenges.indexOf(currentChallenge)) + 1}
          {" / "}
          {totalCount ?? orderedChallenges.length}
        </div>
      )}

      {/* Progress */}
      <div className="space-y-2">
        <div className="flex justify-between text-xs font-display text-muted-foreground">
          <span>Progress</span>
          <span>{Math.round(progress)}%</span>
        </div>
        <div className="h-2 bg-secondary rounded-full overflow-hidden">
          <motion.div
            className="h-full bg-gradient-to-r from-primary to-accent rounded-full"
            animate={{ width: `${progress}%` }}
            transition={{ duration: 0.25 }}
          />
        </div>
      </div>

      {/* Status Dots */}
      <div className="flex justify-center gap-2 pt-2">
        {orderedChallenges.map((challenge, index) => {
          const isCompleted =
            currentChallenge === "complete" || activeIndex > index;
          const isCurrent = currentChallenge === challenge;

          return (
            <motion.div
              key={challenge}
              className={`w-2 h-2 rounded-full ${
                isCompleted
                  ? "bg-success"
                  : isCurrent
                  ? "bg-primary"
                  : "bg-muted"
              }`}
              animate={isCurrent ? { scale: [1, 1.4, 1] } : { scale: 1 }}
              transition={
                isCurrent ? { duration: 0.5, repeat: Infinity } : undefined
              }
            />
          );
        })}
      </div>
    </div>
  );
}

export default ChallengeIndicator;
