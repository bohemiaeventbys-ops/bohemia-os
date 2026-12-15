"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Download, Eye, Search, X } from "lucide-react";

export type Cell = string | number | null | undefined;
export type Column = {
  key: string;
  label: string;
  type?: "text" | "money" | "date" | "badge";
  /** "select" = liste déroulante des valeurs présentes ; "text" = champ de recherche ; false = pas de filtre */
  filter?: "select" | "text" | false;
  sum?: boolean;
  className?: string;
  /** colonne gardée pour les filtres, l'export et les totaux, mais pas affichée dans le tableau */
  hidden?: boolean;
};
export type Row = {
  id: string;
  href?: string;
  /** lien de l'icône œil (voir le document) */
  view?: string | null;
  viewExternal?: boolean;
  cells: Record<string, Cell>;
  /** couleur du badge, par clé de colonne */
  tones?: Record<string, string>;
};

const TONES: Record<string, string> = {
  sage: "bg-sage-100 text-sage-700", clay: "bg-clay-100 text-clay-700", ochre: "bg-ochre-100 text-ochre-700",
  mist: "bg-mist-100 text-mist-700", rose: "bg-rose-100 text-rose-700", plum: "bg-plum-100 text-plum-700",
  teal: "bg-teal-100 text-teal-700", ink: "bg-ink text-ivory", neutral: "bg-sand-100 text-ink-500",
};
const money = (n: number) => `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} DH`;
const dateFr = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : v);
const norm = (v: Cell) => (v == null ? "" : String(v)).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Tableau façon Excel : recherche, filtre par colonne, tri, totaux, export CSV, icône œil. */
export function DataTable({ columns, rows, empty = "Aucune ligne.", exportName, groupBy, initial, syncUrl = false, storageKey, filtersOpen = false, lang = "fr" }: {
  columns: Column[]; rows: Row[]; empty?: string; exportName?: string;
  /** tableau des totaux par valeur d'une colonne, qui suit les filtres */ groupBy?: { key: string; title: string; sortKey?: string };
  /** recherche et filtres de départ (venant de l'adresse) */ initial?: { q?: string; filters?: Record<string, string> };
  /** garde la recherche et les filtres dans l'adresse : en revenant d'une fiche, on les retrouve */ syncUrl?: boolean;
  /** mémorise aussi l'adresse filtrée (pour le bouton « Retour à la liste » d'une fiche) */ storageKey?: string;
  /** zone des filtres ouverte d'office */ filtersOpen?: boolean;
  lang?: "fr" | "ar";
}) {
  const t = (fr: string, ar: string) => (lang === "ar" ? ar : fr);
  const [q, setQ] = useState(initial?.q ?? "");
  const [filters, setFilters] = useState<Record<string, string>>(initial?.filters ?? {});
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [showFilters, setShowFilters] = useState(Object.values(initial?.filters ?? {}).some(Boolean));
  const first = useRef(true);
  useEffect(() => {
    if (!syncUrl) return;
    const p = new URLSearchParams(window.location.search);
    for (const k of Array.from(p.keys())) if (k === "q" || k.startsWith("f_")) p.delete(k);
    if (q) p.set("q", q);
    for (const [k, v] of Object.entries(filters)) if (v) p.set(`f_${k}`, v);
    const search = p.toString();
    const url = `${window.location.pathname}${search ? `?${search}` : ""}`;
    if (!first.current || url !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, "", url);
    first.current = false;
    if (storageKey) try { sessionStorage.setItem(storageKey, url); } catch { /* navigation privée */ }
  }, [q, filters, syncUrl, storageKey]);

  // Filtres liés : chaque liste ne propose que les valeurs encore présentes avec les AUTRES filtres
  const matches = (r: Row, skip?: string) => {
    const nq = norm(q);
    if (nq && !columns.some((c) => norm(r.cells[c.key]).includes(nq))) return false;
    for (const [k, v] of Object.entries(filters)) {
      if (!v || k === skip) continue;
      const col = columns.find((c) => c.key === k);
      const cell = String(r.cells[k] ?? "");
      if (col?.filter === "select" ? !cell.split(" · ").includes(v) : !norm(cell).includes(norm(v))) return false;
    }
    return true;
  };
  const options = useMemo(() => {
    const o: Record<string, string[]> = {};
    for (const c of columns) if (c.filter === "select") {
      const vals = new Set(rows.filter((r) => matches(r, c.key)).flatMap((r) => String(r.cells[c.key] ?? "").split(" · ")).filter(Boolean));
      if (filters[c.key]) vals.add(filters[c.key]);
      o[c.key] = Array.from(vals).sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
    }
    return o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns, rows, q, filters]);

  const shown = useMemo(() => {
    let out = rows.filter((r) => matches(r));
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      out = [...out].sort((a, b) => {
        const x = a.cells[sort.key], y = b.cells[sort.key];
        if (col?.type === "money") return (Number(x ?? 0) - Number(y ?? 0)) * sort.dir;
        return String(x ?? "").localeCompare(String(y ?? ""), "fr", { numeric: true }) * sort.dir;
      });
    }
    return out;
  }, [rows, columns, q, filters, sort]);

  const active = Object.values(filters).filter(Boolean).length;
  const cols = columns.filter((c) => !c.hidden);
  const fmt = (c: Column, v: Cell) => (v == null || v === "" ? "—" : c.type === "money" ? money(Number(v)) : c.type === "date" ? dateFr(String(v)) : String(v));

  function exportCsv() {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const lines = [columns.map((c) => esc(c.label)).join(";"),
      ...shown.map((r) => columns.map((c) => {
        const v = r.cells[c.key];
        return c.type === "money" ? String(Number(v ?? 0)).replace(".", ",") : esc(v == null ? "" : c.type === "date" ? dateFr(String(v)) : String(v));
      }).join(";"))];
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${exportName ?? "liste"}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const groupRows = groupBy ? (() => {
    const m = new Map<string, { n: number; sums: Record<string, number> }>();
    for (const r of shown) {
      const k = String(r.cells[groupBy.key] ?? "—");
      const g = m.get(k) ?? { n: 0, sums: {} };
      g.n++;
      for (const c of columns) if (c.sum) g.sums[c.key] = (g.sums[c.key] ?? 0) + Number(r.cells[c.key] ?? 0);
      m.set(k, g);
    }
    const last = groupBy.sortKey ?? columns.filter((c) => c.sum).at(-1)?.key;
    return Array.from(m.entries()).sort((a, b) => (last ? (b[1].sums[last] ?? 0) - (a[1].sums[last] ?? 0) : 0)).map(([k, g]) => ({
      id: k, cells: { [groupBy.key]: k, n: g.n, ...Object.fromEntries(Object.entries(g.sums).map(([c, v]) => [c, Math.round(v * 100) / 100])) },
    }));
  })() : null;

  return (
    <>
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Rechercher dans le tableau…", "قلّب فالجدول…")} aria-label={t("Rechercher dans le tableau", "قلّب فالجدول")} className="field h-11 ps-9" />
        </div>
        <button type="button" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters} className={`h-11 rounded-xl px-4 text-sm font-semibold ring-1 ${showFilters || active ? "bg-ink text-ivory ring-ink" : "bg-paper ring-line"}`}>
          {t("Filtres", "الفلاتر")}{active ? ` (${active})` : ""}
        </button>
        {exportName && <button type="button" onClick={exportCsv} className="flex h-11 items-center gap-2 rounded-xl bg-paper px-4 text-sm font-semibold ring-1 ring-line hover:bg-sand-50"><Download className="h-4 w-4" /> Excel</button>}
      </div>
      {/* filtersOpen : toujours visibles sur ordinateur ; sur téléphone, le bouton « Filtres » les ouvre */}
      {(showFilters || filtersOpen) && (
        <div className={`${showFilters ? "grid" : "hidden lg:grid"} gap-2 border-b border-line bg-sand-50 p-3 sm:grid-cols-2 lg:grid-cols-4`}>
          {columns.filter((c) => c.filter).map((c) => (
            <label key={c.key} className="block text-xs text-ink-500">{c.label}
              {c.filter === "select" ? (
                <select value={filters[c.key] ?? ""} onChange={(e) => setFilters({ ...filters, [c.key]: e.target.value })} className="field mt-0.5 h-10 text-base sm:text-sm">
                  <option value="">{t("Tous", "الكل")}</option>{options[c.key]?.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input value={filters[c.key] ?? ""} onChange={(e) => setFilters({ ...filters, [c.key]: e.target.value })} className="field mt-0.5 h-10 text-base sm:text-sm" />
              )}
            </label>
          ))}
          {active > 0 && <button type="button" onClick={() => setFilters({})} className="flex items-center gap-1 self-end text-sm font-semibold text-clay-700"><X className="h-4 w-4" /> {t("Effacer les filtres", "مسح الفلاتر")}</button>}
        </div>
      )}
      {/* Téléphone : une carte par ligne, lisible sans zoomer */}
      <div className="divide-y divide-line sm:hidden">
        {shown.length === 0 && <p className="px-3 py-10 text-center text-ink-400">{empty}</p>}
        {shown.map((r) => {
          const [first, ...rest] = cols;
          const title = fmt(first, r.cells[first.key]);
          return (
            <div key={r.id} className="p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                {r.href ? <Link href={r.href} className="font-semibold text-ink hover:underline">{title}</Link> : <span className="font-semibold">{title}</span>}
                {r.view && (r.viewExternal
                  ? <a href={r.view} target="_blank" rel="noreferrer" className="inline-flex h-tap w-tap items-center justify-center rounded-lg text-ink-400" aria-label="Voir le document"><Eye className="h-5 w-5" /></a>
                  : <Link href={r.view} className="inline-flex h-tap w-tap items-center justify-center rounded-lg text-ink-400" aria-label="Voir"><Eye className="h-5 w-5" /></Link>)}
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                {rest.filter((c) => r.cells[c.key] != null && r.cells[c.key] !== "").map((c) => (
                  <div key={c.key} className="contents">
                    <dt className="text-xs uppercase tracking-wide text-ink-400 pt-0.5">{c.label}</dt>
                    <dd className={`min-w-0 break-words ${c.type === "money" ? "num text-end font-semibold" : ""}`}>
                      {c.type === "badge"
                        ? <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[r.tones?.[c.key] ?? "neutral"] ?? TONES.neutral}`}>{String(r.cells[c.key])}</span>
                        : fmt(c, r.cells[c.key])}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
        {cols.some((c) => c.sum) && shown.length > 0 && (
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t-2 border-ink bg-sand-50 p-3 text-sm font-semibold">
            <div className="col-span-2">{t("Total", "المجموع")} ({shown.length})</div>
            {cols.filter((c) => c.sum).map((c) => (
              <div key={c.key} className="contents"><span className="text-xs uppercase text-ink-500 pt-0.5">{c.label}</span><span className="num text-end">{money(shown.reduce((a, r) => a + Number(r.cells[c.key] ?? 0), 0))}</span></div>
            ))}
          </div>
        )}
      </div>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-sand-50 text-left text-[11px] uppercase tracking-wider text-ink-500">
            <tr>
              {cols.map((c) => (
                <th key={c.key} className={`whitespace-nowrap px-3 py-2.5 ${c.type === "money" ? "text-end" : ""} ${c.className ?? ""}`}>
                  <button type="button" className="inline-flex items-center gap-1 uppercase" onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 }))}>
                    {c.label}{sort?.key === c.key && (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                </th>
              ))}
              <th className="w-12 px-3 py-2.5"><span className="sr-only">Voir</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.length === 0 && <tr><td colSpan={cols.length + 1} className="px-3 py-10 text-center text-ink-400">{empty}</td></tr>}
            {shown.map((r) => (
              <tr key={r.id} className="hover:bg-sand-50">
                {cols.map((c, i) => {
                  const v = r.cells[c.key];
                  const content = c.type === "badge" && v
                    ? <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[r.tones?.[c.key] ?? "neutral"] ?? TONES.neutral}`}>{String(v)}</span>
                    : fmt(c, v);
                  return (
                    <td key={c.key} className={`px-3 py-2.5 align-middle ${c.type === "money" ? "num whitespace-nowrap text-end" : c.type === "date" || i === 0 ? "whitespace-nowrap" : ""} ${i === 0 ? "font-semibold" : ""} ${c.className ?? ""}`}>
                      {r.href && i === 0 ? <Link href={r.href} className="hover:underline">{content}</Link> : content}
                    </td>
                  );
                })}
                <td className="px-3 py-1.5 text-end">
                  {r.view && (r.viewExternal
                    ? <a href={r.view} target="_blank" rel="noreferrer" className="inline-flex h-tap w-tap items-center justify-center rounded-lg text-ink-400 hover:bg-paper hover:text-brand-700" aria-label="Voir le document"><Eye className="h-5 w-5" /></a>
                    : <Link href={r.view} className="inline-flex h-tap w-tap items-center justify-center rounded-lg text-ink-400 hover:bg-paper hover:text-brand-700" aria-label="Voir"><Eye className="h-5 w-5" /></Link>)}
                </td>
              </tr>
            ))}
          </tbody>
          {cols.some((c) => c.sum) && shown.length > 0 && (
            <tfoot className="border-t-2 border-ink bg-sand-50 font-semibold">
              <tr>
                {cols.map((c, i) => (
                  <td key={c.key} className={`px-3 py-2.5 ${c.type === "money" ? "num whitespace-nowrap text-end" : ""}`}>
                    {i === 0 ? `${t("Total", "المجموع")} (${shown.length})` : c.sum ? money(shown.reduce((a, r) => a + Number(r.cells[c.key] ?? 0), 0)) : ""}
                  </td>
                ))}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
    {groupBy && groupRows && (
      <div className="mt-8">
        <h2 className="mb-2 font-display text-xl font-semibold">{groupBy.title}{active > 0 || q ? t(" (selon vos filtres)", " (حسب الفلاتر)") : ""}</h2>
        <DataTable lang={lang} exportName={exportName ? `${exportName}-totaux` : undefined} empty={t("Rien avec ces filtres.", "والو بهاد الفلاتر.")}
          columns={[{ ...(columns.find((c) => c.key === groupBy.key) ?? { key: groupBy.key, label: groupBy.key }), filter: "text", hidden: false }, { key: "n", label: t("Factures", "الفواتير") }, ...columns.filter((c) => c.sum).map((c) => ({ ...c, filter: false as const, hidden: false }))]}
          rows={groupRows} />
      </div>
    )}
    </>
  );
}
