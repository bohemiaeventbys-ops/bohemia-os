"use client";
import { Printer } from "lucide-react";

export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-paper px-4 font-semibold ring-1 ring-line print:hidden">
      <Printer className="h-5 w-5" /> {label}
    </button>
  );
}
