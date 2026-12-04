"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, FileText, Handshake, Sparkles, Printer, ImagePlus, Loader2, PackagePlus, Palette, Upload, X } from "lucide-react";
import { FormReset } from "@/components/ui/action-form";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { Lang } from "@/lib/i18n";
import { createEventWithId } from "../actions";
import { addEventSuppliers, type PickedSupplier } from "../../fournisseurs/actions";
import { SupplierPicker, type PickProduct, type PickSupplier } from "../supplier-picker";
import { PrintEditor, uploadPrintFiles, type PrintDraftWithFiles, type PrintSupplier } from "../[id]/impression/print-editor";
import { savePrintOrder } from "../[id]/impression/actions";
import { uploadDesignFile, uploadInspirationFiles } from "../[id]/design-upload";
import { ExtrasEditor } from "../[id]/extras/extras-editor";
import { saveEventExtras } from "../[id]/extras/actions";
import type { ExtraRow } from "@/lib/extras";
import { reserveBasket, StockBasket, type BasketItem, type Line } from "../[id]/materiel/choisir/stock-basket";

const FORM_ID = "nouvel-evenement";

/**
 * « Nouvel événement » sur une seule page : la fiche, le design (et les inspirations), puis le mobilier du dépôt.
 * À l'enregistrement : l'événement est créé, le design est envoyé, le stock est réservé (un manque éventuel est noté sur la fiche).
 */
const mergeFiles = (a: File[], b: File[]) => [...a, ...b.filter((f) => !a.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified))].slice(0, 20);

export function NewEventForm({ children, items, cats, lang, suppliers, products, fin, printSuppliers }: { children: React.ReactNode; items: BasketItem[]; cats: { id: string; name: string }[]; lang: Lang; suppliers: PickSupplier[]; products: PickProduct[]; fin: boolean; printSuppliers: PrintSupplier[] }) {
  const L = (fr: string, ar: string) => (lang === "ar" ? ar : fr);
  const router = useRouter();
  const [designs, setDesigns] = useState<File[]>([]);
  const design = designs.length > 0;
  const [inspi, setInspi] = useState<File[]>([]);
  const [basket, setBasket] = useState<Record<string, Line>>({});
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<{ msg: string; id?: string } | null>(null);
  const [picked, setPicked] = useState<PickedSupplier[]>([]);
  const [print, setPrint] = useState<PrintDraftWithFiles | null>(null);
  const onPrint = useCallback((d: PrintDraftWithFiles | null) => setPrint(d), []);
  const onPicked = useCallback((p: PickedSupplier[]) => setPicked(p), []);
  const [extras, setExtras] = useState<ExtraRow[]>([]);
  const onExtras = useCallback((r: ExtraRow[]) => setExtras(r), []);
  const onBasket = useCallback((b: Record<string, Line>) => setBasket(b), []);
  const nItems = Object.keys(basket).length;

  async function onSubmit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (busy) return;
    setErr(null);
    setBusy(L("Création de l'événement…", "إنشاء الحدث…"));
    let id: string | undefined;
    const problems: string[] = [];
    try {
      const r = await createEventWithId(new FormData(ev.currentTarget));
      if ("error" in r) { setErr({ msg: r.error }); return; }
      id = r.id;
      for (const [i, f] of designs.entries()) {
        try { await uploadDesignFile(id, f, (b) => setBusy(b && designs.length > 1 ? `${i + 1}/${designs.length} · ${b}` : b)); } catch (e) { problems.push(`Design ${f.name} : ${e instanceof Error ? e.message : "envoi impossible"}`); }
      }
      if (inspi.length) {
        try { await uploadInspirationFiles(id, inspi, setBusy); } catch (e) { problems.push(`Inspirations : ${e instanceof Error ? e.message : "envoi impossible"}`); }
      }
      if (nItems) {
        try {
          const rr = await reserveBasket(id, basket, setBusy, true);
          if (!rr.ok) problems.push(`Stock : ${rr.error}`);
        } catch { problems.push("Stock : réservation impossible"); }
      }
      if (picked.length) {
        setBusy(L("Prestataires…", "المزودون…"));
        try {
          const rs = await addEventSuppliers(id, picked);
          if (!rs.ok) problems.push(`Prestataires : ${rs.error}`);
        } catch { problems.push("Prestataires : enregistrement impossible"); }
      }
      if (print && print.draft.lines.length + print.files.length > 0) {
        setBusy(L("Commande d'impression…", "طلب الطباعة…"));
        try {
          const rp = await savePrintOrder(id, print.draft);
          if (!rp.ok) problems.push(`Impression : ${rp.error}`);
          else if (print.files.length) await uploadPrintFiles(id, rp.id, print.files, setBusy);
        } catch (e) { problems.push(`Impression : ${e instanceof Error ? e.message : "envoi impossible"}`); }
      }
      if (extras.length) {
        setBusy(L("Extras…", "الإضافات…"));
        try {
          const rx = await saveEventExtras(id, extras);
          if (!rx.ok) problems.push(`Extras : ${rx.error}`);
        } catch { problems.push("Extras : enregistrement impossible"); }
      }
      if (problems.length) { setErr({ msg: `L'événement est créé, mais : ${problems.join(" · ")}. Vous pouvez réessayer depuis sa fiche.`, id }); return; }
      router.push(`/evenements/${id}${nItems ? `?reserve=${nItems}` : ""}`);
      router.refresh();
    } catch {
      setErr({ msg: id ? "L'événement est créé, mais la suite n'a pas pu être envoyée. Réessayez depuis sa fiche." : "Création impossible : vérifiez le réseau et réessayez.", id });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="max-w-5xl space-y-5">
      <div className="flex flex-wrap gap-2">
        <a href="#design" className="inline-flex h-11 items-center gap-2 rounded-full bg-paper px-4 font-bold ring-1 ring-line-strong"><Palette className="h-4 w-4 text-olive-700" /> {L("Design", "التصميم")}</a>
        <a href="#materiel" className="inline-flex h-11 items-center gap-2 rounded-full bg-paper px-4 font-bold ring-1 ring-line-strong"><PackagePlus className="h-4 w-4 text-olive-700" /> {L("Mobilier du dépôt", "أثاث المستودع")}</a>
        <a href="#prestataires" className="inline-flex h-11 items-center gap-2 rounded-full bg-paper px-4 font-bold ring-1 ring-line-strong"><Handshake className="h-4 w-4 text-olive-700" /> {L("Prestataires", "المزودون")}</a>
        <a href="#extras" className="inline-flex h-11 items-center gap-2 rounded-full bg-paper px-4 font-bold ring-1 ring-line-strong"><Sparkles className="h-4 w-4 text-olive-700" /> {L("Extras", "إضافات")}</a>
        <a href="#impression" className="inline-flex h-11 items-center gap-2 rounded-full bg-paper px-4 font-bold ring-1 ring-line-strong"><Printer className="h-4 w-4 text-olive-700" /> {L("Impression", "الطباعة")}</a>
      </div>
      <form id={FORM_ID} onSubmit={onSubmit} className="rounded-2xl bg-paper p-4 shadow-card ring-1 ring-line sm:p-6">
        {children}
      </form>

      {/* Design */}
      <section id="design" className="scroll-mt-24 rounded-2xl bg-paper p-4 shadow-card ring-1 ring-line sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold"><Palette className="h-5 w-5 text-olive-700" /> {L("Design de l'événement", "تصميم الحدث")}</h2>
        <p className="mt-1 text-sm text-ink-500">{L("Image ou PDF. Vous pourrez le valider (infographiste, puis cliente) sur la fiche.", "صورة أو PDF. يمكن المصادقة عليه لاحقاً في البطاقة.")}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl bg-sand-50 px-4 py-3 font-bold ring-1 ring-line-strong hover:bg-sand-100">
            {design ? <FileText className="h-6 w-6 shrink-0 text-olive-700" /> : <Upload className="h-6 w-6 shrink-0" />}
            <span className="min-w-0 flex-1 truncate">{designs.length === 1 ? designs[0].name : designs.length ? `${designs.length} ${L("fichiers de design", "ملفات تصميم")}` : L("Ajouter le design (plusieurs possibles)", "إضافة التصميم")}</span>
            {design && <Check className="h-5 w-5 shrink-0 text-sage-700" />}
            <input type="file" multiple className="sr-only" accept="image/*,application/pdf,.pdf" onChange={(e) => { const add = Array.from(e.target.files ?? []); setDesigns((d) => mergeFiles(d, add)); }} />
          </label>
          <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl bg-sand-50 px-4 py-3 font-bold ring-1 ring-line-strong hover:bg-sand-100">
            <ImagePlus className="h-6 w-6 shrink-0" />
            <span className="min-w-0 flex-1">{inspi.length ? `${inspi.length} ${L("photo(s) d'inspiration", "صور للإلهام")}` : L("Photos d'inspiration", "صور للإلهام")}</span>
            <input type="file" multiple className="sr-only" accept="image/*" onChange={(e) => { const add = Array.from(e.target.files ?? []); setInspi((d) => mergeFiles(d, add)); }} />
          </label>
        </div>
        {(design || inspi.length > 0) && (
          <button type="button" onClick={() => { setDesigns([]); setInspi([]); }} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-clay-700">
            <X className="h-4 w-4" /> {L("Retirer les fichiers", "إزالة الملفات")}
          </button>
        )}
      </section>

      {/* Stock */}
      <section id="materiel" className="scroll-mt-24 rounded-2xl bg-paper p-4 shadow-card ring-1 ring-line sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold"><PackagePlus className="h-5 w-5 text-olive-700" /> {L("Mobilier et matériel du dépôt", "الأثاث والمعدات من المستودع")}</h2>
        <p className="mb-3 mt-1 text-sm text-ink-500">{L("Touchez les photos pour choisir. La réservation se fait sur les dates de l'événement ; s'il en manque, le manque est noté sur la fiche.", "اضغط على الصور للاختيار. يتم الحجز حسب تاريخ الحدث.")}</p>
        {items.length ? <StockBasket key={resetKey} eventId={null} items={items} cats={cats} onBasket={onBasket} />
          : <p className="rounded-xl bg-sand-50 px-4 py-3 text-ink-500">{L("Le stock est vide : ajoutez d'abord des articles dans « Stock ».", "المخزون فارغ.")}</p>}
      </section>

      {/* Prestataires */}
      <section id="prestataires" className="scroll-mt-24 rounded-2xl bg-paper p-4 shadow-card ring-1 ring-line sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold"><Handshake className="h-5 w-5 text-olive-700" /> {L("Prestataires", "المزودون")}</h2>
        <p className="mb-3 mt-1 text-sm text-ink-500">{L("Cake design, stand food, traiteur, animation, structure… Choisissez le prestataire puis ce qu'on prend chez lui.", "اختر المزود ثم ما سنأخذه منه.")}{fin ? L(" Vente, coût et marge se calculent seuls.", "") : ""}</p>
        <SupplierPicker key={`s${resetKey}`} eventId={null} suppliers={suppliers} products={products} fin={fin} lang={lang} onPicked={onPicked} />
      </section>

      {/* Impression */}
      <section id="impression" className="scroll-mt-24 rounded-2xl bg-paper p-4 shadow-card ring-1 ring-line sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold"><Printer className="h-5 w-5 text-olive-700" /> {L("Impression (imprimerie)", "الطباعة")}</h2>
        <p className="mb-3 mt-1 text-sm text-ink-500">{L("Vinyle, bâche, forex… : l'imprimerie, les dimensions, les mètres de vinyle et les fichiers à imprimer. Le bon de commande se crée tout seul.", "الفينيل، اللافتات… والملفات للطباعة.")}</p>
        <PrintEditor key={`p${resetKey}`} eventId={null} suppliers={printSuppliers} fin={fin} onDraft={onPrint} />
      </section>

      {/* Extras */}
      <section id="extras" className="scroll-mt-24 rounded-2xl bg-paper p-4 shadow-card ring-1 ring-line sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold"><Sparkles className="h-5 w-5 text-olive-700" /> {L("Extras", "إضافات")}</h2>
        <p className="mb-3 mt-1 text-sm text-ink-500">{L("Ce qu'on ajoute en plus (avec la quantité" + (fin ? " et le prix" : "") + "), et toutes les notes.", "ما نضيفه، والملاحظات.")}</p>
        <ExtrasEditor key={`x${resetKey}`} eventId={null} initial={[]} initialNotes={null} showPrices={fin} onChange={onExtras} notesForm={FORM_ID} />
      </section>

      <div className="sticky bottom-20 z-10 rounded-2xl bg-paper/95 p-3 shadow-pop ring-1 ring-line backdrop-blur lg:bottom-4">
        {err && (
          <p className="mb-2 rounded-lg bg-clay-100 px-3 py-2 text-sm font-semibold text-clay-700">
            {err.msg} {err.id && <a href={`/evenements/${err.id}`} className="underline">{L("Ouvrir l'événement", "فتح الحدث")}</a>}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="me-auto text-sm text-ink-500">{[design && L("design", "تصميم"), nItems > 0 && `${nItems} ${L("article(s)", "قطعة")}`, picked.length > 0 && `${picked.length} ${L("prestataire(s)", "مزود")}`, extras.length > 0 && `${extras.length} extra(s)`, print && print.draft.lines.length > 0 && L("impression", "طباعة")].filter(Boolean).join(" · ")}</span>
          <FormReset mode="new" form={FORM_ID} label={L("Refaire à zéro", "البدء من جديد")} onReset={() => { setDesigns([]); setInspi([]); setBasket({}); setPicked([]); setPrint(null); setExtras([]); setResetKey((k) => k + 1); }} />
          <button type="submit" form={FORM_ID} disabled={!!busy} className={cn(buttonClass("primary", "lg"), "min-w-48")}>
            {busy ? <><Loader2 className="h-5 w-5 animate-spin" /> {busy}</> : <><Check className="h-5 w-5" /> {L("Créer l'événement", "إنشاء الحدث")}</>}
          </button>
        </div>
      </div>
    </div>
  );
}
