"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, str, type ActionResult } from "@/lib/action";

/** Nombre en cm : « 1,20 m » ou « 120 » → 120. Vide → null ; illisible → NaN. */
function cm(v: string | null) {
  if (!v) return null;
  const t = v.toLowerCase().replace(",", ".").replace(/\s/g, "");
  const m = t.match(/^(\d+(?:\.\d+)?)(cm|m)?$/);
  if (!m) return NaN;
  const n = Number(m[1]) * (m[2] === "m" ? 100 : 1);
  return Math.round(n * 10) / 10;
}

/** Enregistre les mesures d'un article (largeur, hauteur, profondeur / épaisseur). Ne touche à rien d'autre. */
export async function saveMeasures(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  if (!(s.can("stock.manage") || s.can("stock.move") || s.can("events.manage"))) {
    return { error: "Réservé au dépôt et à la direction." };
  }
  const id = str(fd, "id");
  if (!id) return { error: "Article introuvable." };
  const w = cm(str(fd, "w")), h = cm(str(fd, "h")), d = cm(str(fd, "d"));
  if ([w, h, d].some((n) => Number.isNaN(n))) return { error: "Écrivez seulement des chiffres, en cm (ex. 120)." };
  if (w == null && h == null && d == null) return { error: "Remplissez au moins une mesure." };

  const fmt = (n: number) => String(n).replace(".", ",");
  let dims: string;
  if (w != null && h != null) {
    dims = d != null
      ? `${fmt(w)} × ${fmt(h)} × ${fmt(d)} cm (largeur × hauteur × profondeur)`
      : `${fmt(w)} × ${fmt(h)} cm (largeur × hauteur)`;
  } else {
    dims = [w != null && `largeur ${fmt(w)} cm`, h != null && `hauteur ${fmt(h)} cm`, d != null && `profondeur ${fmt(d)} cm`]
      .filter(Boolean).join(" · ");
  }

  const admin = createAdminClient();
  const { error } = await admin.from("stock_items").update({ dimensions: dims }).eq("id", id);
  if (error) return fail(error);
  revalidatePath("/stock/mesures");
  revalidatePath(`/stock/${id}`);
  return { ok: `Enregistré : ${dims}` };
}
