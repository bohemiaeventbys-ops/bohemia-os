"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Coller une image copiée (Ctrl+V, ou bouton « Coller une image » sur téléphone) au lieu de la télécharger.
 * Fonctionne partout où il y a un champ fichier : l'image va dans le dernier champ touché, sinon le premier visible.
 */
const isImageInput = (el: HTMLInputElement) => !el.disabled && (!el.accept || /image|\*/.test(el.accept));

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
    // Le bouton se cache pendant qu'on fait défiler (il ne gêne plus les cases)
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => { setScrolling(true); clearTimeout(timer); timer = setTimeout(() => setScrolling(false), 900); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { clearTimeout(timer); window.removeEventListener("scroll", onScroll); mo.disconnect(); document.removeEventListener("pointerdown", remember, true); document.removeEventListener("focusin", remember, true); document.removeEventListener("paste", onPaste); };
  }, []);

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

  async function fromButton() {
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
      {has && (
        <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={fromButton}
          aria-label="Coller une image" title="Coller une image"
          className={`fixed bottom-24 right-3 z-[45] grid h-12 w-12 place-items-center rounded-full bg-teal-700/90 text-xl shadow-lg ring-2 ring-ivory transition-opacity duration-200 lg:bottom-6 print:hidden ${scrolling ? "pointer-events-none opacity-0" : "opacity-100"}`}>
          📋
        </button>
      )}
      {msg && <div role="status" className="fixed bottom-40 right-4 z-50 max-w-xs rounded-2xl bg-ink px-4 py-3 text-sm font-semibold text-ivory shadow-lg lg:bottom-20 print:hidden">{msg}</div>}
    </>
  );
}
