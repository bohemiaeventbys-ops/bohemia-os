"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { PRINT_NEXT, PRINT_STATUS, type PrintOrder } from "@/lib/print";
import { deletePrintOrder, setPrintStatus } from "./actions";

export function PrintStatusButton({ eventId, orderId, status }: { eventId: string; orderId: string; status: PrintOrder["status"] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const next = PRINT_NEXT[status];
  const go = async (fn: () => Promise<unknown>) => { setBusy(true); await fn(); setBusy(false); router.refresh(); };
  return (
    <>
      {next && (
        <button type="button" disabled={busy} onClick={() => go(() => setPrintStatus(eventId, orderId, next))} className={buttonClass("primary", "md")}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} {PRINT_STATUS[next].label}
        </button>
      )}
      <button type="button" disabled={busy} onClick={() => { if (window.confirm("Supprimer cette commande et ses fichiers ?")) go(() => deletePrintOrder(eventId, orderId)); }} className={buttonClass("ghost", "md", "text-clay-700")}>Supprimer</button>
    </>
  );
}
