"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Coller une image copiée (Ctrl+V, ou bouton « Coller une image » sur téléphone) au lieu de la télécharger.
 * Fonctionne partout où il y a un champ fichier : l'image va dans le dernier champ touché, sinon le premier visible.
 */
const isImageInput = (el: HTMLInputElement) => !el.disabled && (!el.accept || /image|\*/.test(el.accept));
/** Champ qui n'accepte QUE des photos : seul cas où l'on remplace le sélecteur du téléphone par les 3 choix
 *  (un champ qui accepte aussi PDF ou fichiers garde le sélecteur normal, qui propose « Fichiers »). */
const photoOnly = (el: HTMLInputElement) => !!el.accept && el.accept.split(",").every((a) => a.trim().startsWith("image/"));

function visible(el: Element) {
  const box = (el.closest("label, form") ?? el) as HTMLElement;
  const r = box.getBoundingClientRect();
  return r.width > 0 || r.height > 0;
}

export function PasteImage() {
  const last = useRef<{ el: HTMLInputElement; at: number } | null>(null);
  const [has, setHas] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // Téléphone : toucher un champ photo ouvre 3 choix (bibliothèque, appareil photo, coller)
  const [sheet, setSheet] = useState<HTMLInputElement | null>(null);
  const bypass = useRef(false);

  useEffect(() => {
    const inputs = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]')).filter((i) => isImageInput(i) && visible(i));
    const check = () => setHas(inputs().length > 0);
    check();
    const mo = new MutationObserver(() => check());
    mo.observe(document.body, { childList: true, subtree: true });

    // Retenir le champ fichier que la personne vient de toucher (ou le formulaire où elle est)
    const remember = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest) return;
      const scope = t.closest("form, label") ?? null;
      const el = (t instanceof HTMLInputElement && t.type === "file" ? t : scope?.querySelector<HTMLInputElement>('input[type="file"]')) ?? null;
      if (el && isImageInput(el)) last.current = { el, at: Date.now() };
    };
    document.addEventListener("pointerdown", remember, true);
    document.addEventListener("focusin", remember, true);

    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (!files.length) return;
      if (put(files)) e.preventDefault();
    };
    document.addEventListener("paste", onPaste);
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const onClick = (e: MouseEvent) => {
      const t = e.target;
      if (!touch || bypass.current || !(t instanceof HTMLInputElement) || t.type !== "file" || !isImageInput(t) || !photoOnly(t) || t.dataset.direct) return;
      e.preventDefault();
      last.current = { el: t, at: Date.now() };
      setSheet(t);
    };
    document.addEventListener("click", onClick, true);
    // Le bouton se cache pendant qu'on fait défiler (il ne gêne plus les cases)
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => { setScrolling(true); clearTimeout(timer); timer = setTimeout(() => setScrolling(false), 900); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { clearTimeout(timer); window.removeEventListener("scroll", onScroll); mo.disconnect(); document.removeEventListener("pointerdown", remember, true); document.removeEventListener("focusin", remember, true); document.removeEventListener("paste", onPaste); document.removeEventListener("click", onClick, true); };
  }, []);

  /** Ouvre le sélecteur du téléphone : bibliothèque (sans capture) ou appareil photo (capture). */
  function open(el: HTMLInputElement, camera: boolean) {
    const had = el.getAttribute("capture");
    if (camera) el.setAttribute("capture", "environment"); else el.removeAttribute("capture");
    bypass.current = true;
    setSheet(null);
    try { el.click(); } finally {
      bypass.current = false;
      setTimeout(() => { if (had === null) el.removeAttribute("capture"); else el.setAttribute("capture", had); }, 1500);
    }
  }

  function target(): HTMLInputElement | null {
    const all = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]')).filter((i) => isImageInput(i) && visible(i));
    const l = last.current;
    if (l && document.contains(l.el) && Date.now() - l.at < 10 * 60_000) return l.el;
    return all[0] ?? null;
  }

  function put(files: File[]): boolean {
    const el = target();
    if (!el) { flash("Aucun endroit pour envoyer une image sur cette page."); return false; }
    const dt = new DataTransfer();
    if (el.multiple) for (const f of Array.from(el.files ?? [])) dt.items.add(f);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    for (const [i, f] of (el.multiple ? files : files.slice(0, 1)).entries()) {
      const ext = (f.type.split("/")[1] ?? "png").replace("jpeg", "jpg");
      dt.items.add(new File([f], f.name && f.name !== "image.png" ? f.name : `image-collee-${stamp}${i ? `-${i}` : ""}.${ext}`, { type: f.type }));
    }
    el.files = dt.files;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    const box = (el.closest("form") ?? el.closest("label") ?? el) as HTMLElement;
    box.scrollIntoView({ behavior: "smooth", block: "center" });
    box.classList.add("ring-4", "ring-teal-300", "rounded-2xl");
    setTimeout(() => box.classList.remove("ring-4", "ring-teal-300", "rounded-2xl"), 2500);
    flash("Image collée ✅ Appuyez sur le bouton pour envoyer.");
    return true;
  }

  function flash(t: string) { setMsg(t); setTimeout(() => setMsg(null), 3500); }

  async function fromButton(el?: HTMLInputElement) {
    if (el) last.current = { el, at: Date.now() };
    setSheet(null);
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const it of items) {
        const type = it.types.find((t) => t.startsWith("image/"));
        if (type) files.push(new File([await it.getType(type)], `image.${type.split("/")[1]}`, { type }));
      }
      if (!files.length) return flash("Aucune image copiée. Copiez d'abord une image.");
      put(files);
    } catch {
      flash("Copiez d'abord une image, puis réessayez (ou Ctrl+V sur ordinateur).");
    }
  }

  return (
    <>
      {sheet && (
        <div className="fixed inset-0 z-[60] flex items-end bg-ink/40 print:hidden" onClick={() => setSheet(null)}>
          <div role="dialog" aria-label="Ajouter une photo" className="w-full space-y-2 rounded-t-3xl bg-paper p-4 pb-8 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="pb-1 text-center text-sm font-semibold text-ink-500">Ajouter une photo</p>
            <button type="button" onClick={() => open(sheet, false)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-sand-50 px-4 text-lg font-bold ring-1 ring-line">🖼️ Bibliothèque du téléphone</button>
            <button type="button" onClick={() => open(sheet, true)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-sand-50 px-4 text-lg font-bold ring-1 ring-line">📷 Prendre une photo</button>
            <button type="button" onClick={() => fromButton(sheet)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-sand-50 px-4 text-lg font-bold ring-1 ring-line">📋 Coller une photo copiée</button>
            <button type="button" onClick={() => setSheet(null)} className="min-h-12 w-full rounded-2xl text-base font-semibold text-ink-500">Annuler</button>
          </div>
        </div>
      )}
      {has && (
        <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => fromButton()}
          aria-label="Coller une image" title="Coller une image"
          className={`fixed bottom-24 right-3 z-[45] grid h-12 w-12 place-items-center rounded-full bg-teal-700/90 text-xl shadow-lg ring-2 ring-ivory transition-opacity duration-200 lg:bottom-6 print:hidden ${scrolling ? "pointer-events-none opacity-0" : "opacity-100"}`}>
          📋
        </button>
      )}
      {msg && <div role="status" className="fixed bottom-40 right-4 z-50 max-w-xs rounded-2xl bg-ink px-4 py-3 text-sm font-semibold text-ivory shadow-lg lg:bottom-20 print:hidden">{msg}</div>}
    </>
  );
}
