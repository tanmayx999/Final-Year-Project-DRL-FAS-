import { useRef, useEffect, useState } from "react";
import { FaceDetectionBox } from "./FaceDetectionBox";
import { motion, AnimatePresence } from "framer-motion";
import { Camera, AlertCircle } from "lucide-react";

interface CameraFeedProps {
  isActive: boolean;
  onStreamReady: (stream: MediaStream, video: HTMLVideoElement) => void;
  showFaceDetection?: boolean;
  onError?: (message: string) => void;
}

const CameraFeed = ({
  isActive,
  onStreamReady,
  showFaceDetection = true,
  onError,
}: CameraFeedProps) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const readyNotifiedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  const [streamResolution, setStreamResolution] = useState("0x0");
  const shouldUnmirrorPreview = true;

  useEffect(() => {
    let active = true;

    const startCamera = async () => {
      if (!isActive) {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
        readyNotifiedRef.current = false;
        setIsCameraActive(false);
        return;
      }

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera API is unavailable. Use HTTPS or localhost in a supported browser.");
        }

        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }
        readyNotifiedRef.current = false;

        const constraintProfiles: MediaTrackConstraints[] = [
          {
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 30 },
            facingMode: "user",
          },
          {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 24 },
            facingMode: "user",
          },
          {
            facingMode: "user",
          },
        ];

        let stream: MediaStream | null = null;
        let lastError: unknown = null;
        for (const profile of constraintProfiles) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: profile });
            break;
          } catch (err) {
            lastError = err;
          }
        }
        if (!stream) {
          throw lastError instanceof Error ? lastError : new Error("Unable to start camera stream");
        }

        if (active && videoRef.current) {
          const video = videoRef.current;
          video.srcObject = stream;
          streamRef.current = stream;
          setVideoElement(video);
          setError(null);

          const track = stream.getVideoTracks()[0];
          if (track) {
            // Best-effort quality tuning without hard-failing unsupported devices.
            try {
              await track.applyConstraints({
                advanced: [
                  { focusMode: "continuous" } as MediaTrackConstraints,
                  { exposureMode: "continuous" } as MediaTrackConstraints,
                  { whiteBalanceMode: "continuous" } as MediaTrackConstraints,
                ],
              });
            } catch {
              // Ignore unsupported camera controls.
            }
          }

          const markReady = async () => {
            if (!active || !videoRef.current || readyNotifiedRef.current) return;
            try {
              await videoRef.current.play();
            } catch (playError) {
              console.warn("Video play() was interrupted or blocked:", playError);
            }

            const readyDeadline = Date.now() + 4000;
            const waitForFrames = async (): Promise<boolean> => {
              while (Date.now() < readyDeadline) {
                if (
                  videoRef.current &&
                  videoRef.current.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
                  videoRef.current.videoWidth > 0 &&
                  videoRef.current.videoHeight > 0 &&
                  videoRef.current.currentTime > 0
                ) {
                  return true;
                }
                await new Promise((resolve) => setTimeout(resolve, 80));
              }
              return false;
            };

            const hasFrames = await waitForFrames();
            if (!active || !videoRef.current) return;
            if (!hasFrames) {
              setError("Camera stream started, but no video frames received. Please check camera privacy settings and retry.");
              setIsCameraActive(false);
              return;
            }

            readyNotifiedRef.current = true;
            setIsCameraActive(true);
            const settings = track?.getSettings();
            const width = settings?.width ?? videoRef.current.videoWidth;
            const height = settings?.height ?? videoRef.current.videoHeight;
            setStreamResolution(`${width ?? 0}x${height ?? 0}`);
            onStreamReady(stream, videoRef.current);
          };

          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
            await markReady();
          } else {
            video.onloadedmetadata = markReady;
            video.onloadeddata = markReady;
            video.oncanplay = markReady;
          }
        }
      } catch (err) {
        console.error("Error accessing camera:", err);
        if (active) {
          const message = err instanceof Error
            ? err.message
            : "Camera access denied or unavailable. Please check permissions.";
          setError(message);
          onError?.(message);
          setIsCameraActive(false);
        }
      }
    };

    startCamera();

    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      readyNotifiedRef.current = false;
    };
  }, [isActive, onStreamReady, onError]);

  return (
    <div className="relative w-full aspect-video min-h-[260px] sm:min-h-[320px] md:min-h-[360px] lg:min-h-[420px] bg-black/40 rounded-2xl overflow-hidden border border-white/5 shadow-2xl backdrop-blur-sm group mx-auto">
      <AnimatePresence>
        {!isCameraActive && !error && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex flex-col items-center justify-center z-20 bg-background/80 backdrop-blur-md"
          >
            <div className="p-4 rounded-full bg-primary/10 mb-4">
              <Camera className="w-8 h-8 text-primary animate-pulse" />
            </div>
            <p className="text-sm font-medium text-muted-foreground">
              Initializing Optical Sensors...
            </p>
          </motion.div>
        )}

        {error && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="absolute inset-0 flex flex-col items-center justify-center z-30 bg-destructive/10 backdrop-blur-xl p-6 text-center"
          >
            <AlertCircle className="w-12 h-12 text-destructive mb-4" />
            <h3 className="text-lg font-bold text-destructive mb-2">
              Sensor Error
            </h3>
            <p className="text-sm text-muted-foreground max-w-xs">{error}</p>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className="absolute inset-0"
        style={shouldUnmirrorPreview ? { transform: "scaleX(-1)" } : undefined}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover transition-opacity duration-700 ${
            isCameraActive ? "opacity-100" : "opacity-0"
          }`}
        />

        {isCameraActive && showFaceDetection && (
          <FaceDetectionBox videoElement={videoElement} isActive={isActive} />
        )}
      </div>

      {/* Decorative Overlays */}
      <div className="absolute inset-0 pointer-events-none border-[20px] border-black/20 mix-blend-overlay" />
      <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-b from-black/20 via-transparent to-black/40 pointer-events-none" />

      {/* Scanline Effect */}
      <div className="absolute inset-0 scanline opacity-[0.03] pointer-events-none" />

      {/* Corner Brackets */}
      <div className="absolute top-6 left-6 w-12 h-12 border-t-2 border-l-2 border-primary/40 rounded-tl-lg" />
      <div className="absolute top-6 right-6 w-12 h-12 border-t-2 border-r-2 border-primary/40 rounded-tr-lg" />
      <div className="absolute bottom-6 left-6 w-12 h-12 border-b-2 border-l-2 border-primary/40 rounded-bl-lg" />
      <div className="absolute bottom-6 right-6 w-12 h-12 border-b-2 border-r-2 border-primary/40 rounded-br-lg" />

      {/* Camera Status Badge */}
      {isCameraActive && (
        <div className="absolute top-6 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-black/40 backdrop-blur-md border border-white/10 flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          <span className="text-[10px] font-mono font-bold tracking-[0.2em] text-white/80">
            LIVE FEED :: {streamResolution}
          </span>
        </div>
      )}

      {isCameraActive && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg bg-black/45 border border-white/10 text-[11px] text-white/80 text-center">
          Keep face centered, avoid sudden motion, and follow prompt direction.
        </div>
      )}
    </div>
  );
};

export default CameraFeed;
