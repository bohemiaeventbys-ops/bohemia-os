import type { Session } from "./auth";
import type { Tone } from "./labels";

/** Rubriques qui regroupent des pages existantes. Chaque case s'affiche selon les droits de la personne (les pages gardent leurs propres contrôles). */
export interface HubTile { key: string; label: string; hint: string; href: string; emoji: string; tone: Tone; show: (s: Session) => boolean }

const fin = (s: Session) => s.can("finance.view");
const team = (s: Session) => s.isAdmin || s.managedDepartmentIds.length > 0 || s.can("attendance.view_all");

export const COMPTA_TILES: HubTile[] = [
  { key: "devis", label: "Devis", hint: "Créer, envoyer, suivre", href: "/devis", emoji: "📝", tone: "rose", show: (s) => fin(s) || s.can("quotes.make") },
  { key: "factures", label: "Facturation", hint: "Factures clients", href: "/devis?vue=factures", emoji: "🧾", tone: "plum", show: fin },
  { key: "encaisser", label: "À encaisser", hint: "Ce qui reste à payer", href: "/devis?vue=encaisser", emoji: "💰", tone: "sage", show: fin },
  { key: "ventes-anniversaires", label: "Ventes anniversaires", hint: "Devis, payé, reliquat", href: "/ventes-anniversaires", emoji: "🎂", tone: "rose", show: fin },
  { key: "caisse", label: "Caisse", hint: "Espèces et bons", href: "/caisse", emoji: "💵", tone: "teal", show: fin },
  { key: "banque", label: "Banque", hint: "Relevés bancaires et espèces", href: "/banque", emoji: "🏦", tone: "mist", show: fin },
  { key: "rapprochement", label: "Rapprochement bancaire", hint: "Relier les opérations aux factures", href: "/banque/rapprochement", emoji: "🔗", tone: "mist", show: fin },
  { key: "depenses", label: "Dépenses et justificatifs", hint: "Mes achats, tickets en photo", href: "/depenses", emoji: "🧾", tone: "teal", show: () => true },
  { key: "factures-a-reclamer", label: "Factures fournisseurs à réclamer", hint: "À demander puis « Facture reçue »", href: "/depenses?vue=factures", emoji: "📮", tone: "clay", show: () => true },
  { key: "achats", label: "Demandes d'achat", hint: "Demander, valider, commander, recevoir", href: "/achats", emoji: "🛒", tone: "plum", show: () => true },
  { key: "virements-recus", label: "Virements reçus à facturer", hint: "Préparer les factures de vente, TVA", href: "/virements-recus", emoji: "📥", tone: "sage", show: fin },
  { key: "factures-achat", label: "Factures d'achat", hint: "Tableau, filtres, total par fournisseur", href: "/factures-achat", emoji: "📒", tone: "plum", show: (s) => fin(s) || s.can("invoices.missing") },
  { key: "factures-vente", label: "Factures de vente", hint: "Factures clients", href: "/devis?vue=factures", emoji: "🧾", tone: "plum", show: (s) => !fin(s) && s.can("invoices.missing") },
  { key: "tva", label: "TVA", hint: "Collectée et payée", href: "/tva", emoji: "📊", tone: "ochre", show: fin },
];

export const TEAM_TILES: HubTile[] = [
  { key: "pointage", label: "Pointage", hint: "Qui est là aujourd'hui", href: "/pointage", emoji: "⏱️", tone: "teal", show: team },
  { key: "mon-pointage", label: "Mon pointage", hint: "Mes arrivées et départs", href: "/pointage", emoji: "⏱️", tone: "teal", show: (s) => !team(s) },
  { key: "heures", label: "Heures travaillées et heures sup.", hint: "Par jour, semaine ou mois", href: "/pointage?vue=historique", emoji: "📈", tone: "sage", show: () => true },
  { key: "corrections", label: "Corrections d'heures", hint: "Historique des corrections", href: "/pointage?vue=corrections", emoji: "✏️", tone: "ochre", show: team },
  { key: "equipe", label: "Membres de l'équipe", hint: "Fiches, horaires, accès", href: "/equipe", emoji: "👥", tone: "plum", show: (s) => s.can("employees.view") || s.can("employees.manage") || team(s) },
  { key: "paie", label: "Paie", hint: "Bulletins du mois", href: "/paie", emoji: "💶", tone: "rose", show: fin },
  { key: "salaires", label: "Salaires", hint: "Saisir les nets", href: "/paie/salaires", emoji: "✍️", tone: "mist", show: fin },
  { key: "demandes", label: "Mes bulletins et attestations", hint: "Documents publiés pour moi", href: "/demandes", emoji: "📄", tone: "sand", show: (s) => !fin(s) },
];

/** Pages rangées dans chaque rubrique (pour allumer la bonne entrée du menu). */
export const COMPTA_PATHS = ["/comptabilite", "/devis", "/factures", "/ventes-anniversaires", "/caisse", "/banque", "/achats", "/depenses", "/factures-achat", "/factures-manquantes", "/virements-recus", "/tva", "/formules", "/contrats"];
export const TEAM_PATHS = ["/equipe-pointage", "/equipe", "/pointage", "/paie"];
