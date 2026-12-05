"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";

const OPTIONS = [
  { k: "journee", label: "Toute la journée", hint: "" },
  { k: "matin", label: "Demi-journée matin", hint: "9h → 13h" },
  { k: "apres_midi", label: "Demi-journée après-midi", hint: "14h → 18h" },
  { k: "heures", label: "De … à …", hint: "Je choisis les heures" },
];

export function DurationPicker() {
  const [v, setV] = useState("journee");
  return (
    <fieldset className="space-y-3">
      <legend className="label">Combien de temps ?</legend>
      <div className="grid grid-cols-2 gap-2.5">
        {OPTIONS.map((o) => (
          <label key={o.k} className={cn("flex min-h-14 cursor-pointer flex-col justify-center rounded-xl border-2 px-3 py-2 transition",
            v === o.k ? "border-teal-600 bg-teal-50 text-teal-800" : "border-line bg-paper")}>
            <input type="radio" name="duree" value={o.k} checked={v === o.k} onChange={() => setV(o.k)} className="sr-only" />
            <span className="text-[15px] font-bold leading-tight">{o.label}</span>
            {o.hint && <span className="text-xs text-ink-400">{o.hint}</span>}
          </label>
        ))}
      </div>
      {v === "heures" && (
        <div className="grid grid-cols-2 gap-3 rounded-xl bg-teal-50 p-3">
          <label className="text-sm font-bold">De<input type="time" name="start_time" required className="field mt-1 h-12 w-full text-lg" /></label>
          <label className="text-sm font-bold">À<input type="time" name="end_time" required className="field mt-1 h-12 w-full text-lg" /></label>
        </div>
      )}
    </fieldset>
  );
}
