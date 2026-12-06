"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { str, type ActionResult } from "@/lib/action";

export async function subscribe(_: ActionResult, fd: FormData): Promise<ActionResult> {
  if (str(fd, "website")) return { ok: "Merci !" }; // robot
  const email = str(fd, "email")?.toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return { error: "Adresse e-mail invalide." };
  if (fd.get("consent") !== "on") return { error: "Cochez la case d'accord pour vous inscrire." };
  const brands = ["events", "birthdays"].filter((b) => fd.get(`brand_${b}`) === "on");
  const admin = createAdminClient();
  const { data: existing } = await admin.from("newsletter_contacts").select("id").ilike("email", email).maybeSingle();
  if (existing) {
    // Réinscription volontaire : nouvel accord daté
    await admin.from("newsletter_contacts").update({ unsubscribed_at: null, consent_at: new Date().toISOString(), consent_source: "Formulaire en ligne" }).eq("id", existing.id);
    return { ok: "Merci ! Votre inscription est confirmée." };
  }
  const { error } = await admin.from("newsletter_contacts").insert({
    email, first_name: str(fd, "first_name")?.slice(0, 60), city: str(fd, "city")?.slice(0, 60), brands: brands.length ? brands : ["events", "birthdays"],
    consent_at: new Date().toISOString(), consent_source: "Formulaire en ligne", created_by: null,
  });
  if (error) return { error: "Inscription impossible pour le moment." };
  return { ok: "Merci ! Votre inscription est confirmée." };
}
