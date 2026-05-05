import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";

interface FaceDetectionBoxProps {
  videoElement: HTMLVideoElement | null;
  isActive: boolean;
}

export function FaceDetectionBox({ videoElement, isActive }: FaceDetectionBoxProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [faceDetected, setFaceDetected] = useState(false);
  const [faceQuality, setFaceQuality] = useState(0);

  useEffect(() => {
    if (!canvasRef.current || !videoElement || !isActive) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId: number;
    let active = true;
    
    // Create an offscreen canvas for analysis to avoid clearing the main overlay
    const offscreenCanvas = document.createElement("canvas");
    const offscreenCtx = offscreenCanvas.getContext("2d", { willReadFrequently: true });

    const resizeCanvas = () => {
      canvas.width = videoElement.videoWidth;
      canvas.height = videoElement.videoHeight;
    };

    resizeCanvas();

    const detectFace = () => {
      if (!active) return;
      
      if (videoElement.videoWidth === 0 || videoElement.videoHeight === 0) {
        rafId = requestAnimationFrame(detectFace);
        return;
      }
      if (canvas.width !== videoElement.videoWidth || canvas.height !== videoElement.videoHeight) {
        resizeCanvas();
      }

      // Draw to offscreen canvas for analysis
      if (offscreenCanvas.width !== canvas.width || offscreenCanvas.height !== canvas.height) {
        offscreenCanvas.width = canvas.width;
        offscreenCanvas.height = canvas.height;
      }
      
      if (!offscreenCtx) return;
      offscreenCtx.drawImage(videoElement, 0, 0, offscreenCanvas.width, offscreenCanvas.height);
      const imageData = offscreenCtx.getImageData(0, 0, offscreenCanvas.width, offscreenCanvas.height);
      const data = imageData.data;

      // Simple face detection using brightness/contrast analysis
      let brightness = 0;
      let edgeCount = 0;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        // Calculate brightness
        brightness += (r + g + b) / 3;

        // Simple edge detection
        if (i % 4 === 0) {
          const edgeValue = Math.abs(r - g) + Math.abs(g - b) + Math.abs(b - r);
          if (edgeValue > 50) edgeCount++;
        }
      }

      brightness = brightness / (data.length / 4);
      const edgeRatio = edgeCount / (canvas.width * canvas.height);

      // Face detection heuristic: good lighting + enough edges = face likely present
      const quality = Math.min(
        100,
        ((brightness > 80 && brightness < 180 ? 40 : 0) +
          (edgeRatio > 0.15 && edgeRatio < 0.4 ? 60 : 0)) *
          1.2
      );

      const detected = quality > 60;
      setFaceQuality(Math.round(quality));
      setFaceDetected(detected);

      // Clear ONLY the overlay canvas (the video is visible behind it)
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const centerX = canvas.width / 2;
      const centerY = canvas.height / 2;
      const faceWidth = 200;
      const faceHeight = 240;

      // Draw face box
      ctx.strokeStyle = detected
        ? "rgba(34, 197, 94, 0.6)"
        : "rgba(239, 68, 68, 0.6)";
      ctx.lineWidth = 3;
      ctx.shadowColor = detected
        ? "rgba(34, 197, 94, 0.8)"
        : "rgba(239, 68, 68, 0.8)";
      ctx.shadowBlur = 15;

      ctx.strokeRect(
        centerX - faceWidth / 2,
        centerY - faceHeight / 2,
        faceWidth,
        faceHeight
      );

      // Draw corners
      const cornerSize = 30;
      const corners = [
        [centerX - faceWidth / 2, centerY - faceHeight / 2], // top-left
        [centerX + faceWidth / 2, centerY - faceHeight / 2], // top-right
        [centerX - faceWidth / 2, centerY + faceHeight / 2], // bottom-left
        [centerX + faceWidth / 2, centerY + faceHeight / 2], // bottom-right
      ];

      corners.forEach(([x, y]) => {
        ctx.fillStyle = detected
          ? "rgba(34, 197, 94, 0.8)"
          : "rgba(239, 68, 68, 0.8)";
        ctx.fillRect(x - 6, y - 6, 12, 12);
      });

      // Draw quality bar
      ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
      ctx.fillRect(centerX - 60, centerY + faceHeight / 2 + 20, 120, 8);

      ctx.fillStyle = detected
        ? "rgba(34, 197, 94, 0.8)"
        : "rgba(239, 68, 68, 0.8)";
      ctx.fillRect(
        centerX - 60,
        centerY + faceHeight / 2 + 20,
        (quality / 100) * 120,
        8
      );

      ctx.shadowBlur = 0;
      ctx.font = "12px Arial";
      ctx.fillStyle = "white";
      ctx.textAlign = "center";
      ctx.fillText(
        `Quality: ${Math.round(quality)}%`,
        centerX,
        centerY + faceHeight / 2 + 40
      );

      rafId = requestAnimationFrame(detectFace);
    };

    window.addEventListener("load", resizeCanvas);
    detectFace();

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      window.removeEventListener("load", resizeCanvas);
    };
  }, [videoElement, isActive]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
      />
      {/* Status indicator */}
      <motion.div
        className="absolute top-4 right-4 flex items-center gap-2 px-3 py-2 rounded-full backdrop-blur-sm"
        animate={{
          backgroundColor: faceDetected
            ? "rgba(34, 197, 94, 0.2)"
            : "rgba(239, 68, 68, 0.2)",
        }}
        transition={{ duration: 0.3 }}
      >
        <motion.div
          className={`w-2 h-2 rounded-full ${
            faceDetected ? "bg-green-500" : "bg-red-500"
          }`}
          animate={{ scale: [1, 1.2, 1] }}
          transition={{ duration: 1, repeat: Infinity }}
        />
        <span className="text-xs font-medium">
          {faceDetected ? "Face detected" : "No face"}
        </span>
      </motion.div>
    </>
  );
}
