"use client";

import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { saveMeasures } from "./actions";

const box = "field h-14 w-full text-center text-lg font-semibold tabular-nums";

export function MeasureForm({ id }: { id: string }) {
  return (
    <ActionForm action={saveMeasures}>
      <input type="hidden" name="id" value={id} />
      <div className="grid grid-cols-3 gap-2">
        <label className="block text-center">
          <span className="mb-1 block text-xs font-semibold text-ink-500">Largeur (cm)</span>
          <input name="w" inputMode="decimal" autoComplete="off" className={box} />
        </label>
        <label className="block text-center">
          <span className="mb-1 block text-xs font-semibold text-ink-500">Hauteur (cm)</span>
          <input name="h" inputMode="decimal" autoComplete="off" className={box} />
        </label>
        <label className="block text-center">
          <span className="mb-1 block text-xs font-semibold text-ink-500">Profondeur (cm)</span>
          <input name="d" inputMode="decimal" autoComplete="off" className={box} />
        </label>
      </div>
      <SubmitButton variant="success" size="lg" className="mt-3 w-full">Enregistrer</SubmitButton>
    </ActionForm>
  );
}
