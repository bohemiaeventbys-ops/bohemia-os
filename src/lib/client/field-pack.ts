"use client";

/** Dossiers téléchargés pour le terrain (IndexedDB) : fiche, matériel, design, photos, PDF autorisés. */
import { clear, createStore, get, keys, set } from "idb-keyval";

export interface PackEvent {
  id: string; name: string; event_type: string; event_date: string; address: string | null;
  times: { label: string; at: string | null }[];
  access_notes: string | null; site_contact_name: string | null; site_contact_phone: string | null; client_phone: string | null;
  team: { name: string; role: string }[];
  materials: { line_id: string; item_id: string; name: string; ref_code: string; photo: string | null; track_units: boolean; status: string; reserved: number; loaded: number; back_ok: number; back_damaged: number; missing: number; available: number }[];
  checklist: { id: string; label: string; done: boolean; updated_at: string }[];
  design: { key: string; title: string; pdf: boolean }[];
  photos: { key: string }[];
  docs: { key: string; label: string }[];
  punches: { kind: string; at: string }[];
}
export interface Pack {
  employee_id: string; employee_name: string; generated_at: string; expires_at: string;
  can_scan: boolean; events: PackEvent[]; assets: { key: string; url: string }[];
}

const packStore = () => createStore("bohemia-terrain-pack", "pack");
const blobStore = () => createStore("bohemia-terrain-blobs", "blobs");

export async function loadPack(): Promise<Pack | null> {
  const p = await get<Pack>("pack", packStore());
  if (!p) return null;
  if (Date.parse(p.expires_at) < Date.now()) { await wipePack(); return null; } // copie expirée : effacée
  return p;
}
export async function savePack(p: Pack) { await set("pack", p, packStore()); }
export async function wipePack() { await clear(packStore()); await clear(blobStore()); }
export async function getBlob(key: string) { return get<Blob>(key, blobStore()); }
export async function blobKeys() { return (await keys(blobStore())) as string[]; }

/** Télécharge la liste autorisée puis chaque fichier. onStep(n, total) pour la barre de progression. */
export async function downloadPack(onStep: (n: number, total: number) => void): Promise<Pack> {
  const r = await fetch("/api/terrain/pack", { credentials: "same-origin", cache: "no-store" });
  if (!r.ok || r.redirected) throw new Error(r.status === 401 || r.redirected ? "Connectez-vous d'abord." : "Téléchargement impossible.");
  const pack = (await r.json()) as Pack;
  const old = await get<Pack>("pack", packStore());
  if (old && old.employee_id !== pack.employee_id) await wipePack(); // autre personne sur ce téléphone
  await clear(blobStore());
  let n = 0;
  for (const a of pack.assets) {
    try {
      const f = await fetch(a.url, { credentials: "same-origin" });
      if (f.ok) await set(a.key, await f.blob(), blobStore());
    } catch { /* fichier manquant : signalé dans l'écran */ }
    onStep(++n, pack.assets.length);
  }
  // L'écran hors connexion et ses fichiers sont gardés par le téléphone
  try { const c = await caches.open("bohemia-terrain-v1"); await c.add("/hors-ligne"); } catch { /* pas de cache */ }
  await savePack({ ...pack, assets: [] });
  return pack;
}

/** Au retour du réseau : on revérifie les droits ; ce qui n'est plus autorisé est effacé. */
export async function revalidatePack(): Promise<{ removed: number; wrongUser: boolean } | null> {
  const p = await get<Pack>("pack", packStore());
  if (!p) return null;
  try {
    const r = await fetch(`/api/terrain/check?ids=${p.events.map((e) => e.id).join(",")}`, { credentials: "same-origin", cache: "no-store" });
    if (r.status === 401 || r.redirected) return null;
    const j = (await r.json()) as { employee_id: string; allowed: string[]; can_docs: boolean };
    if (j.employee_id !== p.employee_id) { await wipePack(); return { removed: p.events.length, wrongUser: true }; }
    const keep = p.events.filter((e) => j.allowed.includes(e.id)).map((e) => (j.can_docs ? e : { ...e, docs: [] }));
    await savePack({ ...p, events: keep });
    return { removed: p.events.length - keep.length, wrongUser: false };
  } catch {
    return null;
  }
}
