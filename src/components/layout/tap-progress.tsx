"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Dès qu'on touche un lien : une barre de chargement en haut
 * de l'écran, tout de suite, jusqu'à ce que la nouvelle page s'affiche. On sent que ça part.
 */
function Bar() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [busy, setBusy] = useState(false);

  useEffect(() => { setBusy(false); }, [pathname, search]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => { setBusy(true); clearTimeout(timer); timer = setTimeout(() => setBusy(false), 12000); };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href") ?? "";
      if (!href || href.startsWith("#") || href.startsWith("tel:") || href.startsWith("mailto:") || href.startsWith("https://wa.me")) return;
      let url: URL;
      try { url = new URL(a.href, location.href); } catch { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      start();
    };
    document.addEventListener("click", onClick, true);
    return () => { document.removeEventListener("click", onClick, true); clearTimeout(timer); };
  }, []);

  if (!busy) return null;
  return (
    <div aria-hidden className="fixed inset-x-0 top-0 z-[60] h-1.5 overflow-hidden bg-olive-100 print:hidden">
      <div className="h-full w-1/3 animate-[loadbar_1s_ease-in-out_infinite] bg-olive-700" />
    </div>
  );
}

export function TapProgress() {
  return <Suspense fallback={null}><Bar /></Suspense>;
}
