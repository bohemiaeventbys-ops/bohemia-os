"use client";

import { useEffect } from "react";
import { learnOfficeNetworks } from "@/app/(app)/pointage/self-actions";

async function ipFrom(url: string): Promise<string | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    clearTimeout(t);
    const j = (await r.json()) as { ip?: string };
    return j.ip ?? null;
  } catch {
    return null;
  }
}

/** Une fois par ouverture : apprend les deux adresses (IPv4 / IPv6) du wifi du bureau, si cet appareil est déjà reconnu. */
export function OfficeNetLearner() {
  useEffect(() => {
    try { if (sessionStorage.getItem("office-net")) return; sessionStorage.setItem("office-net", "1"); } catch { /* rien */ }
    (async () => {
      const [v4, v6] = await Promise.all([ipFrom("https://api.ipify.org?format=json"), ipFrom("https://api6.ipify.org?format=json")]);
      if (v4 || v6) await learnOfficeNetworks(v4, v6).catch(() => null);
    })();
  }, []);
  return null;
}
