"use server";

import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, type ActionResult } from "@/lib/action";

const NONE = "00000000-0000-0000-0000-000000000000";

/** Effacer les essais : la propriétaire seule. Les événements cochés sont gardés. */
export async function cleanTestData(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requirePerm("finance.view");
  if (fd.get("confirme") !== "1") return { error: "Cochez « Je confirme » en bas." };
  const keep = fd.getAll("garder").map(String).filter((v) => /^[0-9a-f-]{36}$/.test(v));
  const admin = createAdminClient();
  const done: string[] = [];

  if (fd.get("evenements") === "1") {
    let q = admin.from("events").delete({ count: "exact" });
    q = keep.length ? q.not("id", "in", `(${keep.join(",")})`) : q.neq("id", NONE);
    const { error, count } = await q;
    if (error) return fail(error);
    done.push(`${count ?? 0} événement(s)`);
  }
  if (fd.get("taches") === "1") {
    const { error, count } = await admin.from("tasks").delete({ count: "exact" }).neq("id", NONE);
    if (error) return fail(error);
    await admin.from("recurring_tasks").delete().neq("id", NONE);
    await admin.from("notifications").delete().neq("id", NONE);
    done.push(`${count ?? 0} tâche(s)`);
  }
  if (fd.get("agenda") === "1") {
    const { error, count } = await admin.from("agenda_entries").delete({ count: "exact" }).neq("id", NONE);
    if (error) return fail(error);
    done.push(`${count ?? 0} rendez-vous d'agenda`);
  }
  revalidatePath("/", "layout");
  return { ok: done.length ? `Effacé : ${done.join(", ")}.` : "Rien n'était coché." };
}
