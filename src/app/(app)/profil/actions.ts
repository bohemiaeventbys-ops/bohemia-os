"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fail, str, type ActionResult } from "@/lib/action";

/** Dossier des documents d'un employé (contrat scanné…) : privé, lu seulement côté serveur. */
const DOCS_BUCKET = "employee-docs";

async function ensureBucket() {
  const admin = createAdminClient();
  const { data } = await admin.storage.getBucket(DOCS_BUCKET);
  if (!data) await admin.storage.createBucket(DOCS_BUCKET, { public: false, fileSizeLimit: 15 * 1024 * 1024 });
  return admin;
}

/** Changer son mot de passe (chacun pour soi). */
export async function changeMyPassword(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireSession();
  const p1 = str(fd, "password");
  const p2 = str(fd, "password2");
  if (!p1 || p1.length < 8) return { error: "Mot de passe : 8 caractères minimum." };
  if (p1 !== p2) return { error: "Les deux mots de passe ne sont pas pareils." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: p1 });
  if (error) return fail(error.message.includes("different") ? "Choisissez un mot de passe différent de l'ancien." : error);
  return { ok: "Mot de passe changé. Utilisez-le à la prochaine connexion." };
}

/** Mes coordonnées : chacun remplit sa propre fiche (et seulement la sienne). */
export async function saveMyInfo(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const me = s.employee.id;
  const cin = str(fd, "cin")?.toUpperCase().replace(/\s+/g, "") ?? null;
  if (cin && !/^[A-Z]{1,2}\d{3,7}$/.test(cin)) return { error: "CIN invalide (ex. BE123456)." };
  const admin = createAdminClient();
  const { error: e1 } = await admin.from("employees").update({ phone: str(fd, "phone"), hire_date: str(fd, "hire_date") }).eq("id", me);
  if (e1) return fail(e1);
  const { error: e2 } = await admin.from("employee_private").upsert({
    employee_id: me, cin, birth_date: str(fd, "birth_date"), address: str(fd, "address"),
    emergency_name: str(fd, "emergency_name"), emergency_phone: str(fd, "emergency_phone"),
    cnss_number: str(fd, "cnss_number"), bank_rib: str(fd, "bank_rib"),
  });
  if (e2) return fail(e2);
  revalidatePath("/profil");
  return { ok: "C'est enregistré. Merci !" };
}

/** Envoyer son contrat scanné (photo ou PDF). */
export async function uploadMyDoc(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choisissez une photo ou un PDF." };
  if (!(file.type.startsWith("image/") || file.type === "application/pdf")) return { error: "Photo ou PDF seulement." };
  if (file.size > 15 * 1024 * 1024) return { error: "Fichier trop lourd (15 Mo maximum)." };
  const kind = ["cin", "cnss", "contrat", "autre"].includes(str(fd, "kind") ?? "") ? str(fd, "kind")! : "autre";
  const ext = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const admin = await ensureBucket();
  const { error } = await admin.storage.from(DOCS_BUCKET).upload(`${s.employee.id}/${kind}-${Date.now()}.${ext}`, file, { contentType: file.type });
  if (error) return fail(error);
  revalidatePath("/profil");
  revalidatePath(`/equipe/${s.employee.id}`);
  return { ok: "Document envoyé." };
}
