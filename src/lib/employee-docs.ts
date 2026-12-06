import "server-only";
import { createAdminClient } from "./supabase/admin";

export const DOC_KINDS: Record<string, string> = { cin: "CIN", cnss: "Attestation CNSS", contrat: "Contrat", autre: "Document" };

/** Les documents d'un employé, avec un lien valable 1 heure. */
export async function listEmployeeDocs(employeeId: string) {
  try {
    const admin = createAdminClient();
    const { data } = await admin.storage.from("employee-docs").list(employeeId, { sortBy: { column: "created_at", order: "desc" } });
    const files = (data ?? []).filter((f) => f.name && !f.name.startsWith("."));
    if (!files.length) return [];
    const paths = files.map((f) => `${employeeId}/${f.name}`);
    const { data: signed } = await admin.storage.from("employee-docs").createSignedUrls(paths, 3600);
    return files.map((f, i) => ({
      name: f.name, kind: DOC_KINDS[f.name.split("-")[0]] ?? "Document", url: signed?.[i]?.signedUrl ?? null,
      date: (f.created_at ?? "").slice(0, 10),
    }));
  } catch {
    return [];
  }
}

/** Documents obligatoires pas encore envoyés par l'employé (CIN, CNSS, contrat). */
export async function missingEmployeeDocs(employeeId: string): Promise<string[]> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.storage.from("employee-docs").list(employeeId, { limit: 200 });
    if (error) return [];
    const have = new Set((data ?? []).map((f) => f.name.split("-")[0]));
    return ["cin", "contrat", "cnss"].filter((k) => !have.has(k)).map((k) => DOC_KINDS[k]);
  } catch {
    return [];
  }
}
