import { motion } from "framer-motion";

interface ProgressIndicatorProps {
  current: number;
  total: number;
  challengeNames?: string[];
}

export function ProgressIndicator({
  current,
  total,
  challengeNames,
}: ProgressIndicatorProps) {
  const percentage = (current / total) * 100;

  return (
    <div className="w-full space-y-3">
      {/* Progress bar */}
      <div className="relative h-2 bg-muted rounded-full overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${percentage}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
          className="h-full bg-gradient-to-r from-primary to-purple-500 rounded-full"
        />
      </div>

      {/* Challenge indicators */}
      <div className="flex justify-between items-center gap-2">
        {Array.from({ length: total }).map((_, idx) => (
          <motion.div
            key={idx}
            className="flex-1 flex flex-col items-center gap-1"
            initial={{ scale: 0.8, opacity: 0.5 }}
            animate={{
              scale: idx < current ? 1.1 : 1,
              opacity: idx < current ? 1 : idx === current ? 1 : 0.6,
            }}
            transition={{ duration: 0.3 }}
          >
            {/* Circle indicator */}
            <motion.div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                idx < current
                  ? "bg-green-500 text-white"
                  : idx === current
                    ? "bg-primary text-primary-foreground ring-2 ring-primary ring-offset-2"
                    : "bg-muted text-muted-foreground"
              }`}
            >
              {idx < current ? "✓" : idx + 1}
            </motion.div>

            {/* Challenge name */}
            {challengeNames && (
              <span
                className={`text-xs text-center font-medium truncate ${
                  idx === current ? "text-primary" : "text-muted-foreground"
                }`}
              >
                {challengeNames[idx] || `Challenge ${idx + 1}`}
              </span>
            )}
          </motion.div>
        ))}
      </div>

      {/* Text indicator */}
      <p className="text-center text-sm text-muted-foreground font-medium">
        Challenge {current} of {total}
      </p>
    </div>
  );
}
