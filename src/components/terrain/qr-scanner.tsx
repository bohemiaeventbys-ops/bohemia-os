"use client";

import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, CameraOff, Keyboard } from "lucide-react";

/**
 * Lecteur d'étiquettes : caméra arrière (code QR) ou saisie à la main de la référence.
 * Fonctionne sans réseau : tout se passe sur le téléphone.
 */
export function QrScanner({ onCode, labels }: { onCode: (code: string) => void; labels: { camera: string; stop: string; manual: string; ok: string; noCam: string } }) {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const cb = useRef(onCode);
  cb.current = onCode;

  useEffect(() => {
    if (!on) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const tick = () => {
          if (stopped) return;
          if (v.readyState >= 2 && v.videoWidth) {
            const w = Math.min(640, v.videoWidth);
            const h = Math.round((v.videoHeight * w) / v.videoWidth);
            canvas.width = w; canvas.height = h;
            ctx.drawImage(v, 0, 0, w, h);
            const res = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
            const code = res?.data?.trim().toUpperCase();
            // même étiquette devant la caméra : une seule lecture toutes les 3 s
            if (code && (code !== last.current.code || Date.now() - last.current.at > 3000)) {
              last.current = { code, at: Date.now() };
              navigator.vibrate?.(80);
              cb.current(code);
            }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        setErr(labels.noCam);
        setOn(false);
      }
    })();
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [on, labels.noCam]);

  return (
    <div className="space-y-3">
      {on ? (
        <div className="relative overflow-hidden rounded-2xl bg-ink">
          <video ref={video} playsInline muted className="aspect-[4/3] w-full object-cover" />
          <div className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/80" />
          <button type="button" onClick={() => setOn(false)} className="absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-white px-4 py-2 text-[15px] font-bold text-ink">
            <CameraOff className="h-5 w-5" /> {labels.stop}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => { setErr(null); setOn(true); }} className="flex h-16 w-full items-center justify-center gap-3 rounded-2xl bg-olive-700 text-lg font-bold text-white shadow-card">
          <Camera className="h-7 w-7" /> {labels.camera}
        </button>
      )}
      {err && <p className="rounded-xl bg-clay-50 px-3 py-2 text-[15px] font-semibold text-clay-700">{err}</p>}
      <form onSubmit={(e) => { e.preventDefault(); const c = manual.trim().toUpperCase(); if (c) { onCode(c); setManual(""); } }} className="flex gap-2">
        <label className="flex flex-1 items-center gap-2 rounded-xl bg-paper px-3 ring-1 ring-line">
          <Keyboard className="h-5 w-5 text-ink-400" />
          <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder={labels.manual} autoCapitalize="characters" dir="ltr"
            className="h-12 w-full bg-transparent text-[16px] font-semibold uppercase outline-none" name="ref" />
        </label>
        <button className="h-12 rounded-xl bg-ink px-5 text-[16px] font-bold text-white">{labels.ok}</button>
      </form>
    </div>
  );
}
