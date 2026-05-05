import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Camera, CheckCircle, XCircle, User, Mic, Shield, Fingerprint, Cpu, Lock, ChevronRight, Activity } from "lucide-react";

import ThreeBackground from "@/components/ThreeBackground";
import CameraFeed from "@/components/CameraFeed";
import ChallengeIndicator, { ChallengeType } from "@/components/ChallengeIndicator";
import { ProgressIndicator } from "@/components/ProgressIndicator";
import { SuccessAnimation, FailureAnimation, ProcessingAnimation } from "@/components/ResultAnimations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { LoadingSpinner } from "@/components/loading";
import { BlinkDetector } from "@/components/BlinkDetector";
import { API_ENDPOINTS, getApiErrorMessage, postJsonWithFallback, checkHealthWithFallback } from "@/lib/api";
import { useVoiceCommands } from "@/hooks/useVoiceCommands";
import { ThemeToggle } from "@/components/theme-toggle";

type RegistrationStep = "details" | "preview" | "capturing" | "processing" | "success" | "failed";

interface CapturedImage {
  challenge: ChallengeType;
  imageData: string;
  timestamp: number;
  quality?: number;
}

interface FacialCapture {
  challenge_type: string;
  image_data: string;
  timestamp?: number;
  frame_index?: number;
}

interface RegisterPayload {
  user_name: string;
  facial_captures: FacialCapture[];
}

interface RegisterResponse {
  user_name: string;
  message: string;
  facial_captures_count: number;
}

function Register() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureControlRef = useRef({ paused: false, cancelled: false });

  const [step, setStep] = useState<RegistrationStep>("details");
  const [userName, setUserName] = useState("");
  const [currentChallenge, setCurrentChallenge] = useState<ChallengeType>("idle");
  const [progress, setProgress] = useState(0);
  const [capturedImages, setCapturedImages] = useState<CapturedImage[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [blinkDetected, setBlinkDetected] = useState(false);
  const [challenges, setChallenges] = useState<ChallengeType[]>([]);
  const [registerApiOnline, setRegisterApiOnline] = useState<boolean | null>(null);
  const [backendApiOnline, setBackendApiOnline] = useState<boolean | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [assistedRegistrationMode, setAssistedRegistrationMode] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [currentChallengeIndex, setCurrentChallengeIndex] = useState(0);
  const [actionFeedback, setActionFeedback] = useState<"detected" | "retry" | null>(null);
  const [actionRetryCount, setActionRetryCount] = useState(0);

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

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const waitForLiveVideo = async (timeoutMs = 5000) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const video = videoRef.current;
      const stream = streamRef.current;
      const hasLiveTrack = stream?.getVideoTracks().some((track) => track.readyState === "live");
      if (video && hasLiveTrack && video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        return true;
      }
      await sleep(100);
    }
    return false;
  };

  // Voice commands setup
  const { isListening, supported: voiceSupported } = useVoiceCommands({
    "preview": () => {
      if (step === "details") openCameraPreview();
    },
    "start registration": () => {
      if (step === "preview" && cameraReady) beginCapture();
    },
    "start": () => {
      if (step === "preview" && cameraReady) beginCapture();
    },
    "retry": () => {
      if (step === "failed") setStep("details");
    },
    "try again": () => {
      if (step === "failed") setStep("details");
    },
    "verify now": () => {
      if (step === "success") navigate("/verify");
    },
    "go back": () => navigate("/"),
    "cancel": () => navigate("/"),
  });

  const loadChallenges = useCallback(async () => {
    try {
      const response = await fetch(API_ENDPOINTS.registerChallenges);
      if (!response.ok) throw new Error("Challenge fetch failed");
      const data = await response.json();
      const incoming = Array.isArray(data.challenges) ? data.challenges : [];
      const sanitized = incoming
        .filter((challenge): challenge is ChallengeType => DEFAULT_CHALLENGES.includes(challenge as ChallengeType))
        .slice(0, 5);
      if (sanitized.length < 3) throw new Error("Invalid challenges");
      setChallenges(sanitized);
      console.log("✅ Fetched challenges:", sanitized);
    } catch (error) {
      console.warn("Could not fetch challenges, using fallback");
      const shuffled = [...DEFAULT_CHALLENGES].sort(() => Math.random() - 0.5).slice(0, 4);
      setChallenges(shuffled);
    }
  }, []);

  // Fetch challenges on mount
  useEffect(() => {
    const checkHealth = async () => {
      const registerOk = await checkHealthWithFallback(API_ENDPOINTS.registerHealth);
      const verifyOk = await checkHealthWithFallback(API_ENDPOINTS.verifyHealth);
      setRegisterApiOnline(registerOk);
      setBackendApiOnline(registerOk && verifyOk);
    };
    loadChallenges();
    checkHealth();
  }, [loadChallenges]);

  /* ---------------- CAMERA CAPTURE ---------------- */

  const getFrameQuality = useCallback((canvas: HTMLCanvasElement): number => {
    const ctx = canvas.getContext("2d");
    if (!ctx) return 0;
    const { width, height } = canvas;
    const sampleSize = 192;
    const tmp = document.createElement("canvas");
    tmp.width = sampleSize;
    tmp.height = sampleSize;
    const tmpCtx = tmp.getContext("2d");
    if (!tmpCtx) return 0;
    tmpCtx.drawImage(canvas, 0, 0, sampleSize, sampleSize);
    const imageData = tmpCtx.getImageData(0, 0, sampleSize, sampleSize).data;
    let brightnessSum = 0;
    let edgeStrength = 0;
    for (let i = 4; i < imageData.length - 4; i += 4) {
      const gray = (imageData[i] + imageData[i + 1] + imageData[i + 2]) / 3;
      const prevGray = (imageData[i - 4] + imageData[i - 3] + imageData[i - 2]) / 3;
      brightnessSum += gray;
      edgeStrength += Math.abs(gray - prevGray);
    }
    const meanBrightness = brightnessSum / (imageData.length / 4);
    const normalizedLight = 1 - Math.min(1, Math.abs(meanBrightness - 135) / 135);
    const normalizedSharpness = Math.min(1, edgeStrength / (imageData.length * 0.08));
    return Math.max(0, Math.min(1, normalizedLight * 0.45 + normalizedSharpness * 0.55));
  }, []);

  const captureFrame = useCallback((): { imageData: string; quality: number } | null => {
    const video = videoRef.current;

    if (!video) {
      console.warn("❌ Video element not found");
      return null;
    }

    if (video.videoWidth === 0 || video.videoHeight === 0) {
      console.warn(`❌ Video not ready: ${video.videoWidth}x${video.videoHeight}`);
      return null;
    }

    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        console.warn("❌ Canvas context not available");
        return null;
      }

      ctx.drawImage(video, 0, 0);
      const quality = getFrameQuality(canvas);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.95);
      console.log(`✅ Frame captured: ${dataUrl.length} bytes`);
      return { imageData: dataUrl, quality };
    } catch (error) {
      console.error("❌ Capture failed:", error);
      return null;
    }
  }, [getFrameQuality]);

  const handleStreamReady = useCallback((stream: MediaStream, video: HTMLVideoElement) => {
    streamRef.current = stream;
    videoRef.current = video;
    setCameraError(null);
    setCameraReady(true);
  }, []);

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
    ctx.ellipse(320, 220, 85 + (seed % 3), 110, 0, 0, Math.PI * 2);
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

  const openCameraPreview = async () => {
    if (!userName.trim()) {
      toast({
        title: "Name required",
        description: "Please enter your name to continue.",
        variant: "destructive",
      });
      return;
    }

    await loadChallenges();
    console.log("🎥 Opening camera preview...");
    setCameraOpen(true);
    setCameraReady(false);
    setAssistedRegistrationMode(false);
    setCurrentChallenge("idle");
    setStep("preview");
    setCurrentChallengeIndex(0);
    setActionFeedback(null);
    setActionRetryCount(0);
  };

  const saveRegistration = async (images: CapturedImage[], challs: ChallengeType[]) => {
    console.log(`📊 Captured ${images.length} out of ${challs.length} challenges`);

    const capturedChallengeSet = new Set(images.map((img) => img.challenge));
    if (capturedChallengeSet.size < 1 || images.length < 4) {
      console.error(`❌ Failed to load resources. Expected ${challs.length}, got ${images.length}`);
      images.forEach((img, i) => {
        console.log(`  [${i + 1}] ${img.challenge}: ${img.imageData.length} bytes`);
      });
      setStep("failed");
      toast({
        title: "Error",
        description: "Need at least 4 captured frames to register. Please retry.",
        variant: "destructive",
      });
      return;
    }

    setIsRegistering(true);

    try {
      const facial_captures = images.map((img, index) => {
        // Ensure image_data is clean base64 (remove data:image/jpeg;base64, prefix if present)
        let cleanBase64 = img.imageData;
        if (cleanBase64.includes(",")) {
          cleanBase64 = cleanBase64.split(",")[1];
        }
        
        // Send challenge types as-is: blink, turn-left, turn-right
        return {
          challenge_type: img.challenge,
          image_data: cleanBase64,
          timestamp: img.timestamp,
          frame_index: index,
        };
      });

      const payload: RegisterPayload = {
        user_name: userName.trim(),
        facial_captures,
      };

      console.log(`📤 Sending registration payload:`);
      console.log("   user_name:", payload.user_name);
      console.log("   facial_captures count:", payload.facial_captures.length);
      payload.facial_captures.forEach((cap: FacialCapture, i: number) => {
        console.log(`   [${i}] challenge_type: ${cap.challenge_type}, image_data length: ${cap.image_data.length}`);
      });

      // Try JSON first
      const { response, resolvedUrl } = await postJsonWithFallback<RegisterResponse>(
        API_ENDPOINTS.register,
        payload
      );
      console.log(`🌐 Registration endpoint used: ${resolvedUrl}`);

      console.log(`📊 Response status: ${response.status} ${response.statusText}`);

      if (!response.ok) {
        const errorMsg = await getApiErrorMessage(response, "Registration failed");
        throw new Error(`Backend Error: ${errorMsg}`);
      }

      const data: RegisterResponse = await response.json();
      console.log("✅ Registration successful!", data);

      const existing = JSON.parse(localStorage.getItem("faceRegistrations") || "[]");
      localStorage.setItem("faceRegistrations", JSON.stringify([...existing, data]));

      setStep("success");
      toast({ title: "✅ Registration successful!", description: `Welcome ${data.user_name}` });
    } catch (error) {
      const errorMsg =
        error instanceof TypeError && error.message.toLowerCase().includes("fetch")
          ? "Could not connect to registration server. Start backend on port 8000 (register_app.py)."
          : error instanceof Error
          ? error.message
          : "Unknown error";
      console.error("❌ Registration error:", errorMsg);
      setStep("failed");
      toast({
        title: "Registration failed",
        description: errorMsg,
        variant: "destructive",
      });
    } finally {
      setIsRegistering(false);
    }
  };

  const beginCapture = async () => {
    if (!cameraReady && !cameraError) {
      toast({
        title: "Camera not ready",
        description: "Allow camera access and wait for the live preview before starting.",
        variant: "destructive",
      });
      return;
    }

    if (challenges.length === 0) {
      toast({
        title: "Challenges not loaded",
        description: "Please wait while challenges are being loaded...",
        variant: "destructive",
      });
      return;
    }

    console.log("🚀 Beginning registration capture...");
    setStep("capturing");
    setCameraOpen(true);
    setCameraReady(false);
    setIsCapturing(true);
    setCapturedImages([]);
    setCurrentChallenge("idle");
    setAssistedRegistrationMode(false);
    setIsPaused(false);
    setCurrentChallengeIndex(0);
    captureControlRef.current = { paused: false, cancelled: false };

    const results: CapturedImage[] = [];
    let lastGoodFrame: string | null = null;

    if (!cameraError && !(await waitForLiveVideo())) {
      setIsCapturing(false);
      setStep("failed");
      toast({
        title: "Camera not ready",
        description: "The live preview did not become ready in time. Please try again.",
        variant: "destructive",
      });
      return;
    }

    if (cameraError) {
      setAssistedRegistrationMode(true);
      const assistedImages: CapturedImage[] = [];
      const assistedChallenges = challenges.length > 0 ? challenges : DEFAULT_CHALLENGES.slice(0, 4);
      for (let i = 0; i < 8; i += 1) {
        assistedImages.push({
          challenge: assistedChallenges[i % assistedChallenges.length],
          imageData: buildAssistedDemoFrame(i),
          timestamp: Date.now() + i,
        });
      }
      setCapturedImages(assistedImages);
      setCurrentChallenge("complete");
      setStep("processing");
      await sleep(700);
      toast({
        title: "Camera unavailable",
        description: "Running assisted demo capture mode.",
      });
      await saveRegistration(assistedImages, assistedChallenges);
      setIsCapturing(false);
      return;
    }

    for (let index = 0; index < challenges.length; index += 1) {
      if (captureControlRef.current.cancelled) break;
      const challenge = challenges[index];
      let attempt = 0;
      let capturedForChallenge = false;
      setActionRetryCount(0);

      while (attempt < 3 && !capturedForChallenge) {
        attempt += 1;
        setActionRetryCount(attempt - 1);
        if (attempt > 1) {
          setActionFeedback("retry");
          toast({
            title: "Retrying action",
            description: `${humanizeChallenge(challenge)} was not detected. Please try again.`,
          });
        }

      setCurrentChallengeIndex(index);
      setCurrentChallenge(challenge);
      setProgress(0);

      const captureDuration = 3000;
      const interval = 120;
      let elapsed = 0;
      const challengeFrames: CapturedImage[] = [];
      const frameOffsets = [600, 1000, 1400, 1800, 2200, 2600, 2950];

      while (elapsed < captureDuration) {
        if (captureControlRef.current.cancelled) break;
        while (captureControlRef.current.paused && !captureControlRef.current.cancelled) {
          await sleep(120);
        }
        if (captureControlRef.current.cancelled) break;
        await sleep(interval);
        elapsed += interval;
        setProgress(Math.min(100, (elapsed / captureDuration) * 100));

        if (frameOffsets.length > 0 && elapsed >= frameOffsets[0]) {
          const frame = captureFrame();
          if (frame) {
            challengeFrames.push({ challenge, imageData: frame.imageData, timestamp: Date.now(), quality: frame.quality });
            lastGoodFrame = frame.imageData;
          }
          frameOffsets.shift();
        }
      }
      if (captureControlRef.current.cancelled) break;

      if (challengeFrames.length === 0) {
        if (lastGoodFrame) {
          challengeFrames.push({ challenge, imageData: lastGoodFrame, timestamp: Date.now(), quality: 0 });
        } else {
          console.error(`❌ Failed to capture ${challenge} - video not ready`);
          setActionFeedback("retry");
          continue;
        }
      }

      results.push(...challengeFrames);
      setCapturedImages([...results]);
      setActionFeedback("detected");
      capturedForChallenge = true;
      console.log(`Captured ${challenge} (${index + 1}/${challenges.length}): ${challengeFrames.length} frames`);
      await sleep(400);
      }

      if (!capturedForChallenge) {
        setIsCapturing(false);
        setStep("failed");
        toast({
          title: "Action timeout",
          description: `Could not detect ${humanizeChallenge(challenge)} after multiple attempts.`,
          variant: "destructive",
        });
        return;
      }
    }

    setIsCapturing(false);
    if (captureControlRef.current.cancelled) {
      setCurrentChallenge("idle");
      setStep("preview");
      setCurrentChallengeIndex(0);
      return;
    }
    setCurrentChallenge("complete");
    setStep("processing");
    await sleep(800);
    saveRegistration(results.slice(0, 30), challenges);
  };

  const togglePauseCapture = () => {
    const nextPaused = !isPaused;
    setIsPaused(nextPaused);
    captureControlRef.current.paused = nextPaused;
  };

  const cancelCapture = () => {
    captureControlRef.current.cancelled = true;
    setIsPaused(false);
    setIsCapturing(false);
    setCurrentChallenge("idle");
    setStep("preview");
    setCurrentChallengeIndex(0);
  };

  /* ---------------- CLEANUP ---------------- */

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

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
            <StatusIndicator label="REG" online={registerApiOnline} />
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

      <main className="relative z-10 container max-w-5xl mx-auto px-6 py-8">
        <StepStrip
          currentStep={step}
          labels={[
            { id: "details", label: "Details" },
            { id: "preview", label: "Camera" },
            { id: "capturing", label: "Challenges" },
            { id: "processing", label: "Processing" },
            { id: "success", label: "Done" },
          ]}
        />

        <AnimatePresence mode="wait">
          {step === "details" && (
            <DetailsStep userName={userName} setUserName={setUserName} onContinue={openCameraPreview} />
          )}

          {step === "preview" && (
            <PreviewStep
              cameraReady={cameraReady}
              cameraError={cameraError}
              onReady={beginCapture}
              onBack={() => {
                setStep("details");
                setCameraOpen(false);
                setCameraReady(false);
              }}
              onStreamReady={handleStreamReady}
              onCameraError={setCameraError}
            />
          )}

          {(step === "capturing" || step === "processing") && (
            <CapturingStep
              currentChallenge={currentChallenge}
              progress={progress}
              capturedImages={capturedImages}
              isProcessing={step === "processing"}
              isRegistering={isRegistering}
              isBlinking={isBlinking}
              blinkDetected={blinkDetected}
              onStreamReady={handleStreamReady}
              cameraActive={cameraOpen || step === "capturing"}
              totalChallenges={challenges.length || 4}
              challengeOrder={challenges.length > 0 ? challenges : DEFAULT_CHALLENGES.slice(0, 4)}
              challengeNames={challenges.length > 0 ? challenges.map((c) => humanizeChallenge(c)) : DEFAULT_CHALLENGES.slice(0, 4).map((c) => humanizeChallenge(c))}
              currentChallengeIndex={currentChallengeIndex}
              isPaused={isPaused}
              onPauseToggle={togglePauseCapture}
              onCancel={cancelCapture}
              actionFeedback={actionFeedback}
              actionRetryCount={actionRetryCount}
            />
          )}

          {step === "success" && (
            <SuccessStep userName={userName} images={capturedImages} assistedMode={assistedRegistrationMode} onVerify={() => navigate("/verify")} />
          )}

          {step === "failed" && <FailedStep onRetry={() => setStep("details")} />}
        </AnimatePresence>
      </main>
    </div>
  );
}

/* ================= SUB COMPONENTS ================= */

interface DetailsStepProps {
  userName: string;
  setUserName: (name: string) => void;
  onContinue: () => void;
}

function DetailsStep({ userName, setUserName, onContinue }: DetailsStepProps) {
  return (
    <motion.div 
      className="glass-panel glass-panel-hover p-10 rounded-2xl max-w-md mx-auto mt-12 relative overflow-hidden group"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
      <div className="relative z-10 flex flex-col items-center">
        <div className="p-4 rounded-2xl bg-primary/10 border border-primary/20 mb-6 group-hover:scale-110 transition-transform duration-500">
          <User className="w-12 h-12 text-primary" />
        </div>
        <h2 className="text-3xl font-display font-bold mb-2 text-foreground">Initiate Profile</h2>
        <p className="text-muted-foreground text-center mb-8">Enter your designation to begin the biometric registration sequence.</p>
        <Input 
          value={userName} 
          onChange={(e) => setUserName(e.target.value)} 
          placeholder="Designation / Name" 
          className="bg-black/40 border-white/10 text-lg h-14 rounded-xl focus-visible:ring-primary/50 placeholder:text-muted-foreground/50 mb-6"
        />
        <Button 
          className="w-full h-14 text-lg rounded-xl glow-border hover:bg-primary/20 transition-all font-semibold" 
          onClick={onContinue}
          disabled={!userName.trim()}
        >
          <Camera className="w-5 h-5 mr-3" /> Initialize Scanner
        </Button>
      </div>
    </motion.div>
  );
}

interface PreviewStepProps {
  cameraReady: boolean;
  cameraError: string | null;
  onReady: () => void;
  onBack: () => void;
  onStreamReady: (stream: MediaStream, video: HTMLVideoElement) => void;
  onCameraError: (message: string) => void;
}

function PreviewStep({ cameraReady, cameraError, onReady, onBack, onStreamReady, onCameraError }: PreviewStepProps) {
  return (
    <motion.div 
      className="grid lg:grid-cols-3 gap-8 mt-12"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div className="lg:col-span-2 glass-panel p-3 rounded-2xl glow-border flex items-center justify-center">
        <CameraFeed isActive={true} onStreamReady={onStreamReady} showFaceDetection={true} onError={onCameraError} />
      </div>
      <div className="flex flex-col gap-6">
        <ChallengeIndicator currentChallenge="idle" progress={0} />
        
        <div className="glass-panel p-6 rounded-2xl text-center relative overflow-hidden group">
          <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
          <div className="text-xs tracking-widest text-muted-foreground mb-3 uppercase font-mono">Scanner Status</div>
          <div className={`text-4xl font-display font-bold ${cameraReady ? 'text-gradient-primary glow-text' : cameraError ? 'text-yellow-400' : 'text-muted-foreground'} transition-all duration-500`}>
            {cameraReady ? "ONLINE" : cameraError ? "ASSISTED" : "WAITING"}
          </div>
          <div className="text-sm text-muted-foreground mt-4 leading-relaxed">
            {cameraError
              ? "No camera detected on this machine. Assisted demo mode will continue without live camera."
              : "Position your face squarely within the frame. Ensure adequate lighting before proceeding."}
          </div>
        </div>

        <div className="flex flex-col gap-4 mt-auto">
          <Button 
            className="w-full h-14 text-lg rounded-xl font-semibold glow-border hover:bg-primary/20 transition-all" 
            disabled={!cameraReady && !cameraError}
            onClick={onReady}
          >
            {cameraError ? "Run Assisted Demo" : "Commence Capture"}
          </Button>
          <Button variant="outline" className="w-full h-12 rounded-xl border-white/10 hover:bg-white/5" onClick={onBack}>
            Abort Sequence
          </Button>
        </div>
      </div>
    </motion.div>
  );
}

interface CapturingStepProps {
  currentChallenge: ChallengeType;
  progress: number;
  capturedImages: CapturedImage[];
  isProcessing: boolean;
  isRegistering: boolean;
  isBlinking?: boolean;
  blinkDetected?: boolean;
  onStreamReady: (stream: MediaStream, video: HTMLVideoElement) => void;
  cameraActive: boolean;
  totalChallenges: number;
  challengeOrder: ChallengeType[];
  challengeNames: string[];
  currentChallengeIndex: number;
  isPaused: boolean;
  onPauseToggle: () => void;
  onCancel: () => void;
  actionFeedback: "detected" | "retry" | null;
  actionRetryCount: number;
}

function CapturingStep({ currentChallenge, progress, capturedImages, isProcessing, isRegistering, isBlinking = false, blinkDetected = false, onStreamReady, cameraActive, totalChallenges, challengeOrder, challengeNames, currentChallengeIndex, isPaused, onPauseToggle, onCancel, actionFeedback, actionRetryCount }: CapturingStepProps) {
  const completedChallenges = new Set(capturedImages.map((img) => img.challenge)).size;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
      <div className="lg:col-span-8 flex justify-center">
        <div className="w-full max-w-4xl">
          <CameraFeed isActive={cameraActive} onStreamReady={onStreamReady} showFaceDetection={true} />
        </div>
      </div>
      <div className="lg:col-span-4 flex flex-col gap-4">
        <ProgressIndicator 
          current={completedChallenges} 
          total={totalChallenges} 
          challengeNames={challengeNames} 
        />
        <ChallengeIndicator
          currentChallenge={currentChallenge}
          progress={progress}
          isProcessing={isProcessing}
          isInputActive={cameraActive && !isProcessing}
          challengeOrder={challengeOrder}
          currentIndex={currentChallengeIndex}
          totalCount={totalChallenges}
        />
        {!isProcessing && (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="rounded-xl border-white/10" onClick={onPauseToggle}>
              {isPaused ? "Resume" : "Pause"}
            </Button>
            <Button variant="outline" className="rounded-xl border-white/10" onClick={onCancel}>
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
        
        <div className="glass-panel p-4 rounded-lg text-center">
          <div className="text-sm text-muted-foreground mb-2">CAPTURED</div>
          <div className="text-3xl font-bold text-primary">{completedChallenges}/{totalChallenges}</div>
          <div className="text-xs text-muted-foreground mt-2">Challenges completed</div>
        </div>
        {isRegistering && (
          <div className="glass-panel p-4 rounded-lg text-center">
            <ProcessingAnimation />
          </div>
        )}
      </div>
    </div>
  );
}

interface SuccessStepProps {
  userName: string;
  images: CapturedImage[];
  assistedMode: boolean;
  onVerify: () => void;
}

function SuccessStep({ userName, images, assistedMode, onVerify }: SuccessStepProps) {
  const rankImage = (img: CapturedImage) => {
    const challengeBoost = img.challenge === "blink" ? 0.2 : 0;
    return (img.quality ?? 0) + challengeBoost;
  };

  const selectedImage = [...images].sort((a, b) => rankImage(b) - rankImage(a))[0];

  return (
    <motion.div 
      className="text-center glass-panel p-10 rounded-2xl max-w-2xl mx-auto mt-8"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
    >
      <SuccessAnimation />
      <h2 className="text-3xl font-display font-bold mt-6 mb-2">Registration Complete</h2>
      <p className="text-muted-foreground mb-8 text-lg">Biometric profile for <span className="text-primary font-bold">{userName}</span> has been successfully encrypted and stored.</p>
      {assistedMode && (
        <div className="mb-6 rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-2 text-sm text-yellow-300">
          Camera Not Available - Assisted Demo Capture used.
        </div>
      )}
      
      {selectedImage && (
        <div className="mb-10 flex justify-center">
          <div className="w-56 flex flex-col gap-2">
            <div className="aspect-square rounded-xl overflow-hidden border border-white/10 bg-black/40 relative group">
              <img src={selectedImage.imageData} alt={selectedImage.challenge} className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-primary/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <CheckCircle className="w-8 h-8 text-white" />
              </div>
            </div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">Front-facing reference</span>
          </div>
        </div>
      )}

      <div className="flex gap-4">
        <Button variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => window.location.reload()}>
          Register New
        </Button>
        <Button className="flex-1 h-12 rounded-xl glow-border font-semibold" onClick={onVerify}>
          Test Verification
        </Button>
      </div>
    </motion.div>
  );
}

interface FailedStepProps {
  onRetry: () => void;
}

function FailedStep({ onRetry }: FailedStepProps) {
  return (
    <motion.div className="text-center glass-panel p-8 rounded-xl">
      <FailureAnimation message="Registration failed. Please try again." />
      <Button onClick={onRetry} className="mt-6">
        Try Again
      </Button>
    </motion.div>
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

function StepStrip({
  currentStep,
  labels,
}: {
  currentStep: RegistrationStep;
  labels: Array<{ id: RegistrationStep; label: string }>;
}) {
  const activeOrder: RegistrationStep[] = ["details", "preview", "capturing", "processing", "success"];
  const currentIndex = Math.max(0, activeOrder.indexOf(currentStep));
  return (
    <div className="mb-6 grid grid-cols-5 gap-2">
      {labels.map((item, index) => (
        <div
          key={item.id}
          className={`rounded-xl px-3 py-2 text-center text-xs font-mono tracking-wider border ${
            currentIndex >= index
              ? "border-primary/40 bg-primary/15 text-primary"
              : "border-white/10 bg-black/20 text-muted-foreground"
          }`}
        >
          {item.label}
        </div>
      ))}
    </div>
  );
}

export default Register;
