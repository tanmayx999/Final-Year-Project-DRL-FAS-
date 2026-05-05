import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, Scan, UserCheck, ArrowRight } from 'lucide-react';
import ThreeBackground from '@/components/ThreeBackground';
import CameraFeed from '@/components/CameraFeed';
import ChallengeIndicator, { ChallengeType } from '@/components/ChallengeIndicator';
import StatusPanel from '@/components/StatusPanel';
import { Button } from '@/components/ui/button';

type AppState = 'intro' | 'scanning' | 'verifying' | 'success' | 'failed';

const challenges: ChallengeType[] = ['blink', 'turn-left', 'turn-right'];

const Index = () => {
  const [appState, setAppState] = useState<AppState>('intro');
  const [currentChallenge, setCurrentChallenge] = useState<ChallengeType>('idle');
  const [challengeIndex, setChallengeIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [metrics, setMetrics] = useState({ confidence: 0, liveness: 0, quality: 0 });

  const startVerification = () => {
    setAppState('scanning');
    setCurrentChallenge('idle');
    setChallengeIndex(0);
    setProgress(0);
    setMetrics({ confidence: 0, liveness: 0, quality: 0 });

    // Simulate initial scan
    setTimeout(() => {
      setCurrentChallenge(challenges[0]);
    }, 2000);
  };

  // Simulate challenge progression
  useEffect(() => {
    if (appState !== 'scanning' || currentChallenge === 'idle' || currentChallenge === 'complete') return;

    const progressInterval = setInterval(() => {
      setProgress(prev => {
        if (prev >= 100) {
          clearInterval(progressInterval);
          return 100;
        }
        return prev + 2;
      });

      setMetrics(prev => ({
        confidence: Math.min(prev.confidence + Math.random() * 3, 95),
        liveness: Math.min(prev.liveness + Math.random() * 3, 92),
        quality: Math.min(prev.quality + Math.random() * 2, 88),
      }));
    }, 100);

    // Complete current challenge after progress fills
    const challengeTimeout = setTimeout(() => {
      if (challengeIndex < challenges.length - 1) {
        setChallengeIndex(prev => prev + 1);
        setCurrentChallenge(challenges[challengeIndex + 1]);
        setProgress(0);
      } else {
        setCurrentChallenge('complete');
        setAppState('verifying');
        
        // Final verification
        setTimeout(() => {
          setAppState('success');
        }, 2000);
      }
    }, 5000);

    return () => {
      clearInterval(progressInterval);
      clearTimeout(challengeTimeout);
    };
  }, [appState, currentChallenge, challengeIndex]);

  const getStatus = () => {
    switch (appState) {
      case 'intro': return 'idle';
      case 'scanning': return currentChallenge === 'idle' ? 'scanning' : 'scanning';
      case 'verifying': return 'processing';
      case 'success': return 'success';
      case 'failed': return 'failed';
      default: return 'idle';
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden">
      <ThreeBackground />

      {/* Cyber grid overlay */}
      <div className="fixed inset-0 cyber-grid opacity-20 pointer-events-none" />

      {/* Main content */}
      <div className="relative z-10 min-h-screen flex flex-col">
        {/* Header */}
        <header className="p-6 flex items-center justify-between">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-3"
          >
            <div className="p-2 rounded-xl bg-primary/20 border border-primary/30">
              <Shield className="w-6 h-6 text-primary" />
            </div>
            <div>
              <h1 className="font-display font-bold text-foreground text-lg">
                LIVENESS<span className="text-primary">GUARD</span>
              </h1>
              <p className="text-xs text-muted-foreground font-display">
                Biometric Authentication System
              </p>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex items-center gap-2 px-4 py-2 glass-panel"
          >
            <div className={`w-2 h-2 rounded-full ${
              appState === 'success' ? 'bg-success' :
              appState === 'failed' ? 'bg-destructive' :
              appState === 'intro' ? 'bg-muted-foreground' : 'bg-primary animate-pulse'
            }`} />
            <span className="text-sm font-display text-muted-foreground uppercase tracking-wider">
              {appState === 'intro' ? 'Standby' :
               appState === 'scanning' ? 'Scanning' :
               appState === 'verifying' ? 'Verifying' :
               appState === 'success' ? 'Verified' : 'Failed'}
            </span>
          </motion.div>
        </header>

        {/* Main area */}
        <main className="flex-1 container max-w-7xl mx-auto px-6 py-8">
          <AnimatePresence mode="wait">
            {appState === 'intro' ? (
              <IntroScreen onStart={startVerification} />
            ) : (
              <ScannerInterface
                currentChallenge={currentChallenge}
                progress={progress}
                metrics={metrics}
                status={getStatus()}
                appState={appState}
                onRestart={startVerification}
              />
            )}
          </AnimatePresence>
        </main>

        {/* Footer */}
        <footer className="p-6 text-center">
          <p className="text-xs text-muted-foreground font-display">
            Powered by Advanced Anti-Spoofing Technology • 256-bit Encryption
          </p>
        </footer>
      </div>
    </div>
  );
};

const IntroScreen = ({ onStart }: { onStart: () => void }) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: -20 }}
    className="flex flex-col items-center justify-center min-h-[60vh] text-center"
  >
    <motion.div
      initial={{ scale: 0.8 }}
      animate={{ scale: 1 }}
      transition={{ delay: 0.2 }}
      className="relative mb-8"
    >
      <div className="absolute inset-0 bg-primary/20 rounded-full blur-3xl animate-pulse" />
      <div className="relative p-8 glass-panel rounded-full glow-border">
        <Scan className="w-16 h-16 text-primary" />
      </div>
    </motion.div>

    <motion.h2
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 0.3 }}
      className="font-display text-4xl md:text-5xl font-bold mb-4"
    >
      <span className="text-foreground">Face </span>
      <span className="text-gradient-primary">Liveness</span>
      <span className="text-foreground"> Detection</span>
    </motion.h2>

    <motion.p
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 0.4 }}
      className="text-muted-foreground text-lg max-w-md mb-8"
    >
      Advanced biometric verification with anti-spoofing technology. 
      Prove you're real in seconds.
    </motion.p>

    {/* Features */}
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay: 0.5 }}
      className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10 max-w-2xl"
    >
      {[
        { icon: <Shield className="w-5 h-5" />, label: 'Anti-Spoof Protection' },
        { icon: <Scan className="w-5 h-5" />, label: 'Real-time Analysis' },
        { icon: <UserCheck className="w-5 h-5" />, label: '99.7% Accuracy' },
      ].map((feature, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3 glass-panel">
          <div className="text-primary">{feature.icon}</div>
          <span className="text-sm font-display text-muted-foreground">{feature.label}</span>
        </div>
      ))}
    </motion.div>

    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.6 }}
    >
      <Button variant="glow" size="xl" onClick={onStart} className="group">
        Begin Verification
        <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
      </Button>
    </motion.div>
  </motion.div>
);

interface ScannerInterfaceProps {
  currentChallenge: ChallengeType;
  progress: number;
  metrics: { confidence: number; liveness: number; quality: number };
  status: 'idle' | 'scanning' | 'processing' | 'success' | 'failed';
  appState: AppState;
  onRestart: () => void;
}

const ScannerInterface = ({
  currentChallenge,
  progress,
  metrics,
  status,
  appState,
  onRestart,
}: ScannerInterfaceProps) => (
  <motion.div
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    exit={{ opacity: 0 }}
    className="grid grid-cols-1 lg:grid-cols-3 gap-6"
  >
    {/* Left panel - Status */}
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: 0.1 }}
    >
      <StatusPanel status={status} metrics={metrics} />
    </motion.div>

    {/* Center - Camera feed */}
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: 0.2 }}
      className="lg:col-span-1"
    >
      <CameraFeed isActive={appState === 'scanning' || appState === 'verifying'} />
      
      {appState === 'success' && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 text-center"
        >
          <Button variant="outline" onClick={onRestart}>
            Verify Again
          </Button>
        </motion.div>
      )}
    </motion.div>

    {/* Right panel - Challenge */}
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: 0.3 }}
    >
      <ChallengeIndicator
        currentChallenge={currentChallenge}
        isProcessing={appState === 'verifying'}
        progress={progress}
      />
    </motion.div>
  </motion.div>
);

export default Index;
