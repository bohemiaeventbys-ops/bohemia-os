"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Anciens liens « …/evenements/123#materiel » : ouvrent la bonne section de la fiche. */
const MAP: Record<string, string> = { materiel: "materiel", design: "design", installation: "resume", equipe: "equipe", activites: "materiel", extras: "materiel", prestataires: "materiel", impression: "materiel", calcul: "paiements" };
export function LegacyHash() {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h && MAP[h] && !sp.get("section")) router.replace(`${path}?section=${MAP[h]}#${h}`);
  }, [path, router, sp]);
  return null;
}
