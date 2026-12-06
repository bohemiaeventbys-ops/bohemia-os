"use client";

/**
 * File d'attente du terrain, gardée sur le téléphone (IndexedDB) : scans, pointages sur place,
 * cases de checklist, photos. Chaque action a un identifiant unique créé ici : le serveur
 * l'enregistre une seule fois, même si elle est renvoyée plusieurs fois (coupure réseau).
 */
import { createStore, del, entries, get, set } from "idb-keyval";

export type OpType = "scan" | "punch" | "photo" | "check";
export type OpStatus = "attente" | "envoi" | "ok" | "erreur" | "refuse" | "conflit";
export interface Op {
  uid: string;
  type: OpType;
  event_id: string;
  payload: Record<string, unknown>;
  blob?: Blob | null;
  label: string;
  status: OpStatus;
  message?: string | null;
  created_at: string;
  tries: number;
  employee_id: string;
}

const store = () => createStore("bohemia-terrain-ops", "ops");
const meta = () => createStore("bohemia-terrain-meta", "meta");

export const newUid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export async function listOps(): Promise<Op[]> {
  const all = (await entries<string, Op>(store())).map(([, v]) => v);
  return all.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
}

export async function enqueue(op: Omit<Op, "uid" | "status" | "created_at" | "tries"> & { uid?: string }): Promise<Op> {
  const full: Op = { ...op, uid: op.uid ?? newUid(), status: "attente", created_at: new Date().toISOString(), tries: 0 };
  await set(full.uid, full, store());
  notify();
  return full;
}

export async function removeOp(uid: string) {
  await del(uid, store());
  notify();
}

export async function getMeta<T>(k: string): Promise<T | undefined> { return get<T>(k, meta()); }
export async function setMeta(k: string, v: unknown) { await set(k, v, meta()); notify(); }

let flushing = false;
/** Envoie ce qui attend, une action à la fois, dans l'ordre. Rend le nombre d'actions encore en attente. */
export async function flush(): Promise<number> {
  if (flushing || typeof navigator !== "undefined" && !navigator.onLine) return (await listOps()).filter((o) => o.status === "attente" || o.status === "erreur").length;
  flushing = true;
  try {
    for (const op of await listOps()) {
      if (op.status !== "attente" && op.status !== "erreur") continue;
      await set(op.uid, { ...op, status: "envoi" }, store());
      notify();
      const fd = new FormData();
      const { blob, ...rest } = op;
      fd.set("op", JSON.stringify(rest));
      if (blob) fd.set("file", blob, `${op.uid}.jpg`);
      let next: Op;
      try {
        const r = await fetch("/api/terrain/sync", { method: "POST", body: fd, credentials: "same-origin" });
        if (r.status === 401 || r.redirected) { next = { ...op, status: "erreur", tries: op.tries + 1, message: "Reconnectez-vous à l'application pour envoyer." }; }
        else {
          const j = (await r.json().catch(() => null)) as { ok?: boolean; status?: string; error?: string } | null;
          if (j?.ok) next = { ...op, status: "ok", blob: null, message: j.status === "deja_recu" ? "Déjà reçu (pas de doublon)" : null };
          else if (j?.status === "conflit") next = { ...op, status: "conflit", message: j.error ?? "Conflit" };
          else if (r.status >= 500 || !j) next = { ...op, status: "erreur", tries: op.tries + 1, message: "Erreur du serveur, réessayez." };
          else next = { ...op, status: "refuse", message: j.error ?? "Refusé" };
        }
      } catch {
        next = { ...op, status: "erreur", tries: op.tries + 1, message: "Pas de réseau : nouvel essai automatique." };
      }
      await set(op.uid, next, store());
      notify();
    }
    await setMeta("last_sync", new Date().toISOString());
    // Les actions réussies depuis plus de 2 jours sont retirées de la liste
    const old = Date.now() - 2 * 86400000;
    for (const o of await listOps()) if (o.status === "ok" && Date.parse(o.created_at) < old) await del(o.uid, store());
  } finally {
    flushing = false;
  }
  return (await listOps()).filter((o) => o.status === "attente" || o.status === "erreur").length;
}

/** Remet une action en attente (bouton « Réessayer » ou « Garder ma version »). */
export async function retry(uid: string, force = false) {
  const op = await get<Op>(uid, store());
  if (!op) return;
  await set(uid, { ...op, status: "attente", message: null, payload: force ? { ...op.payload, force: true } : op.payload }, store());
  notify();
  await flush();
}

const listeners = new Set<() => void>();
export function onQueueChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
function notify() { for (const l of listeners) l(); }
