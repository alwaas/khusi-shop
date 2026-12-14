"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function UpiQrCode({
  uri,
  size = 180,
  label,
}: {
  uri: string;
  size?: number;
  label?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    if (!uri) return;
    QRCode.toDataURL(uri, { width: size, margin: 1 })
      .then(setDataUrl)
      .catch(() => setDataUrl(""));
  }, [uri, size]);

  if (!uri) return null;

  return (
    <div className="inline-flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      {dataUrl ? (
        <Image
          src={dataUrl}
          alt={label || "UPI Payment QR Code"}
          width={size}
          height={size}
          unoptimized
          className="rounded-md"
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="flex items-center justify-center rounded-md bg-slate-100 text-xs text-slate-500"
        >
          Generating QR...
        </div>
      )}
      {label && (
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          {label}
        </span>
      )}
    </div>
  );
}
