import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import type { Employee } from "./types";

export interface Session {
  userId: string;
  email: string | null;
  employee: Employee;
  isAdmin: boolean;
  perms: Set<string>;
  managedDepartmentIds: string[];
  /** Employé de base : menu court, pages allégées (rien à gérer, rien à saisir de compliqué). */
  simple: boolean;
  can: (perm: string) => boolean;
}

/** Session courante (employé lié + permissions effectives). Mise en cache par requête. */
export const getSession = cache(async (): Promise<Session | null> => {
  const supabase = await createClient();
  // Le middleware vient de vérifier l'utilisateur auprès de Supabase : ici on relit simplement le cookie
  // (un aller-retour de moins à chaque page ; la base vérifie de toute façon le jeton à chaque lecture).
  const { data: { session: auth } } = await supabase.auth.getSession();
  const user = auth?.user;
  if (!user) return null;

  // Tout en un seul aller-retour vers la base (avant : 2 à la suite, à chaque page).
  type Row = Employee & { employee_permissions: { permission: string; granted: boolean }[] | null; department_managers: { department_id: string }[] | null };
  const [{ data: row }, { data: allRolePerms }, owners] = await Promise.all([
    supabase.from("employees").select("*, employee_permissions(permission, granted), department_managers(department_id)")
      .eq("user_id", user.id).eq("status", "actif").maybeSingle<Row>(),
    supabase.from("role_permissions").select("role, permission"),
    supabase.from("finance_owner").select("employee_id"),
  ]);
  if (!row) return null;
  const { employee_permissions: overrides, department_managers: managed, ...employee } = row;
  const rolePerms = (allRolePerms ?? []).filter((r) => r.role === employee.role);

  const perms = new Set<string>((rolePerms ?? []).map((r) => r.permission as string));
  for (const o of overrides ?? []) {
    if (o.granted) perms.add(o.permission as string);
    else perms.delete(o.permission as string);
  }
  const isAdmin = employee.role === "admin";
  // Tous les chiffres : la propriétaire seule (si la mise à jour SQL est installée ; sinon comme avant)
  const ownerReady = !owners.error;
  const isOwner = ownerReady ? (owners.data ?? []).some((o) => o.employee_id === employee.id) : isAdmin || perms.has("finance.view");
  const managedIds = (managed ?? []).map((m) => m.department_id as string);
  const MANAGE = ["events.manage", "quotes.make", "clients.manage", "employees.view", "employees.manage", "purchases.validate", "settings.manage", "tasks.create", "tasks.view_all", "dashboard.direction"];
  const simple = !isAdmin && employee.role === "employee" && managedIds.length === 0 && !isOwner && !MANAGE.some((p) => perms.has(p));
  return {
    userId: user.id,
    email: user.email ?? null,
    employee,
    isAdmin,
    perms,
    managedDepartmentIds: managedIds,
    simple,
    can: (p: string) => (p === "finance.view" ? isOwner : isAdmin || perms.has(p)),
  };
});

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/connexion?erreur=compte");
  return s;
}

/** Exige une permission ; sinon renvoie vers « Ma journée ». */
export async function requirePerm(perm: string | string[]): Promise<Session> {
  const s = await requireSession();
  const list = Array.isArray(perm) ? perm : [perm];
  if (!list.some((p) => s.can(p))) redirect("/semaine?acces=refuse");
  return s;
}

/** Responsable (d'au moins un département) ou direction */
export function isManagerish(s: Session) {
  return s.isAdmin || s.managedDepartmentIds.length > 0 || s.can("tasks.view_all");
}
