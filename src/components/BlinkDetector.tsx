  import { motion } from 'framer-motion';
import { Eye, EyeOff } from 'lucide-react';

interface BlinkDetectorProps {
  isBlinking?: boolean;
  blinkCount?: number;
  targetBlinks?: number;
}

export function BlinkDetector({ 
  isBlinking = false, 
  blinkCount = 0, 
  targetBlinks = 1 
}: BlinkDetectorProps) {
  const isComplete = blinkCount >= targetBlinks;

  return (
    <motion.div 
      className="glass-panel p-4 rounded-lg text-center space-y-3"
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
    >
      {/* Blink Status Indicator */}
      <div className="flex items-center justify-center gap-3">
        <motion.div
          animate={isBlinking ? { scale: [1, 1.2, 1] } : { scale: 1 }}
          transition={{ duration: 0.3 }}
          className={`p-3 rounded-full ${
            isBlinking
              ? 'bg-warning/20 text-warning'
              : isComplete
              ? 'bg-success/20 text-success'
              : 'bg-primary/20 text-primary'
          }`}
        >
          {isBlinking || isComplete ? (
            <EyeOff className="w-6 h-6" />
          ) : (
            <Eye className="w-6 h-6" />
          )}
        </motion.div>
        
        <div className="text-left">
          <p className="text-sm font-medium">
            {isBlinking ? '👀 Detected blink!' : isComplete ? '✅ Blink captured!' : '👁️ Waiting for blink...'}
          </p>
          <p className="text-xs text-muted-foreground">
            {blinkCount}/{targetBlinks} blinks recorded
          </p>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2 bg-secondary rounded-full overflow-hidden">
        <motion.div
          className={`h-full ${
            isComplete
              ? 'bg-success'
              : isBlinking
              ? 'bg-warning'
              : 'bg-primary'
          }`}
          animate={{ width: `${(blinkCount / targetBlinks) * 100}%` }}
          transition={{ duration: 0.3 }}
        />
      </div>

      {/* Success Message */}
      {isComplete && (
        <motion.p
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-xs font-semibold text-success animate-pulse"
        >
          Blink successfully recorded! ✨
        </motion.p>
      )}
    </motion.div>
  );
}
