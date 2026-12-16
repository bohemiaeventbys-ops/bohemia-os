import type { Session } from "./auth";
import type { Tone } from "./labels";
import { t, type Lang } from "./i18n";
import { COMPTA_PATHS, TEAM_PATHS } from "./hubs";

const COMPTA: NavItem = { key: "comptabilite", label: "Comptabilité et facturation", href: "/comptabilite", icon: "receipt", tone: "ink", short: "Compta", match: COMPTA_PATHS };

export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: string;
  phase?: number; // module prévu dans une phase ultérieure
  tone?: Tone;
  short?: string; // libellé court pour la barre du téléphone
  match?: string[]; // autres pages qui allument cette entrée (rubriques)
  group?: string; // titre du groupe dans le menu latéral (ordinateur)
}


export const UPCOMING: Record<string, { label: string; phase: number; icon: string; summary: string; features: string[] }> = {
  commissions: { label: "Commissions", phase: 6, icon: "award", summary: "Commissions de performance configurables, contrôlées par la direction.", features: ["Règles : type, montant, critères, période", "Statuts : en attente → payée", "Tableau mensuel", "Aucune pénalité automatique"] },
  rapports: { label: "Rapports", phase: 6, icon: "chart", summary: "Rapports employés, événements, stock, véhicules et production, exports Excel/PDF.", features: ["Présences, retards, taux de réalisation", "Budgets et dépenses par événement", "Stock et pertes", "Exports Excel et PDF"] },
};

/** Une page d'une rubrique (onglets en haut de la rubrique). */
export interface SubItem { label: string; ar: string; href: string; match?: string[] }

/**
 * Les 9 rubriques : Accueil, Événements, Clients, Stock, Équipe, Véhicules, Comptabilité et facturation, Documents, Paramètres.
 * Chaque rubrique et chaque page n'apparaît que si la personne y a droit (les pages gardent aussi leurs propres contrôles).
 */
export function buildRubriques(s: Session): (NavItem & { children: SubItem[]; ar: string })[] {
  const fin = s.can("finance.view");
  const managerish = s.isAdmin || s.managedDepartmentIds.length > 0;
  const stockAccess = s.can("stock.move") || s.can("stock.manage") || !s.simple;
  const eventsAccess = !s.simple || s.can("design.manage") || s.can("events.manage") || s.can("stock.move") || s.can("stock.manage");
  const teamLead = managerish || s.can("attendance.view_all");
  const R: (NavItem & { children: SubItem[]; ar: string })[] = [];
  const sub = (label: string, ar: string, href: string, match?: string[]): SubItem => ({ label, ar, href, match });

  R.push({ key: "accueil", label: "Accueil", ar: "الرئيسية", href: "/semaine", icon: "layout", tone: "ink", short: "Accueil", match: ["/ma-journee", "/tableau-de-bord"],
    children: [sub("Accueil", "الرئيسية", "/semaine"), sub("Ma journée", "نهاري", "/ma-journee"), ...(s.can("dashboard.direction") || managerish ? [sub("Tableau de bord", "لوحة القيادة", "/tableau-de-bord")] : [])] });

  R.push({ key: "evenements", label: "Événements", ar: "الأحداث", href: eventsAccess ? "/evenements" : "/terrain", icon: "sparkles", tone: "rose", short: "Événements",
    match: ["/evenements", "/calendrier", "/commandes-site", "/terrain"],
    children: [
      ...(eventsAccess ? [sub("Liste", "اللائحة", "/evenements", ["/evenements/"]), { ...sub("Planning semaine", "تخطيط الأسبوع", "/evenements?vue=planning") }, sub("Calendrier", "اليومية", "/calendrier")] : []),
      sub(eventsAccess ? "Terrain" : "Mes missions", "الميدان", "/terrain"),
      ...(fin || s.can("quotes.make") || s.can("events.manage") ? [sub("Commandes du site", "طلبات الموقع", "/commandes-site")] : []),
    ] });

  if (s.can("clients.manage") || s.can("events.manage") || fin || s.can("quotes.make"))
    R.push({ key: "clients", label: "Clients", ar: "الزبناء", href: "/clients", icon: "contact", tone: "rose", short: "Clients", match: ["/appels", "/newsletters"],
      children: [sub("Clients", "الزبناء", "/clients", ["/clients/"]), sub("Appels et rappels", "المكالمات", "/appels", ["/appels/"]),
        ...(fin || s.can("newsletter.edit") || s.can("newsletter.approve") ? [sub("Newsletters", "النشرات", "/newsletters", ["/newsletters/"])] : [])] });

  R.push({ key: "stock", label: "Stock", ar: "المخزن", href: stockAccess ? "/stock" : "/stock", icon: "warehouse", tone: "ochre", short: "Stock", match: ["/magasin", "/fournisseurs", "/figurines"],
    children: [
      sub("Articles", "السلعة", "/stock", ["/stock/"]),
      ...(s.can("stock.move") || s.can("stock.manage") ? [sub("Étiquettes", "الملصقات", "/stock/etiquettes")] : []),
      ...(s.can("stock.move") || s.can("stock.manage") || !s.simple ? [sub("Magasin", "المخزن", "/magasin")] : []),
      ...(!s.simple || s.can("suppliers.manage") || s.can("purchases.manage") ? [sub("Fournisseurs", "الموردين", "/fournisseurs")] : []),
    ] });

  R.push({ key: "equipe", label: "Équipe", ar: "الفريق", href: "/equipe-pointage", icon: "users", tone: "teal", short: "Équipe", match: TEAM_PATHS.concat(["/taches", "/conges"]),
    children: [
      sub(teamLead ? "Pointage" : "Mon pointage", "الحضور", "/equipe-pointage", ["/pointage"]),
      sub(managerish ? "Tâches" : "Mes tâches", "المهام", "/taches"),
      sub(s.can("leaves.manage") || s.isAdmin ? "Congés et absences" : "Mes congés", "العطل", "/conges"),
      ...(s.can("employees.view") || s.can("employees.manage") || teamLead ? [sub("Membres", "الأعضاء", "/equipe")] : []),
      ...(fin ? [sub("Paie", "الأجور", "/paie")] : []),
    ] });

  R.push({ key: "vehicules", label: "Véhicules", ar: "السيارات", href: s.can("vehicles.manage") || fin ? "/vehicules" : "/vehicule", icon: "truck", tone: "teal", short: "Véhicules", match: ["/vehicule"],
    children: [...(s.can("vehicles.manage") || fin ? [sub("Parc", "السيارات", "/vehicules", ["/vehicules/"])] : []), sub("Prendre / déposer", "خذ / رجع", "/vehicule")] });

  R.push({ ...COMPTA, ar: "المحاسبة والفواتير", children: [] });

  R.push({ key: "documents", label: "Documents", ar: "الوثائق", href: "/fichiers", icon: "folder", tone: "plum", short: "Documents", match: ["/demandes"],
    children: [sub("Fichiers", "الملفات", "/fichiers"), sub(fin ? "Demandes et attestations" : "Mes bulletins et attestations", "الطلبات", "/demandes")] });

  if (s.can("settings.manage") || s.can("audit.view"))
    R.push({ key: "parametres", label: "Paramètres", ar: "الإعدادات", href: "/parametres", icon: "settings", tone: "neutral", short: "Réglages", children: [] });
  return R;
}

export function buildNav(s: Session, lang: Lang = "fr") {
  const ar = lang === "ar";
  const rub = buildRubriques(s).map((r) => ({ ...r, label: ar ? r.ar : r.label, short: ar ? r.ar : r.short, children: r.children.map((c) => ({ ...c, label: ar ? c.ar : c.label })) }));
  const upcoming: NavItem[] = [];
  const bottom: NavItem[] = [
    { key: "profil", label: t(lang, "nav.profil"), href: "/profil", icon: "users", tone: "rose" },
    { key: "notifications", label: t(lang, "nav.notifications"), href: "/notifications", icon: "bell", tone: "clay" },
  ];
  return { main: rub as NavItem[], rubriques: rub, upcoming, bottom };
}
