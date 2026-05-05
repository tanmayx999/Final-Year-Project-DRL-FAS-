import { motion } from "framer-motion";
import { CheckCircle, XCircle } from "lucide-react";

export function SuccessAnimation() {
  return (
    <motion.div
      className="flex flex-col items-center gap-4"
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{
        type: "spring",
        stiffness: 100,
        damping: 15,
      }}
    >
      <motion.div
        animate={{ rotate: [0, 360] }}
        transition={{ duration: 0.6, ease: "easeInOut" }}
      >
        <CheckCircle className="w-20 h-20 text-green-500" />
      </motion.div>
      <motion.h2
        className="text-2xl font-bold text-green-500"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
      >
        Success!
      </motion.h2>
      <motion.p
        className="text-sm text-muted-foreground text-center"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5 }}
      >
        All challenges completed successfully
      </motion.p>
    </motion.div>
  );
}

export function FailureAnimation({ message }: { message: string }) {
  return (
    <motion.div
      className="flex flex-col items-center gap-4"
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{
type: "spring",
        stiffness: 100,
        damping: 15,
      }}
    >
      <motion.div
        animate={{ rotate: [0, 15, -15, 0], scale: [1, 1.1, 1] }}
        transition={{ duration: 0.6, ease: "easeInOut" }}
      >
        <XCircle className="w-20 h-20 text-red-500" />
      </motion.div>
      <motion.h2
        className="text-2xl font-bold text-red-500"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
      >
        Failed
      </motion.h2>
      <motion.p
        className="text-sm text-muted-foreground text-center"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5 }}
      >
        {message}
      </motion.p>
    </motion.div>
  );
}

export function ProcessingAnimation() {
  return (
    <motion.div className="flex flex-col items-center gap-4">
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
      >
        <div className="w-12 h-12 border-3 border-primary border-t-transparent rounded-full" />
      </motion.div>
      <motion.p
        className="text-sm font-medium text-muted-foreground"
        animate={{ opacity: [0.5, 1, 0.5] }}
        transition={{ duration: 1.5, repeat: Infinity }}
      >
        Processing...
      </motion.p>
    </motion.div>
  );
}
