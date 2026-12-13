"use client";

import * as React from "react";
import { useTranslations } from "next-intl";

type Controls = { stop: () => void };

/** The same code is ignored for this long, so one label is read once. */
const REPEAT_MS = 1500;

/**
 * Reads Code 128 barcodes with the device camera (prefers the back camera).
 * The camera needs HTTPS (or localhost); the decoder is loaded on demand.
 */
export function CameraScanner({ onCode }: { onCode: (code: string) => void }) {
  const t = useTranslations("inventory.scan");
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const onCodeRef = React.useRef(onCode);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  React.useEffect(() => {
    let controls: Controls | null = null;
    let cancelled = false;
    let last = { code: "", at: 0 };

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(t("cameraUnavailable"));
        return;
      }
      const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
        await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
      if (cancelled || !videoRef.current) return;
      const hints = new Map<number, unknown>([
        [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128]],
      ]);
      const reader = new BrowserMultiFormatReader(hints, {
        delayBetweenScanAttempts: 150,
      });
      try {
        controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } }, audio: false },
          videoRef.current,
          (result) => {
            if (!result) return;
            const code = result.getText();
            const now = Date.now();
            if (code === last.code && now - last.at < REPEAT_MS) return;
            last = { code, at: now };
            navigator.vibrate?.(60);
            onCodeRef.current(code);
          },
        );
        if (cancelled) controls.stop();
      } catch {
        if (!cancelled) setError(t("cameraDenied"));
      }
    }

    void start();
    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [t]);

  return (
    <div className="relative overflow-hidden rounded-lg border bg-black">
      <video
        ref={videoRef}
        className="aspect-[4/3] w-full object-cover"
        muted
        playsInline
      />
      {/* aiming guide */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-8 top-1/2 h-20 -translate-y-1/2 rounded-md border-2 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]"
      />
      {error && (
        <p
          role="alert"
          className="absolute inset-x-0 bottom-0 bg-black/70 px-3 py-2 text-center text-sm text-white"
        >
          {error}
        </p>
      )}
    </div>
  );
}
