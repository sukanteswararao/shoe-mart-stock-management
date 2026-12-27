"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  Flashlight,
  FlashlightOff,
  Loader2,
  ScanLine,
  SwitchCamera,
} from "lucide-react";
import { createNativeBarcodeDetector } from "@/lib/scanner";

type CameraScannerProps = {
  mode: "in" | "out";
  active: boolean;
  rearm?: number;
  busy?: boolean;
  statusText?: string;
  overlayPrimary?: string;
  overlaySecondary?: string;
  actionLabel: string;
  hintText: string;
  onBarcodeDetected: (code: string, video: HTMLVideoElement) => void;
  onCaptureFrame: (blob: Blob) => void;
  onError?: (msg: string) => void;
};

export function CameraScanner({
  mode,
  active,
  rearm,
  busy = false,
  statusText,
  overlayPrimary,
  overlaySecondary,
  actionLabel,
  hintText,
  onBarcodeDetected,
  onCaptureFrame,
  onError,
}: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const zxingControlsRef = useRef<{ stop: () => void } | null>(null);
  const nativeTimerRef = useRef<number | null>(null);
  const lastCodeRef = useRef("");
  const onBarcodeRef = useRef(onBarcodeDetected);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string>("");
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [engineLabel, setEngineLabel] = useState<string>("Barcode Ready");

  useEffect(() => {
    onBarcodeRef.current = onBarcodeDetected;
  }, [onBarcodeDetected]);

  const paused = useRef(false);
  useEffect(() => { paused.current = busy; }, [busy]);
  useEffect(() => { lastCodeRef.current = ""; }, [rearm]);

  // A stationary box must never count again just because time elapsed.
  const handleDecoded = useCallback((raw: string) => {
    const code = raw.trim();
    if (!code || paused.current || lastCodeRef.current === code) return;
    lastCodeRef.current = code;
    if (videoRef.current) onBarcodeRef.current(code, videoRef.current);
  }, []);

  const stopTracks = useCallback(() => {
    if (nativeTimerRef.current !== null) {
      window.clearInterval(nativeTimerRef.current);
      nativeTimerRef.current = null;
    }
    if (zxingControlsRef.current) {
      try {
        zxingControlsRef.current.stop();
      } catch {
        // ignore stop errors
      }
      zxingControlsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (!active) {
      stopTracks();
      return;
    }

    let cancelled = false;

    async function start() {
      setCameraError("");
      setCameraReady(false);

      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        const msg = "Camera requires HTTPS on mobile browsers. Use Upload sticker below instead.";
        setCameraError(msg);
        onError?.(msg);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        // Check torch capability (works on Vivo V29 Android Chrome)
        const videoTrack = stream.getVideoTracks()[0];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const caps = (videoTrack?.getCapabilities?.() || {}) as any;
        setTorchSupported(Boolean(caps?.torch));

        const videoEl = videoRef.current;
        if (!videoEl) return;

        videoEl.srcObject = stream;
        videoEl.setAttribute("playsinline", "true");
        videoEl.muted = true;
        await videoEl.play();

        if (cancelled) return;
        setCameraReady(true);

        // Engine 1: Native BarcodeDetector (super fast on Vivo V29 Chrome Android)
        const nativeDetector = createNativeBarcodeDetector();
        if (nativeDetector) {
          setEngineLabel("Fast Scan");
          let scanning = false;
          nativeTimerRef.current = window.setInterval(async () => {
            if (cancelled || scanning || !videoEl || videoEl.readyState < 2) return;
            scanning = true;
            try {
              const found = await nativeDetector.detect(videoEl);
              if (!cancelled && found.length > 0 && found[0].rawValue) {
                handleDecoded(found[0].rawValue);
              }
            } catch {
              // ignore single-frame errors
            } finally {
              scanning = false;
            }
          }, 260);
          return;
        }

        // Engine 2: @zxing/browser fallback (works smoothly on iPhone iOS Safari!)
        setEngineLabel("Barcode scan");
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (cancelled) return;
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromVideoElement(videoEl, (result) => {
          if (cancelled || !result) return;
          const text = result.getText();
          if (text) handleDecoded(text);
        });
        if (cancelled) {
          controls.stop();
        } else {
          zxingControlsRef.current = controls;
        }
      } catch (err) {
        if (cancelled) return;
        stopTracks();
        const msg =
          err instanceof Error && err.name === "NotAllowedError"
            ? "Camera permission denied. Allow camera access or tap Label photo."
            : "Unable to open camera on this device. You can still scan using Label photo.";
        setCameraError(msg);
        onError?.(msg);
      }
    }

    start();

    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [active, facingMode, handleDecoded, onError, stopTracks]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (track as any).applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      // ignore unsupported torch
    }
  }

  function captureSnapshot() {
    const videoEl = videoRef.current;
    if (!videoEl || videoEl.readyState < 2) return;

    const canvas = document.createElement("canvas");
    canvas.width = videoEl.videoWidth || 1280;
    canvas.height = videoEl.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (blob) onCaptureFrame(blob);
      },
      "image/jpeg",
      0.92
    );
  }

  const accentBorder = mode === "in" ? "border-[#2855e4]" : "border-[#242e49]";
  const accentBtn =
    mode === "in"
      ? "bg-[#2855e4] hover:bg-[#173bb3] text-white"
      : "bg-[#242e49] hover:bg-[#10162a] text-white";
  const accentPill =
    mode === "in"
      ? "bg-white/95 text-[#2855e4]"
      : "bg-[#242e49] text-white";

  return (
    <div className="ledger-card overflow-hidden rounded-xl">
      <div className="relative aspect-[4/3] w-full bg-[#1C1B19] sm:aspect-[16/9]">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`h-full w-full object-cover transition-opacity duration-200 ${
            active && cameraReady ? "opacity-100" : "opacity-0"
          }`}
        />

        {/* Loading or Error state */}
        {active && !cameraReady && !cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/80">
            <Loader2 className="h-6 w-6 animate-spin" />
            <p className="text-xs font-medium">Opening camera...</p>
          </div>
        )}

        {cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-white/90">
            <CameraOff className="h-8 w-8 text-white/60" />
            <p className="text-xs leading-relaxed text-white/80">{cameraError}</p>
          </div>
        )}

        {!active && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-white/75">
            <Camera className="h-8 w-8 text-white/50" />
            <p className="text-xs font-medium">Camera paused. Tap Live Camera to scan.</p>
          </div>
        )}

        {/* Corner bracket overlay */}
        {active && cameraReady && (
          <div className="beam pointer-events-none absolute inset-4 sm:inset-6">
            <div className={`absolute top-0 left-0 h-7 w-7 border-t-[3px] border-l-[3px] rounded-tl-md ${accentBorder}`} />
            <div className={`absolute top-0 right-0 h-7 w-7 border-t-[3px] border-r-[3px] rounded-tr-md ${accentBorder}`} />
            <div className={`absolute bottom-0 left-0 h-7 w-7 border-b-[3px] border-l-[3px] rounded-bl-md ${accentBorder}`} />
            <div className={`absolute bottom-0 right-0 h-7 w-7 border-b-[3px] border-r-[3px] rounded-br-md ${accentBorder}`} />
          </div>
        )}

        {/* Top-right compact camera controls */}
        {active && cameraReady && (
          <div className="absolute top-3 right-3 flex items-center gap-1.5">
            <span className="rounded-md bg-black/55 px-2 py-1 text-[10px] font-semibold tracking-wide text-white/90 backdrop-blur-[2px]">
              {engineLabel}
            </span>
            {torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                aria-label="Toggle flash"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/55 text-white hover:bg-black/75"
              >
                {torchOn ? <FlashlightOff className="h-4 w-4" /> : <Flashlight className="h-4 w-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === "environment" ? "user" : "environment"))}
              aria-label="Switch camera"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/55 text-white hover:bg-black/75"
            >
              <SwitchCamera className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Bottom viewfinder detection pills */}
        {(overlayPrimary || overlaySecondary || busy || statusText) && (
          <div className="pointer-events-none absolute right-6 bottom-6 left-6 flex items-end justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {busy ? (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-white">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {statusText || "Reading label..."}
                </span>
              ) : overlayPrimary ? (
                <span
                  className={`inline-flex items-center rounded-md px-2.5 py-1 text-[11px] font-bold tracking-wide uppercase shadow-sm ${accentPill}`}
                >
                  {overlayPrimary}
                </span>
              ) : statusText ? (
                <span className="inline-flex items-center rounded-md bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white">
                  {statusText}
                </span>
              ) : null}
            </div>

            {overlaySecondary && (
              <span className="font-mono-code rounded-md bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#1C1B19] shadow-sm">
                {overlaySecondary}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Scanner Footer Bar */}
      <div className="flex items-center justify-between gap-3 border-t border-[#E5E2DC] bg-white px-3.5 py-2.5">
        <p className="truncate text-xs font-medium text-[#6B6860]">{hintText}</p>
        <button
          type="button"
          onClick={captureSnapshot}
          disabled={!active || !cameraReady || busy}
          className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition-colors disabled:opacity-50 ${accentBtn}`}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanLine className="h-3.5 w-3.5" />}
          {actionLabel}
        </button>
      </div>
    </div>
  );
}
