"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";

/** Sur téléphone, si l'appli n'est pas encore sur l'écran d'accueil : un bandeau « Installer l'appli ». */
export function InstallBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      const phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone;
      if (phone && !standalone && localStorage.getItem("install-banner") !== "non") setShow(true);
    } catch { /* rien */ }
  }, []);
  if (!show) return null;
  return (
    <div className="mb-4 flex items-center gap-2 rounded-2xl bg-sage-600 p-2 ps-4 text-white shadow-card print:hidden">
      <Link href="/telecharger" className="flex-1 py-2 text-base font-bold">📲 Installer l&apos;appli sur ce téléphone</Link>
      <button type="button" aria-label="Fermer" className="rounded-full p-2 hover:bg-white/20"
        onClick={() => { try { localStorage.setItem("install-banner", "non"); } catch { /* rien */ } setShow(false); }}>
        <X className="h-5 w-5" />
      </button>
    </div>
  );
}
