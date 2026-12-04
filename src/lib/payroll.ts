export interface PayCalc {
  gross: number; cnss: number; amo: number; frais_pro: number; net_taxable: number; ir: number; non_taxable: number; deductions: number; net: number;
  employer_cnss: number; employer_af: number; employer_tfp: number; employer_amo: number; employer_total: number;
  base_paid?: number; arrondi?: number; net_paid?: number; charges_salariales?: number; total_brut?: number;
}
export interface PayInfo { first_name?: string; last_name?: string; job_title?: string | null; hire_date?: string | null; cin?: string | null; cnss_number?: string | null; rib?: string | null; contract?: string | null; address?: string | null; matricule?: string }
export interface Payslip {
  id: string; employee_id: string; period: string; base_gross: number; bonus: number; overtime: number; non_taxable: number; deductions: number;
  days_worked: number; dependents: number; cnss_on: boolean; calc: PayCalc; info: PayInfo; note: string | null; net_target?: number | null; status: "brouillon" | "publie";
  published_at: string | null; created_at: string;
  transport: number; panier: number; seniority: number; seniority_pct: number; hours: number;
}
export interface EmployeePayroll { employee_id: string; base_gross: number; dependents: number; cnss: boolean; transport: number; panier: number; net_target: number | null }
export interface EmployeeRequest {
  id: string; employee_id: string; kind: "attestation_travail" | "attestation_salaire"; note: string | null; status: "en_attente" | "prete" | "refusee";
  doc: Record<string, string | number | null>; created_at: string; done_at: string | null;
}
export const REQUEST_KIND: Record<EmployeeRequest["kind"], string> = { attestation_travail: "Attestation de travail", attestation_salaire: "Attestation de salaire" };
export const REQUEST_STATUS: Record<EmployeeRequest["status"], { label: string; tone: "ochre" | "sage" | "clay" }> = {
  en_attente: { label: "En attente", tone: "ochre" }, prete: { label: "Prête", tone: "sage" }, refusee: { label: "Refusée", tone: "clay" },
};
const fmt = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dh = (n: number | string | null | undefined) => (n == null || n === "" ? "—" : `${fmt.format(Number(n))} DH`);
export const monthLabel = (iso: string) => new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
