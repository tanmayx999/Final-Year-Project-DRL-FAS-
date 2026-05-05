import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Shield,
  UserPlus,
  ScanFace,
  Fingerprint,
  Lock,
  ChevronRight,
  Activity,
  Cpu
} from "lucide-react";

import ThreeBackground from "@/components/ThreeBackground";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { API_ENDPOINTS, checkHealthWithFallback } from "@/lib/api";

function Home() {
  const navigate = useNavigate();
  const [registerOnline, setRegisterOnline] = useState<boolean | null>(null);
  const [verifyOnline, setVerifyOnline] = useState<boolean | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const checkBackendHealth = async () => {
    setCheckingHealth(true);
    try {
      const [registerOk, verifyOk] = await Promise.all([
        checkHealthWithFallback(API_ENDPOINTS.registerHealth),
        checkHealthWithFallback(API_ENDPOINTS.verifyHealth),
      ]);
      setRegisterOnline(registerOk);
      setVerifyOnline(verifyOk);
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    void checkBackendHealth();
  }, []);

  const securityFeatures = [
    { icon: <Shield className="w-5 h-5" />, label: "Anti-Spoof Protection" },
    { icon: <Lock className="w-5 h-5" />, label: "256-bit Encryption" },
    { icon: <ScanFace className="w-5 h-5" />, label: "98% Accuracy" },
    { icon: <Cpu className="w-5 h-5" />, label: "Edge AI Processing" },
  ];

  return (
    <div className="min-h-screen relative overflow-hidden bg-background">
      <ThreeBackground />
      <div className="fixed inset-0 cyber-grid pointer-events-none" />

      {/* Floating Orbs */}
      <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-primary/20 blur-[120px] pointer-events-none animate-pulse-glow" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-accent/20 blur-[120px] pointer-events-none animate-pulse-glow" style={{ animationDelay: '1s' }} />

      <div className="relative z-10 min-h-screen flex flex-col">
        {/* Navigation */}
        <header className="px-8 py-6 flex items-center justify-between border-b border-white/5 bg-background/20 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            className="flex items-center gap-4 group cursor-pointer"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") navigate("/");
            }}
          >
            <div className="relative p-2.5 rounded-xl bg-primary/10 border border-primary/20 group-hover:border-primary/50 transition-colors">
              <div className="absolute inset-0 bg-primary/20 rounded-xl blur-md opacity-0 group-hover:opacity-100 transition-opacity" />
              <Shield className="w-6 h-6 text-primary relative z-10" />
            </div>
            <div>
              <h1 className="font-display font-bold text-foreground text-2xl tracking-tight">
                SPOOF<span className="text-primary glow-text">GUARD</span>
              </h1>
              <p className="text-[10px] text-muted-foreground font-mono uppercase tracking-[0.2em]">
                Biometric Terminal v2.0
              </p>
            </div>
          </motion.div>

          <div className="flex items-center gap-6">
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.5 }}
              className="hidden md:flex items-center gap-4 px-4 py-2 rounded-full border border-white/5 bg-black/20 backdrop-blur-xl"
            >
              <StatusIndicator label="SYS" online={registerOnline && verifyOnline} />
              <div className="w-[1px] h-4 bg-white/10" />
              <StatusIndicator label="API" online={true} />
              <Button variant="ghost" size="icon" className="w-6 h-6 rounded-full hover:bg-white/10" onClick={checkBackendHealth}>
                <Activity className={`w-3 h-3 ${checkingHealth ? 'animate-spin' : ''}`} />
              </Button>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6 }}
              className="flex items-center gap-3"
            >
              <ThemeToggle />
              <Button
                variant="outline"
                className="rounded-full border-white/10 hover:border-primary/50 hover:bg-primary/10 transition-all"
                onClick={() => navigate("/admin")}
              >
                Admin Console
              </Button>
            </motion.div>
          </div>
        </header>

        {/* Hero Section */}
        <main className="flex-1 flex flex-col items-center justify-center px-6 py-12">
          <motion.div
            initial={{ opacity: 0, scale: 0.8, filter: "blur(20px)" }}
            animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
            transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
            className="text-center mb-16 relative"
          >
            <div className="relative inline-block mb-8">
              <div className="absolute inset-0 bg-primary/40 rounded-full blur-[60px] animate-pulse" />
              <div className="relative p-6 glass-panel rounded-full glow-border">
                <Fingerprint className="w-24 h-24 text-primary" strokeWidth={1} />
              </div>
            </div>

            <h2 className="font-display text-5xl md:text-7xl font-bold mb-6 tracking-tight leading-tight">
              <span className="text-foreground">Next-Gen </span>
              <span className="text-gradient-primary glow-text">Identity</span>
              <br />
              <span className="text-foreground">Verification</span>
            </h2>

            <p className="text-muted-foreground text-lg md:text-xl max-w-2xl mx-auto font-light leading-relaxed">
              Military-grade face liveness detection powered by Deep Learning.
              Authenticate with absolute certainty in milliseconds.
            </p>
          </motion.div>

          {/* Action Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-4xl relative z-20">
            {/* Register Card */}
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              className="glass-panel glass-panel-hover p-10 cursor-pointer group flex flex-col items-start"
              role="button"
              tabIndex={0}
              onClick={() => navigate("/register")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") navigate("/register");
              }}
            >
              <div className="p-4 rounded-2xl bg-success/10 border border-success/20 mb-6 group-hover:bg-success/20 group-hover:scale-110 transition-all duration-300">
                <UserPlus className="w-10 h-10 text-success" />
              </div>
              <h3 className="font-display text-3xl font-bold mb-3 text-foreground group-hover:text-success transition-colors">
                Initialize Profile
              </h3>
              <p className="text-muted-foreground text-base mb-8 flex-1 leading-relaxed">
                Scan your face and establish your biometric baseline. Secure, encrypted, and instantaneous.
              </p>
              <div className="flex items-center text-success font-medium tracking-wide">
                Commence Registration <ChevronRight className="w-5 h-5 ml-2 group-hover:translate-x-2 transition-transform" />
              </div>
            </motion.div>

            {/* Verify Card */}
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3, duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
              className="glass-panel glass-panel-hover p-10 cursor-pointer group flex flex-col items-start"
              role="button"
              tabIndex={0}
              onClick={() => navigate("/verify")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") navigate("/verify");
              }}
            >
              <div className="p-4 rounded-2xl bg-primary/10 border border-primary/20 mb-6 group-hover:bg-primary/20 group-hover:scale-110 transition-all duration-300">
                <ScanFace className="w-10 h-10 text-primary" />
              </div>
              <h3 className="font-display text-3xl font-bold mb-3 text-foreground group-hover:text-primary transition-colors">
                Authenticate Identity
              </h3>
              <p className="text-muted-foreground text-base mb-8 flex-1 leading-relaxed">
                Verify your identity against your established baseline. Impenetrable to spoofing attempts.
              </p>
              <div className="flex items-center text-primary font-medium tracking-wide">
                Initiate Scan <ChevronRight className="w-5 h-5 ml-2 group-hover:translate-x-2 transition-transform" />
              </div>
            </motion.div>
          </div>

          {/* Security Features Bottom */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8, duration: 1 }}
            className="mt-20 flex flex-wrap justify-center gap-6"
          >
            {securityFeatures.map((feature, idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 px-5 py-2.5 rounded-full bg-white/5 border border-white/5 backdrop-blur-sm hover:bg-white/10 transition-colors"
              >
                <div className="text-primary">{feature.icon}</div>
                <span className="text-sm font-medium text-foreground/80 tracking-wide">
                  {feature.label}
                </span>
              </div>
            ))}
          </motion.div>
        </main>
      </div>
    </div>
  );
}

function StatusIndicator({ label, online }: { label: string; online: boolean | null }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] font-mono text-muted-foreground uppercase">{label}</span>
      <div className={`w-2 h-2 rounded-full shadow-[0_0_8px_rgba(0,0,0,0.5)] ${
        online === null ? 'bg-yellow-500 animate-pulse' : 
        online ? 'bg-success' : 'bg-destructive'
      }`} />
    </div>
  );
}

export default Home;
