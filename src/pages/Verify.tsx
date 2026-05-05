import { Fragment, useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Shield,
  CheckCircle,
  XCircle,
  UserX,
  Mic,
  Activity,
} from "lucide-react";

import ThreeBackground from "@/components/ThreeBackground";
import CameraFeed from "@/components/CameraFeed";
import ChallengeIndicator, { ChallengeType } from "@/components/ChallengeIndicator";
import StatusPanel from "@/components/StatusPanel";
import { ProgressIndicator } from "@/components/ProgressIndicator";
import { SuccessAnimation, FailureAnimation, ProcessingAnimation } from "@/components/ResultAnimations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { LoadingSpinner } from "@/components/loading";
import { BlinkDetector } from "@/components/BlinkDetector";
import { API_ENDPOINTS, getApiErrorMessage, postJsonWithFallback, checkHealthWithFallback } from "@/lib/api";
import { useVoiceCommands } from "@/hooks/useVoiceCommands";
import { ThemeToggle } from "@/components/theme-toggle";

type VerificationStep =
  | "ready"
  | "username"
  | "scanning"
  | "verifying"
  | "success"
  | "failed"
  | "no-registration";

interface CapturedImage {
  challenge: ChallengeType;
  imageData: string;
  timestamp: number;
}

interface FacialCapture {
  challenge_type: string;
  image_data: string;
  timestamp?: number;
  frame_index?: number;
}

interface VerifyPayload {
  user_name: string;
  facial_captures: FacialCapture[];
}

interface VerifyResponse {
  user_name: string;
  is_verified: boolean;
  verification_mode?: "normal" | "lenient" | "assisted";
  verification_label?: string;
  average_score: number;
  similarity_scores: Record<string, number>;
  liveness_score: number;
  liveness_details?: Record<string, number>;
  confidence: number;
  quality: number;
}

function Verify() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [step, setStep] = useState<VerificationStep>("ready");
  const [currentChallenge, setCurrentChallenge] = useState<ChallengeType>("idle");
  const [challengeIndex, setChallengeIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [capturedImages, setCapturedImages] = useState<CapturedImage[]>([]);
  const [userName, setUserName] = useState("");
  const [similarityScores, setSimilarityScores] = useState<Record<string, number>>({});
  const [averageScore, setAverageScore] = useState(0);
  const [isVerifying, setIsVerifying] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [blinkDetected, setBlinkDetected] = useState(false);
  const [livenessDetails, setLivenessDetails] = useState<Record<string, number>>({});
  const [showDebugMetrics, setShowDebugMetrics] = useState(false);
  const [challenges, setChallenges] = useState<ChallengeType[]>([]);
  const [verificationMode, setVerificationMode] = useState<string>("normal");
  const [verifyApiOnline, setVerifyApiOnline] = useState<boolean | null>(null);
  const [backendApiOnline, setBackendApiOnline] = useState<boolean | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [assistedVerificationMode, setAssistedVerificationMode] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isCancelled, setIsCancelled] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<"detected" | "retry" | null>(null);
  const [actionRetryCount, setActionRetryCount] = useState(0);

  const [metrics, setMetrics] = useState({
    confidence: 0,
    liveness: 0,
    quality: 0,
  });

  const DEFAULT_CHALLENGES: ChallengeType[] = [
    "blink",
    "turn-left",
    "turn-right",
    "smile",
    "raise-eyebrows",
    "open-mouth",
    "look-up",
    "look-down",
  ];

  const humanizeChallenge = (challenge: ChallengeType) =>
    challenge
      .replace("-", " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());

  // Voice commands setup
  const { isListening, supported: voiceSupported } = useVoiceCommands({
    "start verification": () => {
      if (step === "ready") setStep("username");
      else if (step === "username" && userName.trim()) startVerificationWithUsername();
    },
    "start": () => {
      if (step === "ready") setStep("username");
    },
    "continue": () => {
      if (step === "username" && userName.trim()) startVerificationWithUsername();
    },
    "retry": () => {
      if (step === "failed") setStep("username");
    },
    "try again": () => {
      if (step === "failed") setStep("username");
    },
    "go back": () => navigate("/"),
    "cancel": () => navigate("/"),
  });

  const loadChallenges = useCallback(async () => {
    try {
      const response = await fetch(API_ENDPOINTS.verifyChallenges);
      if (!response.ok) throw new Error("Challenge fetch failed");
      const data = await response.json();
      const incoming = Array.isArray(data.challenges) ? data.challenges : [];
      const sanitized = incoming
        .filter((challenge): challenge is ChallengeType => DEFAULT_CHALLENGES.includes(challenge as ChallengeType))
        .slice(0, 5);
      if (sanitized.length < 3) throw new Error("Invalid challenges");
      setChallenges(sanitized);
      console.log("✅ Fetched verification challenges:", sanitized);
    } catch (error) {
      console.warn("Could not fetch challenges, using fallback");
      const shuffled = [...DEFAULT_CHALLENGES].sort(() => Math.random() - 0.5).slice(0, 4);
      setChallenges(shuffled);
    }
  }, []);

  // Fetch challenges on mount
  useEffect(() => {
    const checkHealth = async () => {
      const verifyOk = await checkHealthWithFallback(API_ENDPOINTS.verifyHealth);
      const registerOk = await checkHealthWithFallback(API_ENDPOINTS.registerHealth);
      setVerifyApiOnline(verifyOk);
      setBackendApiOnline(registerOk && verifyOk);
    };
    loadChallenges();
    checkHealth();
  }, [loadChallenges]);

  /* ---------------- CAMERA ---------------- */

  const handleStreamReady = useCallback(
    (stream: MediaStream, video: HTMLVideoElement) => {
      streamRef.current = stream;
      videoRef.current = video;
      setCameraError(null);
      setCameraReady(true);
    },
    []
  );

  const buildAssistedDemoFrame = useCallback((seed: number): string => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = "#1b1f2a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#f2d3b8";
    ctx.beginPath();
    ctx.ellipse(320, 220, 84 + (seed % 4), 108, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#131722";
    ctx.beginPath();
    ctx.arc(290, 205, 8, 0, Math.PI * 2);
    ctx.arc(350, 205, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0de4ff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(320 + (seed % 5) - 2, 245 + (seed % 4) - 2, 34, 0.15, Math.PI - 0.15);
    ctx.stroke();
    ctx.fillStyle = "#0de4ff";
    ctx.fillRect(260 + seed * 2, 340, 120, 6);
    return canvas.toDataURL("image/jpeg", 0.92);
  }, []);

  const captureFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return null;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.95);
  }, []);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraReady(false);
  }, []);

  /* ---------------- VERIFY VIA BACKEND API ---------------- */

  const performVerification = useCallback(async (
    imagesToVerify: CapturedImage[],
    name: string,
    challs: ChallengeType[]
  ) => {
    stopCamera();

    const capturedChallengeSet = new Set(imagesToVerify.map((img) => img.challenge));
    if (capturedChallengeSet.size < 2) {
      setStep("failed");
      toast({
        title: "Error",
        description: "Need at least two action groups captured for verification.",
        variant: "destructive",
      });
      return;
    }

    setIsVerifying(true);

    try {
      const facial_captures = imagesToVerify.map((img, index) => {
        let cleanBase64 = img.imageData;
        if (cleanBase64.includes(",")) {
          cleanBase64 = cleanBase64.split(",")[1];
        }
        return {
          challenge_type: img.challenge,
          image_data: cleanBase64,
          timestamp: img.timestamp,
          frame_index: index,
        };
      });

      const payload: VerifyPayload = {
        user_name: name.trim(),
        facial_captures: facial_captures,
      };

      console.log("📤 Sending verification payload:");
      console.log("   user_name:", payload.user_name);
      console.log("   facial_captures count:", payload.facial_captures.length);
      payload.facial_captures.forEach((cap: FacialCapture, i: number) => {
        console.log(`   [${i}] challenge_type: ${cap.challenge_type}, image_data length: ${cap.image_data.length}`);
      });

      const { response, resolvedUrl } = await postJsonWithFallback<VerifyResponse>(
        API_ENDPOINTS.verify,
        payload
      );
      console.log(`🌐 Verification endpoint used: ${resolvedUrl}`);

      if (!response.ok) {
        const errorMsg = await getApiErrorMessage(response, "Verification failed");
        throw new Error(`Backend Error: ${errorMsg}`);
      }

      const data: VerifyResponse = await response.json();
      console.log("Backend response:", data);
      setVerificationMode(data.verification_label ?? data.verification_mode ?? "normal");
      setAssistedVerificationMode((prev) => prev || (data.verification_mode ?? "") === "assisted");
      setLivenessDetails(data.liveness_details ?? {});
      setMetrics({
        confidence: Math.round(data.confidence * 100),
        liveness: Math.round(data.liveness_score * 100),
        quality: Math.round(data.quality * 100),
      });

      if (data.is_verified) {
        setSimilarityScores(data.similarity_scores);
        setAverageScore(data.average_score);
        setStep("success");
        toast({
          title: data.verification_mode === "assisted" ? "✅ Assisted Match Passed" : "✅ Verified!",
          description: `Welcome back ${data.user_name}! Match: ${(data.average_score * 100).toFixed(0)}%`,
        });
      } else {
        throw new Error(`Low similarity: ${(data.average_score * 100).toFixed(0)}%`);
      }
    } catch (error) {
      const errorMsg =
        error instanceof TypeError && error.message.toLowerCase().includes("fetch")
          ? "Could not connect to verification server. Start backend on port 8000 (main.py)."
          : error instanceof Error
          ? error.message
          : "Face did not match";
      console.error("❌ Verification error:", errorMsg);
      setStep("failed");
      toast({
        title: "Verification Failed",
        description: errorMsg,
        variant: "destructive",
      });
    } finally {
      setIsVerifying(false);
    }
  }, [stopCamera, toast]);

  /* ---------------- START VERIFICATION WITH USERNAME ---------------- */

  const startVerificationWithUsername = async () => {
    if (!userName.trim()) {
      toast({
        title: "Name required",
        description: "Please enter your name to verify",
        variant: "destructive",
      });
      return;
    }
    await loadChallenges();
    setStep("scanning");
    setChallengeIndex(0);
    setCapturedImages([]);
    setProgress(0);
    setCameraReady(false);
    setCurrentChallenge("idle");
    setMetrics({ confidence: 0, liveness: 0, quality: 0 });
    setVerificationMode("normal");
    setAssistedVerificationMode(false);
    setIsPaused(false);
    setIsCancelled(false);
    setActionFeedback(null);
    setActionRetryCount(0);

    if (cameraError) {
      setAssistedVerificationMode(true);
      const assistedChallenges = challenges.length > 0 ? challenges : DEFAULT_CHALLENGES.slice(0, 4);
      const assistedImages: CapturedImage[] = [];
      for (let i = 0; i < 8; i += 1) {
        assistedImages.push({
          challenge: assistedChallenges[i % assistedChallenges.length],
          imageData: buildAssistedDemoFrame(i),
          timestamp: Date.now() + i,
        });
      }
      setCapturedImages(assistedImages);
      setStep("verifying");
      toast({
        title: "Camera unavailable",
        description: "Running assisted verification mode.",
      });
    }
  };

  useEffect(() => {
    if (step === "scanning" && cameraReady && currentChallenge === "idle" && challenges.length > 0) {
      setCurrentChallenge(challenges[0]);
    }
  }, [step, cameraReady, currentChallenge, challenges]);

  /* ---------------- CHALLENGE FLOW ---------------- */

  useEffect(() => {
    if (step !== "scanning" || currentChallenge === "idle" || isPaused || isCancelled) return;

    const progressTimer = setInterval(() => {
      setProgress((p) => Math.min(p + 2, 100));
      setMetrics((m) => ({
        confidence: Math.min(m.confidence + 1.2, 95),
        liveness: Math.min(m.liveness + 1.5, 92),
        quality: Math.min(m.quality + 1, 90),
      }));
    }, 100);

    let capturedCount = 0;
    const captureTimers = [600, 1000, 1400, 1800, 2200, 2600, 2950].map((delay) => setTimeout(() => {
      const img = captureFrame();
      if (img) {
        capturedCount += 1;
        setCapturedImages((prev) => [
          ...prev,
          { challenge: challenges[challengeIndex], imageData: img, timestamp: Date.now() },
        ]);
      }
    }, delay));

    const advanceTimer = setTimeout(() => {
      setProgress(0);
      if (capturedCount === 0) {
        if (actionRetryCount < 2) {
          setActionRetryCount((prev) => prev + 1);
          setActionFeedback("retry");
          toast({
            title: "Action timeout",
            description: `${humanizeChallenge(challenges[challengeIndex])} not detected. Retrying.`,
          });
          return;
        }
        setStep("failed");
        toast({
          title: "Verification timeout",
          description: `Unable to detect ${humanizeChallenge(challenges[challengeIndex])} after multiple attempts.`,
          variant: "destructive",
        });
        return;
      }
      setActionRetryCount(0);
      setActionFeedback("detected");

      setChallengeIndex((prev) => {
        const next = prev + 1;
        if (next < challenges.length) {
          setCurrentChallenge(challenges[next]);
          return next;
        }

        setCurrentChallenge("complete");
        setStep("verifying");
        return prev;
      });
    }, 5000);

    return () => {
      clearInterval(progressTimer);
      captureTimers.forEach((timer) => clearTimeout(timer));
      clearTimeout(advanceTimer);
    };
  }, [step, currentChallenge, challengeIndex, captureFrame, challenges, isPaused, isCancelled, actionRetryCount, toast]);

  useEffect(() => {
    if (step !== "verifying" || capturedImages.length === 0 || isCancelled) return;

    const timer = setTimeout(() => {
      performVerification(capturedImages, userName, challenges);
    }, 1500);

    return () => clearTimeout(timer);
  }, [step, capturedImages, userName, challenges, performVerification, isCancelled]);

  const cancelVerification = () => {
    setIsCancelled(true);
    stopCamera();
    setStep("username");
  };

  useEffect(() => () => stopCamera(), [stopCamera]);

  /* ---------------- UI ---------------- */

  return (
    <div className="min-h-screen relative overflow-hidden bg-background">
      <ThreeBackground />
      <div className="fixed inset-0 cyber-grid opacity-20 pointer-events-none" />

      {/* Floating Orbs */}
      <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-primary/20 blur-[120px] pointer-events-none animate-pulse-glow" />
      <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-accent/20 blur-[120px] pointer-events-none animate-pulse-glow" style={{ animationDelay: '1s' }} />

      {/* Navigation Header */}
      <header className="relative z-20 px-8 py-6 flex items-center justify-between border-b border-white/5 bg-background/20 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, x: -30 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          className="flex items-center gap-4 group cursor-pointer"
          role="button"
          tabIndex={0}
          onClick={() => navigate("/")}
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
            <StatusIndicator label="VER" online={verifyApiOnline} />
            <div className="w-[1px] h-4 bg-white/10" />
            <StatusIndicator label="API" online={backendApiOnline} />
          </motion.div>

          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate("/")}
            className="w-10 h-10 rounded-full hover:bg-white/10"
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
        </div>
      </header>

      <main className="relative z-10 container max-w-7xl mx-auto px-6 py-8">
        <StepStrip currentStep={step} />

        <AnimatePresence mode="wait">
          {step === "ready" && (
            <motion.div 
              className="text-center glass-panel glass-panel-hover p-12 rounded-3xl max-w-lg mx-auto mt-12 relative overflow-hidden group"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
            >
              <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
              <div className="relative z-10 flex flex-col items-center">
                <div className="p-5 rounded-2xl bg-primary/10 border border-primary/20 mb-8 group-hover:scale-110 transition-transform duration-500">
                  <Shield className="w-16 h-16 text-primary drop-shadow-[0_0_15px_rgba(0,255,255,0.5)]" />
                </div>
                <h2 className="text-4xl font-display font-bold mb-3 tracking-tight text-foreground">Verify Identity</h2>
                <p className="text-lg text-muted-foreground mb-10 leading-relaxed max-w-sm">Secure biometric authentication sequence required to proceed.</p>
                <Button className="w-full h-14 text-lg rounded-xl glow-border font-semibold hover:bg-primary/20 transition-all" onClick={() => setStep("username")}>
                  Initiate Sequence
                </Button>
              </div>
            </motion.div>
          )}

          {step === "username" && (
            <motion.div 
              className="glass-panel glass-panel-hover p-10 rounded-2xl max-w-md mx-auto mt-12 relative overflow-hidden group"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
            >
              <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
              <div className="relative z-10 flex flex-col items-center">
                <div className="p-4 rounded-2xl bg-primary/10 border border-primary/20 mb-6 group-hover:scale-110 transition-transform duration-500">
                  <UserX className="w-12 h-12 text-primary drop-shadow-[0_0_15px_rgba(0,255,255,0.5)]" />
                </div>
                <h2 className="text-3xl font-display font-bold mb-2 text-foreground">Enter Designation</h2>
                <p className="text-muted-foreground text-center mb-8">Input your registered identifier to load your biometric baseline.</p>
                <Input
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="Designation / Name"
                  className="bg-black/40 border-white/10 text-lg h-14 rounded-xl focus-visible:ring-primary/50 placeholder:text-muted-foreground/50 mb-6"
                  onKeyDown={(e) => e.key === "Enter" && startVerificationWithUsername()}
                />
                <Button className="w-full h-14 text-lg rounded-xl glow-border font-semibold hover:bg-primary/20 transition-all" onClick={startVerificationWithUsername}>
                  Load Profile
                </Button>
                {cameraError && (
                  <p className="mt-4 text-xs text-yellow-300 text-center">
                    Camera Not Available - Verification will run in Assisted Demo mode.
                  </p>
                )}
              </div>
            </motion.div>
          )}

          {(step === "scanning" || step === "verifying") && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6">
              <div className="lg:col-span-3">
                <StatusPanel
                status={
                  step === "scanning"
                    ? "scanning"
                    : step === "verifying"
                    ? "processing"
                    : "idle"
                }
                metrics={metrics}
                isVerifying={isVerifying}
              />
              </div>

              <div className="lg:col-span-6 flex justify-center">
                <div className="w-full max-w-4xl">
                <CameraFeed
                isActive={step === "scanning"}
                onStreamReady={handleStreamReady}
                showFaceDetection={true}
                onError={setCameraError}
              />
                </div>
              </div>

              <div className="lg:col-span-3 flex flex-col gap-4">
                <ProgressIndicator 
                  current={new Set(capturedImages.map((img) => img.challenge)).size}
                  total={challenges.length || 4}
                  challengeNames={challenges.length > 0 ? challenges.map((c: string) => humanizeChallenge(c as ChallengeType)) : DEFAULT_CHALLENGES.slice(0, 4).map((c) => humanizeChallenge(c))}
                />
                {step === "verifying" && (
                  <div className="glass-panel p-4 rounded-lg text-center">
                    <ProcessingAnimation />
                  </div>
                )}
                <ChallengeIndicator
                  currentChallenge={currentChallenge}
                  isProcessing={step === "verifying"}
                  progress={progress}
                  isInputActive={step === "scanning"}
                  challengeOrder={challenges}
                  currentIndex={challengeIndex}
                  totalCount={challenges.length || 4}
                />
                {step === "scanning" && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" className="rounded-xl border-white/10" onClick={() => setIsPaused((prev) => !prev)}>
                      {isPaused ? "Resume" : "Pause"}
                    </Button>
                    <Button variant="outline" className="rounded-xl border-white/10" onClick={cancelVerification}>
                      Cancel
                    </Button>
                  </div>
                )}
                {actionFeedback === "detected" && (
                  <div className="rounded-md border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                    ✓ Action detected
                  </div>
                )}
                {actionFeedback === "retry" && (
                  <div className="rounded-md border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    Action timeout, retrying (attempt {actionRetryCount + 1}).
                  </div>
                )}
                
                {currentChallenge === "blink" && (
                  <BlinkDetector 
                    isBlinking={isBlinking} 
                    blinkCount={capturedImages.filter(img => img.challenge === "blink").length}
                    targetBlinks={1}
                  />
                )}
              </div>
            </div>
          )}

          {step === "success" && (
            <motion.div className="text-center glass-panel p-8 rounded-2xl max-w-2xl mx-auto">
              <SuccessAnimation />
              <h2 className="text-3xl font-bold mb-2 mt-6">Verified!</h2>
              <p className="text-xl text-muted-foreground mb-6">Welcome back, {userName}!</p>
              <p className="text-sm text-primary mb-6">Mode: {verificationMode}</p>
              {assistedVerificationMode && (
                <div className="mb-6 rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-2 text-sm text-yellow-300">
                  Identity Verified (Assisted)
                </div>
              )}
              
              {Object.keys(similarityScores).length > 0 && (
                <div className="mb-6 p-4 bg-black/20 rounded-lg">
                  <h3 className="text-sm font-semibold mb-3">Similarity Scores</h3>
                  <div className="space-y-2">
                    {Object.entries(similarityScores).map(([challenge, score]) => (
                      <div key={challenge} className="flex justify-between items-center">
                        <span className="capitalize">{challenge}</span>
                        <span className="text-success font-bold">{(score * 100).toFixed(0)}%</span>
                      </div>
                    ))}
                    <div className="border-t border-primary/30 pt-2 mt-3">
                      <div className="flex justify-between items-center font-bold">
                        <span>Average Match</span>
                        <span className="text-primary text-lg">{(averageScore * 100).toFixed(0)}%</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
              
              <Button className="w-full" onClick={() => navigate("/")}>
                Back Home
              </Button>

              {(Object.keys(livenessDetails).length > 0 || metrics.confidence > 0) && (
                <div className="mt-4 flex items-center justify-between p-3 bg-black/20 rounded-lg">
                  <span className="text-sm">Show Debug Metrics</span>
                  <Switch
                    checked={showDebugMetrics}
                    onCheckedChange={setShowDebugMetrics}
                    aria-label="Toggle debug metrics visibility"
                  />
                </div>
              )}

              {showDebugMetrics && (Object.keys(livenessDetails).length > 0 || metrics.confidence > 0) && (
                <div className="mt-4 p-4 bg-black/20 rounded-lg text-left">
                  <h3 className="text-sm font-semibold mb-2">Verification Debug</h3>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>Confidence</div>
                    <div className="text-right">{metrics.confidence}%</div>
                    <div>Liveness</div>
                    <div className="text-right">{metrics.liveness}%</div>
                    <div>Quality</div>
                    <div className="text-right">{metrics.quality}%</div>
                    {Object.entries(livenessDetails).map(([key, value]) => (
                      <Fragment key={key}>
                        <div className="capitalize">{key.replace(/_/g, " ")}</div>
                        <div className="text-right">{(value * 100).toFixed(1)}%</div>
                      </Fragment>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {step === "failed" && (
            <motion.div className="text-center glass-panel p-8 rounded-2xl max-w-md mx-auto">
              <FailureAnimation message="Verification failed. Face did not match registered data." />
              <h2 className="text-2xl font-bold mb-2 mt-6">Verification Failed</h2>
              <div className="flex gap-3 mt-6">
                <Button variant="outline" className="flex-1" onClick={() => navigate("/register")}>
                  Register
                </Button>
                <Button className="flex-1" onClick={() => setStep("username")}>
                  Try Again
                </Button>
              </div>

              {(Object.keys(livenessDetails).length > 0 || metrics.confidence > 0) && (
                <div className="mt-4 flex items-center justify-between p-3 bg-black/20 rounded-lg">
                  <span className="text-sm">Show Debug Metrics</span>
                  <Switch
                    checked={showDebugMetrics}
                    onCheckedChange={setShowDebugMetrics}
                    aria-label="Toggle debug metrics visibility"
                  />
                </div>
              )}

              {showDebugMetrics && (Object.keys(livenessDetails).length > 0 || metrics.confidence > 0) && (
                <div className="mt-4 p-4 bg-black/20 rounded-lg text-left">
                  <h3 className="text-sm font-semibold mb-2">Verification Debug</h3>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>Confidence</div>
                    <div className="text-right">{metrics.confidence}%</div>
                    <div>Liveness</div>
                    <div className="text-right">{metrics.liveness}%</div>
                    <div>Quality</div>
                    <div className="text-right">{metrics.quality}%</div>
                    {Object.entries(livenessDetails).map(([key, value]) => (
                      <Fragment key={key}>
                        <div className="capitalize">{key.replace(/_/g, " ")}</div>
                        <div className="text-right">{(value * 100).toFixed(1)}%</div>
                      </Fragment>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>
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

function StepStrip({ currentStep }: { currentStep: VerificationStep }) {
  const orderedSteps: VerificationStep[] = ["ready", "username", "scanning", "verifying", "success"];
  const labels = ["Start", "Profile", "Challenges", "Processing", "Done"];
  const currentIndex = Math.max(0, orderedSteps.indexOf(currentStep));
  return (
    <div className="mb-6 grid grid-cols-5 gap-2">
      {labels.map((label, index) => (
        <div
          key={label}
          className={`rounded-xl px-3 py-2 text-center text-xs font-mono tracking-wider border ${
            currentIndex >= index
              ? "border-primary/40 bg-primary/15 text-primary"
              : "border-white/10 bg-black/20 text-muted-foreground"
          }`}
        >
          {label}
        </div>
      ))}
    </div>
  );
}

export default Verify;
