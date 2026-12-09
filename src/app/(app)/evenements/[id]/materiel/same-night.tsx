"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { setSameNight } from "./actions";

/** Gros interrupteur : le matériel revient le soir même → libre pour le lendemain. */
export function SameNightToggle({ eventId, value, name }: { eventId: string; value: boolean; name?: string }) {
  const [on, setOn] = useState(value);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const flip = () => start(async () => {
    const next = !on;
    setOn(next); setErr(null);
    const r = await setSameNight(eventId, next);
    if (r?.error) { setOn(!next); setErr(r.error); return; }
    router.refresh();
  });
  return (
    <div className="my-3">
      <button type="button" disabled={pending} onClick={flip} aria-pressed={on}
        className={cn("flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 text-start text-[16px] font-bold ring-2 transition disabled:opacity-60",
          on ? "bg-plum-600 text-white ring-plum-700" : "bg-plum-50 text-plum-700 ring-plum-200")}>
        <span className="text-2xl">{on ? "✅" : "🌙"}</span>
        <span className="flex-1">{name ? `${name} : l` : "L"}{on ? "e matériel revient le soir même, il est libre pour le lendemain" : "e matériel revient le soir même ? Touchez ici"}</span>
      </button>
      {err && <p role="alert" className="mt-1 text-sm font-semibold text-clay-700">{err}</p>}
    </div>
  );
}
