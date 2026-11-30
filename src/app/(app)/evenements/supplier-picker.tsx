"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Handshake, Loader2, Minus, Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMAD } from "@/lib/format";
import { formulaPhotos } from "@/lib/formulas";
import { PhotoStrip } from "@/components/ui/photo-strip";
import { CAKE_CANDLES, CAKE_FILLINGS, isCake, unitPrices, type ProductPrice } from "@/lib/suppliers";
import type { Lang } from "@/lib/i18n";
import { addEventSuppliers, type PickedSupplier } from "../fournisseurs/actions";

export type PickSupplier = { id: string; name: string; categories: string[] };
export type PickProduct = { id: string; supplier_id: string; category: string | null; name: string; unit: string; description?: string | null; formula_code?: string | null; cost?: number | null; price?: number | null; pricing?: Partial<ProductPrice> | null };
type State = Record<string, { category: string | null; qty: Record<string, number>; notes?: Record<string, CakeNote>; extra: { label: string; qty: number }[] }>;

type CakeNote = { theme?: string; filling?: string; child?: string; age?: string; candles?: string; delivery?: string };
const fmtDelivery = (v: string) => { const [d, t] = v.split("T"); return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}${t ? ` à ${t.slice(0, 5)}` : ""}` : ""; };
const noteOf = (n?: CakeNote) => [
  n?.child?.trim() ? `Pour ${n.child.trim()}${n.age?.trim() ? `, ${n.age.trim()} ans` : ""}` : n?.age?.trim() ? `${n.age.trim()} ans` : null,
  n?.theme?.trim() ? `Thème : ${n.theme.trim()}` : null,
  n?.filling ? `Fourrage : ${n.filling}` : null,
  n?.candles ? n.candles : null,
  n?.delivery ? `Livraison : ${fmtDelivery(n.delivery)}` : null,
].filter(Boolean).join(" · ") || null;

const norm = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Transforme le choix en liste à enregistrer */
export function toPicked(state: State, products: PickProduct[]): PickedSupplier[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  return Object.entries(state).map(([supplier_id, g]) => ({
    supplier_id, category: g.category,
    lines: [
      ...Object.entries(g.qty).filter(([, q]) => q > 0).map(([pid, q]) => ({ product_id: pid, label: byId.get(pid)?.name ?? "Article", qty: q, unit: byId.get(pid)?.unit ?? null, note: noteOf(g.notes?.[pid]) })),
      ...g.extra.filter((x) => x.label.trim() && x.qty > 0).map((x) => ({ product_id: null, label: x.label.trim(), qty: x.qty, unit: null })),
    ],
  })).filter((g) => g.lines.length);
}

/**
 * « Prestataires » : on choisit la rubrique (cake design, stand food…), le prestataire, puis ses articles et les quantités.
 * Les prix (vente, coût, marge) ne s'affichent que pour la Direction / finance.
 * Sans eventId (Nouvel événement), le choix remonte par onPicked et s'enregistre avec l'événement.
 */
export function SupplierPicker({ eventId, suppliers, products, fin, lang = "fr", onPicked }: {
  eventId: string | null; suppliers: PickSupplier[]; products: PickProduct[]; fin: boolean; lang?: Lang; onPicked?: (p: PickedSupplier[]) => void;
}) {
  const L = (fr: string, ar: string) => (lang === "ar" ? ar : fr);
  const router = useRouter();
  const [cat, setCat] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [state, setState] = useState<State>({});
  const [extra, setExtra] = useState<{ label: string; qty: string }>({ label: "", qty: "1" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const prodBySup = useMemo(() => {
    const m = new Map<string, PickProduct[]>();
    for (const p of products) m.set(p.supplier_id, [...(m.get(p.supplier_id) ?? []), p]);
    return m;
  }, [products]);
  const catsOf = (x: PickSupplier) => Array.from(new Set([...x.categories, ...(prodBySup.get(x.id) ?? []).map((p) => p.category).filter((c): c is string => !!c)]));
  const allCats = useMemo(() => {
    const c = new Map<string, string>();
    for (const x of suppliers) for (const k of catsOf(x)) if (!c.has(norm(k))) c.set(norm(k), k);
    return [...c.values()].sort((a, b) => a.localeCompare(b, "fr"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suppliers, prodBySup]);
  const shown = suppliers.filter((x) => !cat || catsOf(x).some((k) => norm(k) === norm(cat)));
  const picked = useMemo(() => toPicked(state, products), [state, products]);
  useEffect(() => { onPicked?.(picked); }, [picked, onPicked]);

  const byProd = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const totals = (g: PickedSupplier) => g.lines.reduce((a, l) => {
    const p = l.product_id ? byProd.get(l.product_id) : undefined;
    const u = unitPrices(p?.pricing ?? (p ? { cost_mad: p.cost ?? null, price_mad: p.price ?? null } : null), l.qty);
    return { sale: a.sale + (u.price ?? 0) * l.qty, cost: a.cost + (u.cost ?? 0) * l.qty };
  }, { sale: 0, cost: 0 });
  const grand = picked.reduce((a, g) => { const t = totals(g); return { sale: a.sale + t.sale, cost: a.cost + t.cost }; }, { sale: 0, cost: 0 });

  const ensure = (s: State, id: string) => s[id] ?? { category: cat, qty: {}, extra: [] };
  const setNote = (sid: string, pid: string, k: keyof CakeNote, v: string) => setState((s) => { const g = ensure(s, sid); return { ...s, [sid]: { ...g, notes: { ...g.notes, [pid]: { ...g.notes?.[pid], [k]: v } } } }; });
  const priceLabel = (p: PickProduct) => {
    if (!fin) return null;
    if (p.pricing?.price_mode === "sur_devis") return "prix libre (à taper ensuite)";
    const base = [p.price != null ? `vente ${formatMAD(Number(p.price))}` : null, p.cost != null ? `coût ${formatMAD(Number(p.cost))}` : null].filter(Boolean).join(" · ");
    const t = p.pricing?.price_mode === "degressif" && p.pricing.tier_from != null ? ` (au-delà de ${Number(p.pricing.tier_from)} : coût ${formatMAD(Number(p.pricing.tier_cost ?? p.cost ?? 0))})` : "";
    return base + t;
  };
  const setQty = (sid: string, pid: string, q: number) => setState((s) => { const g = ensure(s, sid); return { ...s, [sid]: { ...g, qty: { ...g.qty, [pid]: Math.max(0, q) } } }; });
  const addExtra = (sid: string) => {
    const q = Number(extra.qty.replace(",", "."));
    if (!extra.label.trim() || !(q > 0)) return;
    setState((s) => { const g = ensure(s, sid); return { ...s, [sid]: { ...g, extra: [...g.extra, { label: extra.label.trim(), qty: q }] } }; });
    setExtra({ label: "", qty: "1" });
  };
  const removeLine = (sid: string, pid: string | null, label: string) => setState((s) => {
    const g = s[sid];
    if (!g) return s;
    return { ...s, [sid]: pid ? { ...g, qty: { ...g.qty, [pid]: 0 } } : { ...g, extra: g.extra.filter((x) => x.label !== label) } };
  });

  async function save() {
    if (!eventId || !picked.length) return;
    setBusy(true); setErr(null);
    try {
      const r = await addEventSuppliers(eventId, picked);
      if (!r.ok) { setErr(r.error); return; }
      router.push(`/evenements/${eventId}#prestataires`);
      router.refresh();
    } catch { setErr(L("Enregistrement impossible : vérifiez le réseau.", "تعذر الحفظ.")); } finally { setBusy(false); }
  }

  const supName = new Map(suppliers.map((x) => [x.id, x.name]));

  return (
    <div className="space-y-3" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault(); }}>
      {suppliers.length === 0 ? (
        <p className="rounded-xl bg-sand-50 px-4 py-3 text-ink-500">{L("Aucun prestataire enregistré : ajoutez-les dans « Fournisseurs ».", "لا يوجد مزودون.")}</p>
      ) : (
        <>
          <p className="text-sm font-semibold text-ink-600">{L("1. La rubrique", "1. الفئة")}</p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            <Chip on={!cat} onClick={() => setCat(null)}>{L("Tout", "الكل")}</Chip>
            {allCats.map((c) => <Chip key={c} on={cat === c} onClick={() => { setCat(c); setOpen(null); }}>{c}</Chip>)}
          </div>
          <p className="text-sm font-semibold text-ink-600">{L("2. Le prestataire, puis ses articles", "2. المزود ثم منتجاته")}</p>
          <div className="space-y-2">
            {shown.map((x) => {
              const prods = (prodBySup.get(x.id) ?? []).filter((p) => !cat || !p.category || norm(p.category) === norm(cat));
              const isOpen = open === x.id;
              const n = picked.find((g) => g.supplier_id === x.id)?.lines.length ?? 0;
              return (
                <div key={x.id} className={cn("rounded-2xl bg-paper ring-1", n ? "ring-2 ring-olive-600" : "ring-line")}>
                  <button type="button" onClick={() => setOpen(isOpen ? null : x.id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start">
                    <Handshake className="h-5 w-5 shrink-0 text-plum-600" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{x.name}</span>
                      <span className="block text-xs text-ink-500">{catsOf(x).join(" · ") || "—"}</span>
                    </span>
                    {n > 0 && <span className="rounded-full bg-olive-700 px-2 py-0.5 text-xs font-bold text-white">{n}</span>}
                    <ChevronDown className={cn("h-5 w-5 text-ink-400 transition", isOpen && "rotate-180")} />
                  </button>
                  {isOpen && (
                    <div className="space-y-2 border-t border-line px-3 py-3">
                      {prods.length === 0 && <p className="text-sm text-ink-500">{L("Pas encore d'articles pour ce prestataire : ajoutez-les sur sa fiche, ou écrivez-le ci-dessous.", "لا توجد منتجات بعد.")}</p>}
                      {prods.map((p) => {
                        const q = state[x.id]?.qty[p.id] ?? 0;
                        return (
                          <div key={p.id} className={cn("flex flex-wrap items-center gap-2 rounded-xl px-3 py-2", q ? "bg-sage-50 ring-1 ring-sage-200" : "bg-sand-50")}>
                            <PhotoStrip photos={formulaPhotos(p.formula_code).slice(0, 1)} alt={p.name} size="sm" />
                            <span className="min-w-[10rem] flex-1">
                              <span className="block font-semibold leading-tight">{p.name}</span>
                              <span className="block text-xs text-ink-500">{[!cat ? p.category : null, `par ${p.unit}`, priceLabel(p)].filter(Boolean).join(" · ")}</span>
                              {p.description && <span className="block text-xs text-ink-400">{p.description}</span>}
                            </span>
                            <div className="flex w-full items-center justify-end gap-1 min-[420px]:w-auto">
                              <button type="button" onClick={() => setQty(x.id, p.id, q - 1)} className="grid h-11 w-11 place-items-center rounded-xl bg-paper ring-1 ring-line" aria-label="moins"><Minus className="h-4 w-4" /></button>
                              <input type="number" min={0} inputMode="decimal" value={q || ""} placeholder="0" onChange={(e) => setQty(x.id, p.id, Number(e.target.value) || 0)} className="field h-11 w-20 text-center text-lg font-bold" />
                              <button type="button" onClick={() => setQty(x.id, p.id, q + 1)} className="grid h-11 w-11 place-items-center rounded-xl bg-paper ring-1 ring-line" aria-label="plus"><Plus className="h-4 w-4" /></button>
                            </div>
                            {q > 0 && isCake(p) && (
                              <div className="grid w-full min-w-0 gap-2 rounded-xl bg-paper p-2 ring-1 ring-line sm:grid-cols-2 [&_input]:min-w-0 [&_select]:min-w-0 [&>label]:min-w-0">
                                <label className="text-xs font-semibold text-ink-500">{L("Prénom de l'enfant", "اسم الطفل")}<input value={state[x.id]?.notes?.[p.id]?.child ?? ""} onChange={(e) => setNote(x.id, p.id, "child", e.target.value)} placeholder="Ex. Lina" className="field mt-1 h-11 w-full" /></label>
                                <label className="text-xs font-semibold text-ink-500">{L("Âge", "العمر")}<input value={state[x.id]?.notes?.[p.id]?.age ?? ""} onChange={(e) => setNote(x.id, p.id, "age", e.target.value)} inputMode="numeric" placeholder="Ex. 6" className="field mt-1 h-11 w-full" /></label>
                                <label className="text-xs font-semibold text-ink-500">{L("Thème", "الموضوع")}<input value={state[x.id]?.notes?.[p.id]?.theme ?? ""} onChange={(e) => setNote(x.id, p.id, "theme", e.target.value)} placeholder="Ex. Bluey, princesse…" className="field mt-1 h-11 w-full" /></label>
                                <label className="text-xs font-semibold text-ink-500">{L("Fourrage", "الحشوة")}
                                  <select value={state[x.id]?.notes?.[p.id]?.filling ?? ""} onChange={(e) => setNote(x.id, p.id, "filling", e.target.value)} className="field mt-1 h-11 w-full">
                                    <option value="">—</option>
                                    {CAKE_FILLINGS.map((f) => <option key={f} value={f}>{f}</option>)}
                                  </select>
                                </label>
                                <label className="text-xs font-semibold text-ink-500">{L("Bougies et flammes", "الشموع")}
                                  <select value={state[x.id]?.notes?.[p.id]?.candles ?? ""} onChange={(e) => setNote(x.id, p.id, "candles", e.target.value)} className="field mt-1 h-11 w-full">
                                    <option value="">—</option>
                                    {CAKE_CANDLES.map((f) => <option key={f} value={f}>{f}</option>)}
                                  </select>
                                </label>
                                <label className="text-xs font-semibold text-ink-500">{L("Livraison (date et heure)", "التسليم")}
                                  <input type="datetime-local" value={state[x.id]?.notes?.[p.id]?.delivery ?? ""} onChange={(e) => setNote(x.id, p.id, "delivery", e.target.value)} className="field mt-1 h-11 w-full" />
                                </label>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-sand-50 px-3 py-2">
                        <input value={extra.label} onChange={(e) => setExtra((v) => ({ ...v, label: e.target.value }))} placeholder={L("Autre article (ex. gâteau 3 étages)", "منتج آخر")} className="field h-11 min-w-0 flex-1" />
                        <input value={extra.qty} onChange={(e) => setExtra((v) => ({ ...v, qty: e.target.value }))} inputMode="decimal" className="field h-11 w-20 text-center" aria-label="quantité" />
                        <button type="button" onClick={() => addExtra(x.id)} className="flex h-11 items-center gap-1 rounded-xl bg-paper px-3 font-semibold ring-1 ring-line"><Plus className="h-4 w-4" /> {L("Ajouter", "إضافة")}</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {shown.length === 0 && <p className="py-4 text-center text-ink-400">{L("Aucun prestataire dans cette rubrique.", "لا أحد في هذه الفئة.")}</p>}
          </div>
        </>
      )}

      {picked.length > 0 && (
        <div className="rounded-2xl bg-sand-50 p-3 ring-1 ring-line">
          <p className="mb-2 flex items-center gap-2 font-bold"><Check className="h-5 w-5 text-olive-700" /> {L("Prestataires choisis", "المزودون المختارون")}</p>
          <ul className="space-y-2">
            {picked.map((g) => {
              const t = totals(g);
              return (
                <li key={g.supplier_id} className="rounded-xl bg-paper p-3 ring-1 ring-line">
                  <p className="font-bold">{supName.get(g.supplier_id)}{g.category ? <span className="font-normal text-ink-500"> · {g.category}</span> : null}</p>
                  <ul className="mt-1 space-y-1 text-sm">
                    {g.lines.map((l) => (
                      <li key={`${l.product_id ?? ""}${l.label}`} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1"><b className="tabular-nums">{l.qty}</b> × {l.label}{l.note && <span className="block text-xs text-ink-500">{l.note}</span>}</span>
                        {fin && l.product_id && (() => { const p = byProd.get(l.product_id); const u = unitPrices(p?.pricing ?? (p ? { cost_mad: p.cost ?? null, price_mad: p.price ?? null } : null), l.qty); return u.price != null ? <span className="tabular-nums text-ink-500">{formatMAD(u.price * l.qty)}</span> : p?.pricing?.price_mode === "sur_devis" ? <span className="text-xs text-mist-700">prix libre</span> : null; })()}
                        <button type="button" onClick={() => removeLine(g.supplier_id, l.product_id, l.label)} className="rounded p-1 text-ink-300 hover:text-clay-700" aria-label="Retirer"><X className="h-4 w-4" /></button>
                      </li>
                    ))}
                  </ul>
                  {fin && <p className="mt-1 text-xs text-ink-500">Vente {formatMAD(t.sale)} · Coût {formatMAD(t.cost)} · Marge <b className={t.sale - t.cost >= 0 ? "text-sage-700" : "text-clay-700"}>{formatMAD(t.sale - t.cost)}</b></p>}
                </li>
              );
            })}
          </ul>
          {fin && (
            <div className="mt-2 grid grid-cols-3 gap-2 rounded-xl bg-ochre-50 p-3 text-center text-sm">
              <span><span className="block text-xs text-ink-500">Vente</span><b className="tabular-nums">{formatMAD(grand.sale)}</b></span>
              <span><span className="block text-xs text-ink-500">Coût</span><b className="tabular-nums">{formatMAD(grand.cost)}</b></span>
              <span><span className="block text-xs text-ink-500">Marge</span><b className={cn("tabular-nums", grand.sale - grand.cost >= 0 ? "text-sage-700" : "text-clay-700")}>{formatMAD(grand.sale - grand.cost)}</b></span>
            </div>
          )}
          {eventId && (
            <button type="button" onClick={save} disabled={busy} className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-olive-700 text-[17px] font-bold text-white shadow-card disabled:opacity-60">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />} {L("Ajouter à l'événement", "إضافة إلى الحدث")}
            </button>
          )}
          {err && <p className="mt-2 rounded-lg bg-clay-100 px-3 py-2 text-sm font-semibold text-clay-700">{err}</p>}
        </div>
      )}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={cn("h-11 shrink-0 rounded-full px-4 text-sm font-semibold ring-1", on ? "bg-ink text-ivory ring-ink" : "bg-paper text-ink-600 ring-line")}>{children}</button>;
}
