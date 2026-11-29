"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, FileText, Loader2, Paperclip, Plus, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { pdfFirstPage, rid, shrinkImage } from "@/lib/client/files";
import { cn } from "@/lib/cn";
import { PRINT_BUCKET, PRINT_FINISHES, PRINT_SUPPORTS, areaM2, fmtNum, type PrintLine } from "@/lib/print";
import { registerPrintFiles, savePrintOrder, type PrintDraft } from "./actions";

export type PrintSupplier = { id: string; name: string; categories: string[] };
type DraftLine = { support: string; finish: string; width: string; height: string; qty: string; meters: string; note: string };
const emptyLine = (): DraftLine => ({ support: "Vinyle imprimé", finish: "", width: "", height: "", qty: "1", meters: "", note: "" });
const num = (v: string) => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) && v.trim() !== "" ? n : null; };

/** Envoie les fichiers à imprimer (qualité d'origine) et leur aperçu, puis les rattache à la commande. */
export async function uploadPrintFiles(eventId: string, orderId: string, files: File[], setBusy: (s: string | null) => void = () => {}) {
  const supabase = createClient();
  const done: { path: string; preview_path: string | null; name: string }[] = [];
  for (const [i, f] of files.entries()) {
    if (f.size > 30 * 1024 * 1024) throw new Error(`« ${f.name} » est trop lourd (30 Mo max). Envoyez-le à l'imprimerie par WeTransfer et joignez ici un aperçu.`);
    setBusy(`Fichier ${i + 1} sur ${files.length}…`);
    const ext = (f.name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
    const base = `${eventId}/${orderId}/${rid()}`;
    const { error } = await supabase.storage.from(PRINT_BUCKET).upload(`${base}.${ext}`, f, { contentType: f.type || "application/octet-stream" });
    if (error) throw new Error(`Envoi de « ${f.name} » impossible : vérifiez le réseau et réessayez.`);
    let preview: Blob | null = null;
    try {
      if (f.type === "application/pdf" || ext === "pdf") preview = await pdfFirstPage(f, 1200);
      else if (f.type.startsWith("image/")) preview = await shrinkImage(f, 1200, 0.8);
    } catch { preview = null; }
    let previewPath: string | null = null;
    if (preview) {
      const p = `${base}-apercu.jpg`;
      const { error: e2 } = await supabase.storage.from(PRINT_BUCKET).upload(p, preview, { contentType: "image/jpeg" });
      if (!e2) previewPath = p;
    }
    done.push({ path: `${base}.${ext}`, preview_path: previewPath, name: f.name });
  }
  const r = await registerPrintFiles(eventId, orderId, done);
  if (!r.ok) throw new Error(r.error);
}

export type PrintDraftWithFiles = { draft: PrintDraft; files: File[] };

/**
 * Commande d'impression : l'imprimerie, les supports (vinyle, bâche, forex…) avec dimensions, quantités et mètres de vinyle,
 * et les fichiers à imprimer. Sans eventId (Nouvel événement), la commande remonte par onDraft et s'enregistre avec l'événement.
 */
export function PrintEditor({ eventId, orderId, suppliers, initial, fin, onDraft }: {
  eventId: string | null; orderId?: string; suppliers: PrintSupplier[]; fin: boolean;
  initial?: { supplier_id: string | null; title: string | null; needed_by: string | null; notes: string | null; lines: PrintLine[]; amount?: number | null };
  onDraft?: (d: PrintDraftWithFiles | null) => void;
}) {
  const router = useRouter();
  const printers = useMemo(() => {
    const isPrinter = (x: PrintSupplier) => x.categories.some((c) => /imprim|vinyle|print/i.test(c)) || /print|imprim/i.test(x.name);
    return [...suppliers].sort((a, b) => Number(isPrinter(b)) - Number(isPrinter(a)) || a.name.localeCompare(b.name, "fr"));
  }, [suppliers]);
  const [supplier, setSupplier] = useState<string>(initial?.supplier_id ?? printers.find((x) => /blm/i.test(x.name))?.id ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [neededBy, setNeededBy] = useState(initial?.needed_by ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : "");
  const [lines, setLines] = useState<DraftLine[]>(initial?.lines?.length
    ? initial.lines.map((l) => ({ support: l.support, finish: l.finish ?? "", width: l.width_cm ? String(l.width_cm) : "", height: l.height_cm ? String(l.height_cm) : "", qty: String(l.qty), meters: l.meters != null ? String(l.meters) : "", note: l.note ?? "" }))
    : eventId ? [emptyLine()] : []);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const toLines = (): PrintLine[] => lines.map((l) => ({ support: l.support, finish: l.finish || null, width_cm: num(l.width), height_cm: num(l.height), qty: Math.max(1, Math.floor(num(l.qty) ?? 1)), meters: num(l.meters), note: l.note || null }));
  const draft = (): PrintDraft => ({ supplier_id: supplier || null, title, needed_by: neededBy || null, notes, lines: toLines(), ...(fin ? { amount: num(amount) } : {}) });
  const totalM2 = toLines().reduce((a, l) => a + (areaM2(l) ?? 0), 0);
  const totalMeters = toLines().reduce((a, l) => a + (l.meters ?? 0), 0);
  const empty = !lines.length && !files.length;

  useEffect(() => {
    if (!onDraft) return;
    onDraft(empty ? null : { draft: draft(), files });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplier, title, neededBy, notes, amount, lines, files, empty]);

  const set = (i: number, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save() {
    if (!eventId) return;
    setErr(null);
    if (!lines.length) { setErr("Ajoutez au moins une ligne (ex. Vinyle imprimé)."); return; }
    try {
      setBusy("Enregistrement…");
      const r = await savePrintOrder(eventId, { ...draft(), id: orderId });
      if (!r.ok) { setErr(r.error); return; }
      if (files.length) await uploadPrintFiles(eventId, r.id, files, setBusy);
      router.push(`/evenements/${eventId}#impression`);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Enregistrement impossible.");
    } finally { setBusy(null); }
  }

  return (
    <div className="space-y-4" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault(); }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm font-semibold text-ink-600">Imprimerie
          <select value={supplier} onChange={(e) => setSupplier(e.target.value)} className="field mt-1 h-12">
            <option value="">Choisir…</option>
            {printers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold text-ink-600">Quoi (facultatif)
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Panneau de bienvenue + stickers" className="field mt-1 h-12" />
        </label>
        <label className="block text-sm font-semibold text-ink-600">Pour le
          <input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} className="field mt-1 h-12" />
        </label>
      </div>

      <div className="space-y-2">
        {lines.map((l, i) => {
          const a = areaM2({ width_cm: num(l.width), height_cm: num(l.height), qty: num(l.qty) ?? 1 });
          return (
            <div key={i} className="rounded-2xl bg-sand-50 p-3 ring-1 ring-line">
              <div className="grid gap-2 sm:grid-cols-2">
                <select value={l.support} onChange={(e) => set(i, { support: e.target.value })} className="field h-12 font-semibold">
                  {Array.from(new Set([l.support, ...PRINT_SUPPORTS])).map((x) => <option key={x}>{x}</option>)}
                </select>
                <input value={l.finish} onChange={(e) => set(i, { finish: e.target.value })} list="print-finishes" placeholder="Finition (ex. laminé mat)" className="field h-12" />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Num label="Largeur (cm)" v={l.width} on={(v) => set(i, { width: v })} />
                <Num label="Hauteur (cm)" v={l.height} on={(v) => set(i, { height: v })} />
                <Num label="Quantité" v={l.qty} on={(v) => set(i, { qty: v })} />
                <Num label="Mètres de vinyle" v={l.meters} on={(v) => set(i, { meters: v })} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input value={l.note} onChange={(e) => set(i, { note: e.target.value })} placeholder="Détail (ex. prénom en doré, fond transparent)" className="field h-11 min-w-0 flex-1" />
                {a != null && <span className="rounded-full bg-paper px-3 py-1 text-sm font-semibold ring-1 ring-line">{fmtNum(a)} m²</span>}
                <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} className="rounded-lg p-2 text-ink-300 hover:text-clay-700" aria-label="Retirer"><Trash2 className="h-5 w-5" /></button>
              </div>
            </div>
          );
        })}
        <datalist id="print-finishes">{PRINT_FINISHES.map((x) => <option key={x} value={x} />)}</datalist>
        <button type="button" onClick={() => setLines((ls) => [...ls, emptyLine()])} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-paper font-bold ring-1 ring-line-strong">
          <Plus className="h-5 w-5" /> Ajouter une ligne (vinyle, bâche, forex…)
        </button>
        {lines.length > 0 && (
          <p className="text-sm text-ink-600">Total : <b>{fmtNum(totalMeters)} m</b> de vinyle{totalM2 > 0 ? <> · <b>{fmtNum(totalM2)} m²</b> de surface</> : null}</p>
        )}
      </div>

      <div className="space-y-2">
        <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl bg-sand-50 px-4 py-3 font-bold ring-1 ring-line-strong hover:bg-sand-100">
          <Paperclip className="h-6 w-6 shrink-0" />
          <span className="flex-1">Joindre les fichiers à imprimer <span className="block text-xs font-normal text-ink-500">PDF, images, AI ou SVG · qualité d&apos;origine · 30 Mo max par fichier</span></span>
          <input type="file" multiple className="sr-only" accept="application/pdf,image/*,.pdf,.ai,.eps,.svg,.psd,.tif,.tiff" onChange={(e) => setFiles((f) => [...f, ...Array.from(e.target.files ?? [])])} />
        </label>
        {files.length > 0 && (
          <ul className="space-y-1">
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-2 rounded-lg bg-paper px-3 py-2 text-sm ring-1 ring-line">
                <FileText className="h-4 w-4 text-ink-400" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="text-xs text-ink-400">{fmtNum(f.size / 1048576)} Mo</span>
                <button type="button" onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))} className="p-1 text-ink-300 hover:text-clay-700" aria-label="Retirer"><X className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={cn("grid gap-3", fin && "sm:grid-cols-[1fr_220px]")}>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Consignes pour l'imprimerie (ex. couleurs Pantone, livraison au dépôt)" className="field" />
        {fin && (
          <label className="block rounded-xl bg-ochre-50 p-3 text-sm font-semibold text-ink-600">Prix convenu HT (DH) · confidentiel
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="field mt-1 h-11" />
          </label>
        )}
      </div>

      {eventId && (
        <>
          <button type="button" onClick={save} disabled={!!busy} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-olive-700 text-[17px] font-bold text-white shadow-card disabled:opacity-60">
            {busy ? <><Loader2 className="h-5 w-5 animate-spin" /> {busy}</> : <><Check className="h-5 w-5" /> Enregistrer la commande</>}
          </button>
          {err && <p className="rounded-lg bg-clay-100 px-3 py-2 text-sm font-semibold text-clay-700">{err}</p>}
        </>
      )}
    </div>
  );
}

function Num({ label, v, on }: { label: string; v: string; on: (v: string) => void }) {
  return (
    <label className="block text-xs font-semibold text-ink-500">{label}
      <input value={v} onChange={(e) => on(e.target.value)} inputMode="decimal" className="field mt-1 h-11 text-center font-bold" />
    </label>
  );
}
