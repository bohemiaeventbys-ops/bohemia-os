"use client";
import { useEffect, useState } from "react";

/** Ce que voit le téléphone / l'ordinateur : temps de chargement de la page et de quelques pages types. */
export function ClientTimings() {
  const [rows, setRows] = useState<[string, string][]>([]);
  useEffect(() => {
    let stop = false;
    (async () => {
      const n = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const out: [string, string][] = [];
      if (n) out.push(["Cette page : 1re réponse", `${Math.round(n.responseStart - n.requestStart)} ms`], ["Cette page : affichée", `${Math.round(n.loadEventEnd || n.domContentLoadedEventEnd)} ms`]);
      const conn = (navigator as Navigator & { connection?: { effectiveType?: string; rtt?: number; downlink?: number } }).connection;
      if (conn) out.push(["Réseau", `${conn.effectiveType ?? "?"} · ${conn.rtt ?? "?"} ms · ${conn.downlink ?? "?"} Mb/s`]);
      setRows([...out]);
      for (const p of ["/semaine", "/stock", "/evenements", "/taches"]) {
        const t = performance.now();
        const r = await fetch(p, { cache: "no-store", headers: { RSC: "1" } }).then((x) => x.text()).catch(() => "");
        if (stop) return;
        out.push([`Page ${p}`, `${Math.round(performance.now() - t)} ms · ${Math.round(r.length / 1024)} Ko`]);
        setRows([...out]);
      }
    })();
    return () => { stop = true; };
  }, []);
  return (
    <table className="block w-full overflow-x-auto rounded-2xl lg:table border border-line bg-paper text-sm">
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k} className="border-b border-line last:border-0"><td className="p-3 font-medium">{k}</td><td className="p-3 font-mono">{v}</td></tr>
        ))}
      </tbody>
    </table>
  );
}
