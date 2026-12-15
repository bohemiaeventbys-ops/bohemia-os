import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCircle, AlertTriangle, Copy, Truck, ShoppingCart, Camera, CheckCircle2, PackageCheck, CalendarClock, Calculator, FileText, Hammer, Lock, PackagePlus, Pencil, Plus, Sparkles, Warehouse } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, toneBg } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";
import { buttonClass } from "@/components/ui/button";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { generateEventTasks } from "../../parametres/taches-auto/actions";
import { requireSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";
import { diffDays, formatDate, formatDateTime, formatDayLong, todayISO } from "@/lib/dates";
import { formatMAD } from "@/lib/format";
import { DONE_STATUSES, EVENT_TYPE, type Tone } from "@/lib/labels";
import { ACTIVITY, activityOf, loadFlows, phaseOf, type FlowState } from "@/lib/event-flow";
import { cn } from "@/lib/cn";
import { LegacyHash } from "./legacy-hash";
import { PurchasesCard } from "./purchases-card";
import { sortTasks } from "@/lib/tasks";
import { eventCalc } from "@/lib/calc";
import { PROOF_BUCKET } from "@/lib/clients";
import { LINE_STATUS, STOCK_BUCKET, type EventItem, type StockItem } from "@/lib/stock";
import type { Employee, EventRow, Task } from "@/lib/types";
import { TaskTable } from "../../taches/task-row";
import { duplicateEvent, saveGuests } from "../actions";
import { ServicesCard } from "./services-card";
import { ActivitiesCard } from "./activities-card";
import { ExtrasCard } from "./extras-card";
import { PrintCard } from "./impression/print-card";
import { EventAlerts } from "./event-alerts";
import { FormulaBox } from "./formula-box";
import { FinanceDocsCard } from "./finance-docs-card";
import { CollabSection } from "./collab/collab-section";
import { ClientDocsCard } from "./client-docs-card";
import { MaterialsCard } from "./materials-card";
import { TeamCard } from "./team-card";
import { InstallCard } from "./install-card";
import { RemoveLineButton } from "./remove-line";
import { loadSheetLock } from "@/lib/sheet-lock";
import { ClientFollowCard } from "./client-follow-card";
import { ScanCard } from "./scan-card";
import { eventStage } from "@/lib/event-stage";
import { DesignUpload } from "./design-upload";
import { DesignSections } from "./design-sections";
import { DesignValidations, Inspirations, RemoveDesignButton, Zoomable } from "./event-widgets";
import { PrintChoice } from "@/components/print-choice";
import { designGroups, designState, isPdf, type Proof } from "@/lib/design";
import { fullName } from "@/lib/format";

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ reserve?: string; section?: string; nouveau?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireSession();
  const supabase = await createClient();
  const { data: e } = await supabase.from("events").select("*").eq("id", id).maybeSingle<EventRow>();
  if (!e) notFound();
  const canEdit = s.can("events.manage");
  const canDesign = canEdit || s.can("design.manage");
  const canMove = canEdit || s.can("stock.move") || s.can("stock.manage");
  const showMoney = s.can("finance.view");
  const canFollow = showMoney || s.can("quotes.make") || s.can("clients.manage") || canEdit;

  const [{ data: staff }, { data: taskData }, { data: lineData }, { data: proofData }, { data: inspData }, { data: missing }] = await Promise.all([
    supabase.from("employees").select("*").eq("status", "actif").order("first_name"),
    supabase.from("tasks").select("*").eq("event_id", id),
    supabase.from("event_items").select("*").eq("event_id", id).order("created_at"),
    supabase.from("design_proofs").select("*").eq("event_id", id).neq("status", "annule").order("created_at", { ascending: false }),
    supabase.from("event_inspirations").select("id, file_path, is_cover").eq("event_id", id).order("created_at"),
    supabase.from("field_docs").select("item_id").eq("event_id", id).eq("kind", "manque"),
  ]);
  const people = (staff ?? []) as Employee[];
  const [{ data: canField }, { data: instDocs }] = await Promise.all([
    supabase.rpc("can_field", { p_event: id }),
    supabase.from("field_docs").select("id, file_path, created_by").eq("event_id", id).eq("kind", "photo_installation").order("created_at"),
  ]);
  const instUrls = await signedUrls(supabase, "field-docs", (instDocs ?? []).map((d) => d.file_path as string | null));
  const { data: secData } = await supabase.from("event_design_photos").select("id, section, file_path").eq("event_id", id).order("created_at");
  const secUrls = await signedUrls(supabase, PROOF_BUCKET, (secData ?? []).map((d) => d.file_path as string));
  const firstName = (empId: string | null | undefined) => (empId ? (people.find((p) => p.id === empId)?.first_name ?? null) : null);
  const tasks = sortTasks((taskData ?? []) as Task[]);
  const done = tasks.filter((t) => DONE_STATUSES.includes(t.status)).length;
  const lines = (lineData ?? []) as EventItem[];
  // Supprimer une ligne : seulement si la fiche est ouverte (ou si on peut valider les changements tardifs)
  const sheet = canMove && lines.length ? await loadSheetLock(supabase, id) : null;
  const canRemove = !!sheet && (sheet.state === "ouverte" || sheet.canApprove);
  const proofs = (proofData ?? []) as Proof[];
  const groups = designGroups(proofs);
  const { reference, pending, main, fullyApproved } = groups[0] ?? designState([]);
  const extras = groups.slice(1).filter((g) => g.main);
  const shown = new Set(groups.flatMap((g) => [g.main?.id, g.pending?.id]).filter(Boolean));
  const history = proofs.filter((p) => !shown.has(p.id)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const missingItems = new Set((missing ?? []).map((m) => m.item_id as string));
  // Conflit de réservation : quantité manquante sur la période et dossiers concernés
  const { data: confRows } = e.event_date && lines.length ? await supabase.rpc("stock_conflicts", { p_from: e.event_date, p_to: e.event_date }) : { data: [] };
  const conf = new Map(((confRows ?? []) as { event_id: string; item_id: string; missing: number; others: string[] }[]).filter((r) => r.event_id === id).map((r) => [r.item_id, r]));
  const confIds = [...new Set([...conf.values()].flatMap((r) => r.others))];
  const { data: confEv } = confIds.length ? await supabase.from("events").select("id, name").in("id", confIds) : { data: [] };
  const confName = new Map((confEv ?? []).map((x) => [x.id as string, x.name as string]));
  const { data: itemData } = lines.length ? await supabase.from("stock_items").select("*").in("id", lines.map((l) => l.item_id)) : { data: [] };
  const items = new Map(((itemData ?? []) as StockItem[]).map((i) => [i.id, i]));
  const [proofUrls, inspUrls, stockUrls] = await Promise.all([
    signedUrls(supabase, PROOF_BUCKET, [main?.file_path, main?.preview_path, main?.client_proof_path, pending?.preview_path, pending?.file_path, pending?.client_proof_path, ...extras.flatMap((g) => [g.main?.file_path, g.main?.preview_path, g.main?.client_proof_path]), ...history.slice(0, 8).flatMap((h) => [h.file_path, h.preview_path])]),
    signedUrls(supabase, PROOF_BUCKET, (inspData ?? []).map((i) => i.file_path as string)),
    signedUrls(supabase, STOCK_BUCKET, [...items.values()].map((i) => i.photo_path).concat(lines.map((l) => l.ref_photo_path ?? null))),
  ]);
  const staffMap = new Map(people.map((p) => [p.id, p]));
  const validations = (p: Proof) => ({
    graphic: p.graphic_ok_at ? { at: p.graphic_ok_at, by: p.graphic_ok_by ? (staffMap.get(p.graphic_ok_by) ? fullName(staffMap.get(p.graphic_ok_by)!) : "Infographiste") : null } : null,
    client: p.status === "valide" ? { at: p.decided_at, proofUrl: p.client_proof_path ? proofUrls.get(p.client_proof_path) ?? null : null, channel: (p as { validated_channel?: string | null }).validated_channel ?? null, version: p.version } : null,
  });
  const calc = showMoney ? await eventCalc(supabase, id, e.client_id ?? null) : null;
  const days = e.event_date ? diffDays(e.event_date, todayISO()) : -1;
  const flow = (await loadFlows(supabase, [e], showMoney, s.can("quotes.make"))).get(id)!;

  const proofImg = (p: Proof | null) => {
    if (!p) return null;
    const pdf = isPdf(p.file_path);
    return { img: pdf ? (p.preview_path ? proofUrls.get(p.preview_path) : null) : proofUrls.get(p.file_path), file: proofUrls.get(p.file_path), pdf };
  };
  const mainImg = proofImg(main);
  const pendingImg = pending ? proofImg(pending) : null;


  const isCollab = activityOf(e) === "collab";
  const SECTIONS = isCollab ? [
    { key: "resume", label: "Résumé", ar: "الملخص" },
    { key: "collab", label: "Collaboration", ar: "التعاون" },
    { key: "documents", label: "Historique", ar: "التاريخ" },
  ] : [
    { key: "resume", label: "Résumé", ar: "الملخص" },
    { key: "design", label: "Client et design", ar: "الزبون والتصميم" },
    { key: "materiel", label: "Production et matériel", ar: "الإنتاج والعتاد" },
    { key: "equipe", label: "Équipe et transport", ar: "الفريق والنقل" },
    ...(showMoney || s.can("quotes.make") ? [{ key: "paiements", label: "Devis et paiements", ar: "الدوفي والخلاص" }] : []),
    { key: "documents", label: "Documents et historique", ar: "الوثائق والتاريخ" },
  ];
  const section = SECTIONS.some((x) => x.key === sp.section) ? sp.section! : isCollab ? "collab" : "resume";
  const show = (k: string) => section === k;
  const ph = phaseOf(e.status);
  const act = ACTIVITY[activityOf(e)];
  const manager = e.manager_id ? staffMap.get(e.manager_id) : null;
  const upcoming = tasks.filter((t) => !DONE_STATUSES.includes(t.status) && t.due_date).sort((a, b) => (a.due_date! < b.due_date! ? -1 : 1)).slice(0, 5);
  const blocked = tasks.filter((t) => t.status === "bloque");
  const { data: hist } = show("documents") ? await supabase.from("audit_log").select("occurred_at, action, summary, actor_employee_id").eq("table_name", "events").eq("record_id", id).order("occurred_at", { ascending: false }).limit(40) : { data: [] };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <LegacyHash />
      {sp.nouveau && <p className="rounded-2xl bg-sage-50 px-4 py-3 font-semibold text-sage-800 ring-1 ring-sage-200" role="status">✓ Brouillon enregistré. Complétez ce qui manque quand vous avez l&apos;information.</p>}
      {/* En-tête : l'essentiel, une seule fois */}
      <header className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.16em] text-brass-700">{act.label} · {EVENT_TYPE[e.event_type]}</p>
            <h1 className="text-2xl font-bold leading-tight tracking-tight sm:text-3xl" dir="auto">{e.name}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && <Link href={`/evenements/${id}/modifier`} className={buttonClass("secondary", "md")}><Pencil className="h-4 w-4" /> Compléter</Link>}
            {canEdit && <ActionForm action={duplicateEvent}><input type="hidden" name="id" value={id} /><SubmitButton variant="secondary"><Copy className="h-4 w-4" /> Dupliquer</SubmitButton></ActionForm>}
            {e.event_date && <PrintChoice eventId={id} />}
          </div>
        </div>
        <dl className="mt-4 grid gap-3 text-[15px] sm:grid-cols-2 lg:grid-cols-3">
          <Fact label="Client">{e.client_id ? <Link className="hover:underline" href={`/clients/${e.client_id}`}>{e.client_name ?? "Client"}</Link> : e.client_name ?? <Todo />}</Fact>
          <Fact label="Date">{e.event_date ? <>{formatDayLong(e.event_date)}{days >= 0 && days <= 2 && <Badge tone="clay" className="ms-2">{days === 0 ? "Aujourd'hui" : `J-${days}`}</Badge>}</> : <Todo label="Date à fixer" />}</Fact>
          <Fact label="Lieu">{[e.address, e.city].filter(Boolean).join(" · ") || <Todo />}</Fact>
          <Fact label="Responsable">{manager ? fullName(manager) : <Todo label="À désigner" />}</Fact>
          {!isCollab && <Fact label={activityOf(e) === "birthdays" ? "Enfants / invités" : "Personnes"}>
            {canEdit ? (
              <ActionForm action={saveGuests} className="flex items-center gap-1.5">
                <input type="hidden" name="id" value={id} />
                <input name="guests" type="number" min={0} inputMode="numeric" defaultValue={e.guests ?? ""} placeholder="À renseigner" aria-label="Nombre de personnes" className="field h-10 w-28 text-center text-lg font-bold" />
                <SubmitButton size="sm" variant="secondary">OK</SubmitButton>
              </ActionForm>
            ) : e.guests ? <b className="text-xl">{e.guests}</b> : <Todo />}
          </Fact>}
          <Fact label="Prochaine action">{isCollab ? <Link href={`/evenements/${id}?section=collab`} className="text-brand-700 underline">Paiement, contrat et photos</Link> : flow.next ? <Link href={flow.next.href} className="text-brand-700 underline">{flow.next.label}</Link> : <span className="text-sage-700">✓ Rien à faire</span>}</Fact>
        </dl>
        {/* Quatre états, chacun avec son texte : jamais mélangés */}
        <ul className="mt-4 flex flex-wrap gap-2" aria-label="États du dossier">
          <StateChip label="Événement" state={{ label: ph.label, tone: ph.tone }} />
          {!isCollab && <StateChip label="Design" state={flow.design} />}
          {!isCollab && <StateChip label="Matériel" state={flow.material} />}
          {!isCollab && flow.payment && <StateChip label="Règlement" state={flow.payment} lock />}
        </ul>
        {!isCollab && flow.missing.length > 0 && (
          <div className="mt-4 rounded-2xl bg-ochre-50 p-3 ring-1 ring-ochre-200">
            <p className="mb-2 text-sm font-bold text-ochre-700">Pour avancer, il manque :</p>
            <ul className="flex flex-wrap gap-2">
              {flow.missing.map((m) => <li key={m.key}><Link href={m.href} className="inline-flex min-h-10 items-center rounded-xl bg-paper px-3 text-sm font-semibold text-ink ring-1 ring-ochre-200 hover:bg-ochre-100">{m.label}</Link></li>)}
            </ul>
          </div>
        )}
      </header>

      {/* Six sections : une à la fois (lisible sur téléphone) */}
      <nav aria-label="Sections de la fiche" className="sticky top-14 z-10 -mx-4 overflow-x-auto bg-ivory/95 px-4 py-2 backdrop-blur sm:top-2 sm:mx-0 sm:rounded-2xl sm:px-2 sm:ring-1 sm:ring-line print:hidden">
        <ul className="flex gap-1.5">
          {SECTIONS.map((x) => (
            <li key={x.key}><Link scroll={false} href={`/evenements/${id}?section=${x.key}`} aria-current={show(x.key) ? "page" : undefined}
              className={cn("inline-flex min-h-11 items-center whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold", show(x.key) ? "bg-charcoal text-white" : "bg-paper text-ink-600 ring-1 ring-line hover:bg-sand-50")}>{x.label}</Link></li>
          ))}
        </ul>
      </nav>

      {show("resume") && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card><CardHeader icon={<FileText />} tone="ink" title="Brief" />
            <CardBody className="space-y-3 text-[15px]">
              {e.brief ? <p className="whitespace-pre-line">{e.brief}</p> : <p className="text-ink-400">Pas encore de brief.{canEdit && <> <Link className="link" href={`/evenements/${id}/modifier`}>Écrire le brief</Link></>}</p>}
              {e.theme && <p><b>Thème :</b> {e.theme}</p>}
              {(e.child_name || e.child_age) && <p><b>Enfant :</b> {[e.child_name, e.child_age && `${e.child_age} ans`].filter(Boolean).join(", ")}</p>}
              <div className="empty:hidden"><FormulaBox formulaId={e.formula_id} kids={e.kids} /></div>
              {e.notes && <p className="whitespace-pre-line text-ink-600">{e.notes}</p>}
            </CardBody>
          </Card>
          <Card><CardHeader icon={<CalendarClock />} tone="mist" title="Horaires et contacts" />
            <CardBody>
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <Fact label="Chargement">{formatDateTime(e.load_at ?? null)}</Fact>
              <Fact label="Livraison">{formatDateTime(e.delivery_at)}</Fact>
              <Fact label="Installation">{formatDateTime(e.setup_at)}</Fact>
              <Fact label="Début">{formatDateTime(e.start_at)}</Fact>
              <Fact label="Fin">{formatDateTime(e.end_at)}</Fact>
              <Fact label="Démontage">{formatDateTime(e.teardown_at)}</Fact>
              <Fact label="Contact sur place">{[e.site_contact_name, e.site_contact_phone].filter(Boolean).join(" · ") || "—"}</Fact>
              <Fact label="Accès" className="sm:col-span-2">{e.access_notes ?? "—"}</Fact>
              {e.notes && <Fact label="Notes" className="sm:col-span-3"><p className="whitespace-pre-line">{e.notes}</p></Fact>}
            </dl>
            </CardBody>
          </Card>
          <Card><CardHeader icon={<AlertTriangle />} tone="clay" title="Points bloquants et échéances" />
            <CardBody className="space-y-3 text-sm">
              <EventAlerts eventId={id} />
              {blocked.map((t) => <p key={t.id} className="rounded-xl bg-clay-50 px-3 py-2 text-clay-700"><b>Bloqué :</b> <Link className="underline" href={`/taches/${t.id}`}>{t.title}</Link>{t.blocked_reason ? ` · ${t.blocked_reason}` : ""}</p>)}
              {upcoming.length ? (
                <ul className="divide-y divide-line">{upcoming.map((t) => <li key={t.id} className="flex items-center justify-between gap-2 py-2"><Link className="font-semibold hover:underline" href={`/taches/${t.id}`}>{t.title}</Link><span className="num text-ink-500">{formatDate(t.due_date)}</span></li>)}</ul>
              ) : <p className="text-ink-400">Aucune échéance à venir.</p>}
            </CardBody>
          </Card>
          <Card>
            <div id="installation" className="scroll-mt-24" />
          <Card>
            <div id="installation" className="scroll-mt-24" />
            <CardHeader icon={<Camera />} tone="teal" title="🚦 Étape et photos" subtitle={(instDocs ?? []).length ? `${(instDocs ?? []).length} photo(s)` : "Marquez « installé » et ajoutez les photos"} />
            <InstallCard eventId={id} stage={eventStage(e as never)} installedAt={(e as { installed_at?: string | null }).installed_at ?? null}
              installedBy={firstName((e as { installed_by?: string | null }).installed_by)}
              canAct={!!canField} canManage={canEdit}
              photos={(instDocs ?? []).map((d) => ({ id: d.id as string, url: d.file_path ? instUrls.get(d.file_path as string) ?? null : null, by: firstName(d.created_by as string | null), mine: d.created_by === s.employee.id }))} />
          </Card>
          </Card>
        </div>
      )}

      {show("design") && (
        <div className="space-y-5">
          {canFollow && <ClientFollowCard e={e} s={s} />}
          {fullyApproved && main && <p className="rounded-2xl bg-sage-50 px-4 py-3 text-[15px] font-bold text-sage-800 ring-1 ring-sage-200">✓ Version à suivre par l&apos;atelier : {main.title} v{main.version}{pending ? ` · la v${pending.version} n'est pas encore validée` : ""}</p>}
          <Card>
            <div id="design" className="scroll-mt-24" />
            <CardHeader icon={<Sparkles />} tone="rose" title="Design de l'événement"
              subtitle={fullyApproved ? "✓ Validé deux fois : c'est la référence pour l'installation" : reference ? "Approuvé par la cliente, à valider par l'infographiste" : main ? "En attente des validations" : "Pas encore de design"}
              action={canDesign ? <DesignUpload eventId={id} kind="design" /> : undefined} />
            {main && mainImg ? (
              <div className="space-y-3 p-5">
                <div className={`overflow-hidden rounded-2xl ring-2 ${fullyApproved ? "ring-sage-400" : "ring-ochre-300"}`}>
                  {mainImg.img ? <Zoomable src={mainImg.img} alt={main.title} href={mainImg.file ?? undefined} />
                    : mainImg.file ? <a href={mainImg.file} target="_blank" rel="noreferrer" className="flex h-40 items-center justify-center gap-2 bg-sand-50 font-bold"><FileText className="h-6 w-6" /> Ouvrir le PDF du design</a> : null}
                  <p className={`px-4 py-2 text-sm font-bold ${fullyApproved ? "bg-sage-100 text-sage-800" : "bg-ochre-100 text-ochre-700"}`}>
                    {fullyApproved ? "✓ Design approuvé pour l'installation" : "⏳ En attente des deux validations"} · {main.title} v{main.version}{mainImg.pdf ? " · PDF" : ""}
                  </p>
                </div>
                <DesignValidations eventId={id} proofId={main.id} canEdit={canDesign} {...validations(main)} />
                {canDesign && <RemoveDesignButton eventId={id} proofId={main.id} />}
                {pending && pendingImg && (
                  <div className="space-y-3 rounded-2xl bg-ochre-50 p-3 ring-1 ring-ochre-200">
                    <div className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {pendingImg.img ? <img loading="lazy" decoding="async" src={pendingImg.img} alt="" className="h-20 w-20 rounded-lg object-cover" /> : <span className="grid h-20 w-20 place-items-center rounded-lg bg-paper"><FileText className="h-6 w-6" /></span>}
                      <p className="flex-1 text-sm"><b>Nouvelle version en attente</b> (v{pending.version}).<br />L&apos;installation garde le design approuvé ci-dessus tant que celle-ci n&apos;a pas ses deux validations.</p>
                    </div>
                    <DesignValidations eventId={id} proofId={pending.id} canEdit={canDesign} {...validations(pending)} />
                    {canDesign && <RemoveDesignButton eventId={id} proofId={pending.id} />}
                  </div>
                )}
                {extras.map((g) => {
                  const m = g.main!;
                  const im = proofImg(m)!;
                  const ok = g.fullyApproved;
                  return (
                    <div key={g.title} className="space-y-3 border-t border-line pt-4">
                      <div className={`overflow-hidden rounded-2xl ring-2 ${ok ? "ring-sage-400" : "ring-ochre-300"}`}>
                        {im.img ? <Zoomable src={im.img} alt={m.title} href={im.file ?? undefined} />
                          : im.file ? <a href={im.file} target="_blank" rel="noreferrer" className="flex h-40 items-center justify-center gap-2 bg-sand-50 font-bold"><FileText className="h-6 w-6" /> Ouvrir le PDF</a> : null}
                        <p className={`px-4 py-2 text-sm font-bold ${ok ? "bg-sage-100 text-sage-800" : "bg-ochre-100 text-ochre-700"}`}>{ok ? "✓ Approuvé" : "⏳ À valider"} · {m.title}{im.pdf ? " · PDF" : ""}</p>
                      </div>
                      <DesignValidations eventId={id} proofId={m.id} canEdit={canDesign} {...validations(m)} />
                      {canDesign && <RemoveDesignButton eventId={id} proofId={m.id} />}
                    </div>
                  );
                })}
              </div>
            ) : <Empty title="Aucun design pour l'instant.">{canDesign ? "Touchez « Ajouter un fichier » (image ou PDF)." : "Le graphisme l'ajoutera ici."}</Empty>}
            <div className="border-t border-line px-5 py-4">
              <DesignSections eventId={id} canEdit={canDesign} photos={(secData ?? []).map((d) => ({ id: d.id as string, section: d.section as string, url: secUrls.get(d.file_path as string) ?? null }))} />
            </div>
            <div className="border-t border-line px-5 py-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-ink-600">Photos d&apos;inspiration{(inspData ?? []).length ? ` (${(inspData ?? []).length})` : ""}</p>
                {canDesign && <DesignUpload eventId={id} kind="inspiration" />}
              </div>
              {(inspData ?? []).length > 0
                ? <Inspirations eventId={id} canEdit={canDesign} list={(inspData ?? []).map((i) => ({ id: i.id as string, is_cover: i.is_cover as boolean, url: inspUrls.get(i.file_path as string) ?? null }))} />
                : <p className="text-sm text-ink-400">Aucune photo pour l&apos;instant.</p>}
            </div>
            {history.length > 0 && (
              <details className="border-t border-line px-5 py-3 text-sm">
                <summary className="cursor-pointer font-semibold text-ink-500">Versions précédentes ({history.length})</summary>
                <ul className="mt-2 space-y-1">
                  {history.map((h) => (
                    <li key={h.id} className="flex items-center justify-between gap-2">
                      <a href={proofUrls.get(h.file_path) ?? "#"} target="_blank" rel="noreferrer" className="link">{h.title} v{h.version}</a>
                      <span className="text-xs text-ink-400">{formatDate(h.created_at)} · {h.status === "valide" ? "approuvée" : h.status === "annule" ? "remplacée" : h.status === "a_modifier" ? "à modifier" : "en attente"}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Card>
        </div>
      )}

      {show("materiel") && (
        <div className="space-y-5">
          <div id="materiel" className="scroll-mt-24" />
          {!e.event_date && <p className="rounded-2xl bg-ochre-50 px-4 py-3 font-semibold text-ochre-700 ring-1 ring-ochre-200">Ajoutez la date pour réserver le matériel : la disponibilité se calcule sur la période de sortie.</p>}
          <Card>
            <div id="materiel" className="scroll-mt-24" />
            <CardHeader icon={<Warehouse />} tone="ochre" title="Mobilier et matériel à prendre"
              subtitle={lines.length ? `${lines.length} article(s) · ${lines.reduce((a, l) => a + l.qty, 0)} pièces réservées` : "Rien de sélectionné"}
              action={canMove ? <Link href={`/evenements/${id}/materiel/choisir`} className={buttonClass("secondary", "md")}><PackagePlus className="h-5 w-5" /> Ajouter depuis le stock</Link> : undefined} />
            {sp.reserve && <p className="mx-5 mt-3 rounded-xl bg-sage-100 px-3 py-2 text-sm font-bold text-sage-800">✓ {sp.reserve} article(s) enregistré(s) : le magasinier les voit dans « Terrain ».</p>}
            {lines.length === 0 ? <Empty title="Aucun article sélectionné.">{canMove ? "Touchez « Ajouter depuis le stock »." : ""}</Empty> : (
              <ul className="divide-y divide-line">
                {lines.map((l) => {
                  const i = items.get(l.item_id);
                  const ph = i?.photo_path ? stockUrls.get(i.photo_path) : null;
                  const ref = l.ref_photo_path ? stockUrls.get(l.ref_photo_path) : null;
                  const short = (l.qty_short ?? 0) > 0;
                  const miss = short || missingItems.has(l.item_id);
                  const st = miss ? { label: short ? `Manquant : ${l.qty_short}` : "Manquant", cls: "bg-clay-100 text-clay-700" }
                    : l.status === "reserve" ? { label: "Réservé", cls: "bg-mist-100 text-mist-700" } : { label: LINE_STATUS[l.status].label, cls: "bg-teal-100 text-teal-700" };
                  const specs = [i?.shape, i?.dimensions, i?.material].filter(Boolean).join(" · ");
                  const asks = [l.color && `Couleur : ${l.color}`, l.finish && `Finition : ${l.finish}`, l.vinyl && `Vinyle : ${l.vinyl}`, l.zone && `Zone : ${l.zone}`].filter(Boolean);
                  return (
                    <li key={l.id} className="flex items-start gap-3 px-5 py-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {ph ? <img loading="lazy" decoding="async" src={ph} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-lg bg-sand-100" />}
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold leading-tight">{i?.name ?? "Article"}{i?.code && <span className="ms-2 font-mono text-xs font-bold text-ink-500">{i.code}</span>}</p>
                        {specs && <p className="text-xs text-ink-500">{specs}</p>}
                        {asks.length > 0 && <p className="mt-0.5 text-sm text-ink-600">{asks.join(" · ")}</p>}
                        <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${st.cls}`}>{miss ? <AlertTriangle className="h-3.5 w-3.5" /> : l.status === "reserve" ? <CheckCircle2 className="h-3.5 w-3.5" /> : <PackageCheck className="h-3.5 w-3.5" />}{st.label}</span>
                        {conf.get(l.item_id) && <p className="mt-1 text-xs font-bold text-clay-700">⚠ Conflit : il manque {conf.get(l.item_id)!.missing} · aussi réservé pour {conf.get(l.item_id)!.others.map((o) => confName.get(o) ?? "un autre dossier").join(", ")}</p>}
                        {short && canMove && <Link href={`/evenements/${id}/materiel/choisir?cat=${i?.category_id ?? ""}`} className="ms-2 text-xs font-semibold text-clay-700 underline">Choisir un autre modèle</Link>}
                      </div>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {ref && <img loading="lazy" decoding="async" src={ref} alt="Référence" className="h-14 w-14 shrink-0 rounded-lg object-cover ring-2 ring-ochre-300" />}
                      <span className="w-12 shrink-0 text-end text-xl font-bold tabular-nums">×{l.qty}</span>
                      {canRemove && l.status === "reserve" && <RemoveLineButton eventId={id} itemId={l.item_id} name={i?.name ?? "cet article"} />}
                    </li>
                  );
                })}
              </ul>
            )}
            {lines.length > 0 && (
              <div data-keep className="space-y-2 border-t border-line px-5 py-3">
                <Link href={`/evenements/${id}/magasin`} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-teal-600 px-4 text-[16px] font-bold text-white shadow-card">📦 Fiche magasinier (grandes photos)</Link>
                {canMove && <Link href={`/evenements/${id}/materiel`} className="link text-sm font-semibold">Consignes et suivi au dépôt →</Link>}
              </div>
            )}
          </Card>
          <ScanCard eventId={id} s={s} />
          <PurchasesCard eventId={id} />
          <Card><CardHeader icon={<Hammer />} tone="sage" title={`Tâches (${done}/${tasks.length} terminées)`} />
            <div className="-mx-5">
              {(canEdit || s.can("tasks.create")) && (
                <div className="flex flex-wrap gap-2 px-5 pb-3">
                  <ActionForm action={generateEventTasks}><input type="hidden" name="id" value={id} /><SubmitButton size="sm" variant="secondary"><Sparkles className="h-3.5 w-3.5" /> Créer les tâches manquantes</SubmitButton></ActionForm>
                  <Link href={`/taches/nouvelle?evenement=${id}&date=${e.event_date ?? ""}`} className={buttonClass("secondary", "sm")}><Plus className="h-3.5 w-3.5" /> Tâche</Link>
                </div>
              )}
              {tasks.length === 0 ? <Empty title="Aucune tâche liée." /> : <TaskTable tasks={tasks} people={new Map(people.map((p) => [p.id, p]))} events={new Map()} showEvent={false} />}
            </div>
          </Card>
                    <MaterialsCard eventId={id} canEdit={canMove} />
          <ActivitiesCard eventId={id} s={s} />
          <ExtrasCard eventId={id} notes={e.extras_notes ?? null} s={s} />
          <ServicesCard eventId={id} eventDate={e.event_date ?? todayISO()} s={s} event={e} />
          <PrintCard event={e} s={s} />
        </div>
      )}

      {show("equipe") && (
        <div className="space-y-5">
          <div className="grid gap-2 sm:grid-cols-2">
            <Link href={`/evenements/${id}/chauffeur`} className={buttonClass("primary", "lg", "w-full justify-center")}><Truck className="h-5 w-5" /> Fiche chauffeur</Link>
            <Link href={`/evenements/${id}/bon-livraison`} className={buttonClass("secondary", "lg", "w-full justify-center")}><FileText className="h-5 w-5" /> Bon de livraison</Link>
          </div>
                    <TeamCard eventId={id} eventDate={e.event_date ?? todayISO()} canEdit={canEdit} people={people} />
          <Card><CardHeader icon={<CalendarClock />} tone="mist" title="Horaires et consignes d'accès" />
            <CardBody>
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <Fact label="Chargement">{formatDateTime(e.load_at ?? null)}</Fact>
              <Fact label="Livraison">{formatDateTime(e.delivery_at)}</Fact>
              <Fact label="Installation">{formatDateTime(e.setup_at)}</Fact>
              <Fact label="Début">{formatDateTime(e.start_at)}</Fact>
              <Fact label="Fin">{formatDateTime(e.end_at)}</Fact>
              <Fact label="Démontage">{formatDateTime(e.teardown_at)}</Fact>
              <Fact label="Contact sur place">{[e.site_contact_name, e.site_contact_phone].filter(Boolean).join(" · ") || "—"}</Fact>
              <Fact label="Accès" className="sm:col-span-2">{e.access_notes ?? "—"}</Fact>
              {e.notes && <Fact label="Notes" className="sm:col-span-3"><p className="whitespace-pre-line">{e.notes}</p></Fact>}
            </dl>
            </CardBody>
          </Card>
        </div>
      )}

      {show("collab") && <CollabSection eventId={id} s={s} canEditPhotos={s.can("events.manage") || s.can("design.manage")} />}

      {show("paiements") && (
        <div className="grid gap-5 lg:grid-cols-2">
          <ClientDocsCard eventId={id} clientId={e.client_id ?? null} s={s} />
          {s.can("finance.view") && <FinanceDocsCard eventId={id} />}
          {calc && (
            <Card className="scroll-mt-24 border-ochre-200" id="calcul">
              <CardHeader icon={<Calculator />} tone="ochre" title={<span className="flex items-center gap-2">Calcul <Lock className="h-4 w-4 text-ochre-700" /></span>}
                subtitle={`Automatique · ${calc.showTTC ? "client professionnel : vue TTC" : "client particulier : vue HT"}`} />
              <CardBody className="space-y-3 text-sm">
                <Row label={`Vendu ${calc.showTTC ? "TTC" : "HT"}`} v={calc.showTTC ? calc.soldTTC : calc.soldHT} strong />
                {calc.showTTC ? <Row label="dont TVA" v={calc.soldVAT} muted /> : calc.soldVAT > 0 && <Row label="TTC facturé" v={calc.soldTTC} muted />}
                <Row label="Coût total HT" v={calc.costHT} />
                {(calc.supplierSale > 0 || calc.supplierCost > 0) && <p className="rounded-lg bg-plum-50 px-3 py-2 text-xs text-ink-600">Prestataires : vente <b>{formatMAD(calc.supplierSale)}</b> · coût <b>{formatMAD(calc.supplierCost)}</b> · marge <b>{formatMAD(calc.supplierSale - calc.supplierCost)}</b></p>}
                <Row label="Encaissé" v={calc.received} tone="text-sage-700" strong />
                <Row label="Reste à encaisser" v={calc.remaining} tone={calc.remaining > 0 ? "text-clay-700" : "text-sage-700"} strong />
                <div className="rounded-xl bg-ochre-50 p-3">
                  <Row label="Résultat (HT)" v={calc.margin} strong tone={calc.margin >= 0 ? "text-sage-700" : "text-clay-700"} />
                  <p className="mt-1 text-xs text-ink-500">{calc.marginPct != null ? `Marge ${calc.marginPct} % · ` : ""}Base HT : ventes HT − coûts HT.</p>
                </div>
                <details className="text-xs text-ink-500">
                  <summary className="cursor-pointer font-semibold">Détail</summary>
                  <ul className="mt-2 space-y-1">
                    {calc.lines.map((l, i) => <li key={i} className="flex justify-between gap-2"><span>{l.label}</span><span className="tabular-nums">{formatMAD(l.ht)} HT</span></li>)}
                    {calc.source === "aucun" && <li>Aucun devis accepté ni facture : le vendu est à 0.</li>}
                    {calc.source === "prestataires" && <li>Sans devis accepté : le vendu = prix de vente des prestataires choisis.</li>}
                    {calc.costs.map((c, i) => <li key={`c${i}`} className="flex justify-between gap-2"><span>− {c.label}</span><span className="tabular-nums">{formatMAD(c.ht)} HT</span></li>)}
                  </ul>
                </details>
                {s.isAdmin && <Link href={`/evenements/${id}/fiche?version=direction`} className={buttonClass("secondary", "md", "w-full justify-center")}><FileText className="h-4 w-4" /> Fiche technique Direction (chiffrée)</Link>}
              </CardBody>
            </Card>
          )}
        </div>
      )}

      {show("documents") && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card><CardHeader icon={<FileText />} tone="ink" title="Documents de l'événement" />
            <CardBody className="space-y-3">
              {e.event_date ? <PrintChoice eventId={id} /> : <p className="text-sm text-ink-400">Les documents (fiche technique, bon de livraison) s&apos;ouvrent quand la date est connue.</p>}
              <Link href={`/evenements/${id}/bon-livraison`} className={buttonClass("secondary", "md", "w-full justify-center")}>Bon de livraison</Link>
              <Link href={`/evenements/${id}/chauffeur`} className={buttonClass("secondary", "md", "w-full justify-center")}>Fiche chauffeur</Link>
              <Link href={`/evenements/${id}/fiches`} className={buttonClass("secondary", "md", "w-full justify-center")}>Fiches prestataires · WhatsApp</Link>
              {canMove && <Link href={`/evenements/${id}/magasin`} className={buttonClass("secondary", "md", "w-full justify-center")}>Fiche magasinier (grandes photos)</Link>}
            </CardBody>
          </Card>
          <Card><CardHeader icon={<CalendarClock />} tone="neutral" title="Historique" subtitle={`Créé le ${formatDate(e.created_at)}`} />
            <CardBody>
              {(hist ?? []).length ? (
                <ol className="space-y-2 text-sm">{(hist ?? []).map((h, i) => <li key={i} className="flex gap-3"><span className="num w-32 shrink-0 text-ink-400">{formatDateTime(h.occurred_at as string)}</span><span>{(h.summary as string) ?? (h.action as string)}{h.actor_employee_id && staffMap.get(h.actor_employee_id as string) ? ` · ${staffMap.get(h.actor_employee_id as string)!.first_name}` : ""}</span></li>)}</ol>
              ) : <p className="text-sm text-ink-400">Les changements importants apparaîtront ici.</p>}
              {history.length > 0 && <p className="mt-3 text-sm text-ink-500">{history.length} ancienne(s) version(s) du design : voir « Client et design ».</p>}
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}


function Fact({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <div className={className}><dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">{label}</dt><dd className="font-semibold">{children}</dd></div>;
}
function Todo({ label = "À renseigner" }: { label?: string }) {
  return <span className="inline-flex items-center gap-1 font-semibold text-clay-700"><AlertCircle className="h-4 w-4" aria-hidden /> {label}</span>;
}
function StateChip({ label, state, lock }: { label: string; state: FlowState; lock?: boolean }) {
  return (
    <li className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 text-sm ring-1", toneBg[state.tone as Tone])}>
      <span className="text-xs font-semibold opacity-80">{label}{lock ? " 🔒" : ""} :</span><b>{state.label}</b>
    </li>
  );
}
function Row({ label, v, strong, muted, tone }: { label: string; v: number; strong?: boolean; muted?: boolean; tone?: string }) {
  return (
    <p className={`flex items-baseline justify-between gap-3 ${muted ? "text-xs text-ink-400" : ""}`}>
      <span>{label}</span><span className={`tabular-nums ${strong ? "text-base font-bold" : "font-semibold"} ${tone ?? ""}`}>{formatMAD(v)}</span>
    </p>
  );
}
