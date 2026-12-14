"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

export function CameraBarcodeModal({
  open,
  onClose,
  onDetected,
}: {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [statusMsg, setStatusMsg] = useState<string>("Starting camera...");
  const [manualCode, setManualCode] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;

    const startCamera = async () => {
      try {
        if (
          typeof navigator === "undefined" ||
          !navigator.mediaDevices?.getUserMedia
        ) {
          setStatusMsg(
            "Camera unavailable in this browser. Type or paste barcode below."
          );
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const win = window as unknown as {
          BarcodeDetector?: BarcodeDetectorCtor;
        };
        if (!win.BarcodeDetector) {
          setStatusMsg(
            "Live camera preview active. Browser lacks BarcodeDetector API; type code below."
          );
          return;
        }

        const detector = new win.BarcodeDetector({
          formats: [
            "ean_13",
            "ean_8",
            "code_128",
            "code_39",
            "qr_code",
            "upc_a",
          ],
        });
        setStatusMsg("Point camera at product barcode or QR code...");

        const tick = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            if (videoRef.current.readyState >= 2) {
              const codes = await detector.detect(videoRef.current);
              const val = codes.find((c) => c.rawValue)?.rawValue?.trim();
              if (val) {
                onDetected(val);
                onClose();
                return;
              }
            }
          } catch {
            // Continue scanning on transient frame errors
          }
          timerId = window.setTimeout(tick, 300);
        };
        timerId = window.setTimeout(tick, 300);
      } catch {
        if (!cancelled) {
          setStatusMsg(
            "Camera permission denied or no camera found. Type barcode below."
          );
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [open, onClose, onDetected]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
      <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Camera className="h-4 w-4 text-blue-700" /> Camera Barcode Scanner
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-hidden rounded-xl bg-slate-950">
          <video
            ref={videoRef}
            playsInline
            muted
            className="h-52 w-full object-cover"
          />
        </div>
        <p className="text-xs text-slate-500">{statusMsg}</p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manualCode.trim()) {
              onDetected(manualCode.trim());
              setManualCode("");
              onClose();
            }
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="Manual barcode / SKU fallback..."
            aria-label="Manual barcode fallback"
            className="min-h-[40px] flex-1 rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
          <button
            type="submit"
            className="min-h-[40px] rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Lookup
          </button>
        </form>
      </div>
    </div>
  );
}
