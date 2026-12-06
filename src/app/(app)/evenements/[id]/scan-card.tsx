import Link from "next/link";
import { AlertTriangle, ScanLine } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import type { Session } from "@/lib/auth";
import { CloseReturnButton } from "./scan-close";

type Row = { line_id: string; name: string; ref_code: string; status: string; reserved: number; loaded: number; back_ok: number; back_damaged: number; missing: number; available: number };

/** Chargement / retour scannés : réservé, chargé, revenu, manquant, abîmé, conflits de réservation. */
export async function ScanCard({ eventId, s }: { eventId: string; s: Session }) {
  const supabase = await createClient();
  const { data } = await supabase.rpc("event_scan_summary", { p_event: eventId });
  const rows = (data ?? []) as Row[];
  if (!rows.length) return null;
  const loaded = rows.some((r) => r.loaded > 0);
  const open = rows.some((r) => r.status === "charge");
  const canClose = (s.can("stock.move") || s.can("stock.manage")) && open;
  const state = (r: Row) =>
    r.status === "retourne" ? (r.back_damaged ? "endommagé" : r.back_ok < r.reserved ? "manquant" : "revenu")
    : r.loaded === 0 ? "réservé" : r.back_ok + r.back_damaged === 0 ? "chargé" : r.missing > 0 ? "manquant" : r.back_damaged ? "endommagé" : "revenu";
  const tone: Record<string, string> = { "réservé": "bg-mist-100 text-mist-700", "chargé": "bg-ochre-100 text-ochre-700", revenu: "bg-sage-100 text-sage-800", manquant: "bg-clay-100 text-clay-700", endommagé: "bg-rose-100 text-rose-700" };
  return (
    <Card id="scan" className="scroll-mt-24">
      <CardHeader tone="mist" icon={<ScanLine />} title="Scan du matériel" subtitle="Chargement et retour, par étiquette"
        action={<Link href={`/hors-ligne?telecharger=1&e=${eventId}`} className="rounded-xl bg-olive-700 px-4 py-2 text-sm font-bold text-white">Scanner</Link>} />
      <CardBody className="space-y-2">
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.line_id} className="flex flex-wrap items-center gap-2 py-2 text-[15px]">
              <span className="flex-1 font-semibold">{r.name} <span className="text-xs text-ink-400">{r.ref_code}</span></span>
              <span className="text-[13px] text-ink-500">{r.loaded}/{r.reserved} chargé · {r.back_ok + r.back_damaged} revenu</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${tone[state(r)]}`}>{state(r)}</span>
              {r.available < r.reserved && r.status !== "retourne" && <span className="flex items-center gap-1 text-xs font-bold text-clay-700"><AlertTriangle className="h-3.5 w-3.5" /> conflit de réservation</span>}
            </li>
          ))}
        </ul>
        {canClose && loaded && <CloseReturnButton eventId={eventId} />}
      </CardBody>
    </Card>
  );
}
