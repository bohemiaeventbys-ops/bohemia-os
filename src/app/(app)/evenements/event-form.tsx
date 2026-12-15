import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { fullName } from "@/lib/format";
import { toLocalISODate, toLocalTime } from "@/lib/dates";
import { EVENT_STATUS, EVENT_TYPE } from "@/lib/labels";
import type { Employee, EventRow } from "@/lib/types";
import type { Lang } from "@/lib/i18n";
import { TYPE_AR } from "@/lib/fiche-i18n";

function t(v: string | null | undefined) {
  return v ? toLocalTime(v) : "";
}
function d(v: string | null | undefined, fallback?: string) {
  return v ? toLocalISODate(v) : fallback ?? "";
}

export type FormulaPack = { id: string; code: string | null; name: string; description: string | null; included: { section: string; items: string[] }[]; made_by: string | null };

export function EventFields({ e, employees, clients = [], clientId, lang = "fr", packs = [] }: { e?: EventRow; employees: Employee[]; clients?: { id: string; name: string; phone: string | null }[]; clientId?: string; lang?: Lang; packs?: FormulaPack[] }) {
  const L = (fr: string, ar: string) => (lang === "ar" ? ar : fr);
  const moments: [string, string, string | null | undefined][] = [
    ["load", L("Chargement au dépôt", "التحميل من المخزن"), e?.load_at], ["delivery", L("Livraison", "التوصيل"), e?.delivery_at], ["setup", L("Installation", "التركيب"), e?.setup_at], ["start", L("Début", "البداية"), e?.start_at],
    ["end", L("Fin", "النهاية"), e?.end_at], ["teardown", L("Démontage", "التفكيك"), e?.teardown_at],
  ];
  return (
    <div className="space-y-6 [&:has(option[value='anniversaire:formule']:checked)_.formule-bloc]:block [&:has(option[value^='anniversaire']:checked)_.enfant-bloc]:grid">
      <section className="grid gap-4 md:grid-cols-3">
        <Field label={L("Nom de l'événement", "اسم الحفل")} className="md:col-span-2"><Input name="name" defaultValue={e?.name} required placeholder="Ex. Mariage Salma & Youssef" /></Field>
        <Field label={L("Type", "النوع")}>
          <Select name="event_type" defaultValue={e?.event_type === "anniversaire" && e.formula_id ? "anniversaire:formule" : e?.event_type ?? "mariage"}>
            {Object.entries(EVENT_TYPE).flatMap(([k, v]) => k === "anniversaire"
              ? [<option key="af" value="anniversaire:formule">{L("Anniversaire — formule", "عيد ميلاد — باقة")}</option>, <option key="as" value="anniversaire">{L("Anniversaire — sur mesure", "عيد ميلاد — حسب الطلب")}</option>]
              : [<option key={k} value={k}>{lang === "ar" ? TYPE_AR[k] ?? v : v}</option>])}
          </Select>
        </Field>
        <Field label={L("Client (fiche existante)", "الزبون (موجود)")}>
          <Select name="client_id" defaultValue={clientId ?? e?.client_id ?? ""}>
            <option value="">{L("Nouveau client : remplir à droite", "زبون جديد : عمر الخانات")}</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
          </Select>
        </Field>
        <Field label={L("Ou nom du nouveau client", "ولا سمية الزبون الجديد")} hint={L("Une fiche client est créée automatiquement", "كتتصاوب بطاقة الزبون أوتوماتيكيا")}><Input name="client_name" defaultValue={e?.client_id ? "" : e?.client_name ?? ""} placeholder="Ex. Famille Alaoui" /></Field>
        <Field label={L("Téléphone du nouveau client", "تيليفون الزبون الجديد")}><Input name="client_phone" type="tel" defaultValue={e?.client_id ? "" : e?.client_phone ?? ""} /></Field>
        <Field label={L("Adresse mail du client", "الإيميل ديال الزبون")}><Input name="client_email" type="email" autoComplete="off" placeholder="exemple@gmail.com" /></Field>
        <Field label={L("Adresse du client", "عنوان الزبون")}><Input name="client_address" placeholder={L("Domicile du client (pas le lieu de l'événement)", "")} /></Field>
        <Field label={L("Statut", "الحالة")}><Select name="status" defaultValue={e?.status ?? "confirme"}>{Object.entries(EVENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></Field>
        <Field label={L("🎨 Thème", "🎨 الموضوع")}><Input name="theme" defaultValue={e?.theme ?? ""} placeholder={L("Ex. Princesse, Stitch, Bohème, Champêtre…", "")} /></Field>
        <Field label={L("Date", "التاريخ")}><Input type="date" name="event_date" defaultValue={e?.event_date ?? ""} /></Field>
        <Field label={L("Nombre de personnes", "عدد الأشخاص")}><Input type="number" name="guests" min={0} inputMode="numeric" defaultValue={e?.guests ?? ""} placeholder="Ex. 150" /></Field>
        <Field label={L("Adresse / lieu", "العنوان / المكان")}><Input name="address" defaultValue={e?.address ?? ""} placeholder={L("Salle, villa, hôtel… et adresse", "")} /></Field>
        <Field label={L("Ville", "المدينة")}><Input name="city" defaultValue={e?.city ?? ""} placeholder="Casablanca" /></Field>
        <Field label={L("Activité", "النشاط")}><Select name="activity" defaultValue={e?.activity ?? (e?.event_type === "anniversaire" ? "birthdays" : "events")}><option value="events">Bohemia Events</option><option value="birthdays">Bohemia Birthdays</option><option value="collab">Collaboration</option></Select></Field>
        <Field label={L("Responsable", "المسؤول")}><Select name="manager_id" defaultValue={e?.manager_id ?? ""}><option value="">—</option>{employees.map((x) => <option key={x.id} value={x.id}>{fullName(x)}</option>)}</Select></Field>
      </section>
      <Field label={L("Brief", "الملخص")} hint={L("Ce que veut le client : ambiance, couleurs, déroulé, invités importants, contraintes du lieu.", "")}>
        <Textarea name="brief" rows={4} defaultValue={e?.brief ?? ""} placeholder={e?.event_type === "corporate" ? L("Ex. Soirée de fin d'année, 200 invités, logo de l'entreprise sur le photobooth, accès par le parking B.", "") : e?.event_type === "mariage" ? L("Ex. Henné vendredi, mariage samedi, couleurs blanc et or, entrée des mariés à 22 h.", "") : L("Ex. Thème Stitch, goûter à 16 h, 20 enfants, gâteau 2 étages.", "")} />
      </Field>
      <section className="enfant-bloc hidden gap-4 rounded-2xl border border-plum-200 bg-plum-50/60 p-4 md:grid-cols-2">
        <Field label={L("Prénom de l'enfant", "سمية الطفل")}><Input name="child_name" defaultValue={e?.child_name ?? ""} placeholder="Ex. Lina" /></Field>
        <Field label={L("Âge", "العمر")}><Input name="child_age" inputMode="numeric" defaultValue={e?.child_age ?? ""} placeholder="Ex. 5" /></Field>
      </section>
      {packs.length > 0 && (
        <section className="formule-bloc hidden rounded-2xl border border-rose-200 bg-rose-50/60 p-4">
          <p className="label">{L("Anniversaire formule : gâteau + déco", "عيد ميلاد باقة : الحلوى + الديكور")}</p>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label={L("Formule", "الباقة")}>
              <Select name="formula_id" defaultValue={e?.formula_id ?? ""}>
                <option value="">{L("Choisir…", "اختر…")}</option>
                {packs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label={L("Nombre d'enfants", "عدد الأطفال")}><Input type="number" name="kids" min={1} inputMode="numeric" defaultValue={e?.kids ?? 20} /></Field>
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            {packs.map((p) => (
              <div key={p.id} className="rounded-xl bg-paper p-3 text-sm ring-1 ring-line">
                <p className="font-bold">{p.name}</p>
                {p.included.map((s) => <p key={s.section} className="mt-1 text-xs text-ink-600"><b>{s.section}</b> : {s.items.join(", ")}</p>)}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-500">{L("Animation, gonflables (Mouna) et ateliers : ajoutez-les plus bas dans « Prestataires ».", "التنشيط والألعاب والورشات : زيدهم لتحت ف « المزودين ».")}</p>
        </section>
      )}
      <section>
        <p className="label">{L("Horaires (heure de Casablanca)", "الأوقات (توقيت الدار البيضاء)")}</p>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
          {moments.map(([k, label, v]) => (
            <div key={k} className="rounded-xl border border-line bg-sand-50 p-3">
              <p className="mb-2 text-xs font-medium text-ink-500">{label}</p>
              <label className="block text-[11px] text-ink-500">{L("Jour (vide = jour de l'événement)", "النهار (خاوي = نهار الحفل)")}
                <Input type="date" name={`${k}_date`} defaultValue={d(v, e?.event_date ?? undefined)} className="mb-2 mt-0.5 h-10 py-1 text-sm" />
              </label>
              <label className="block text-[11px] text-ink-500">{L("Heure", "الساعة")}
                <Input type="time" name={k} defaultValue={t(v)} className="mt-0.5 h-10 py-1 text-sm" />
              </label>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-ink-400">{L("Laissez la date vide pour utiliser la date de l'événement. Pour une livraison la veille ou un démontage le lendemain, indiquez la date.", "خلي التاريخ خاوي باش ياخد نهار الحفل. إلا كان التوصيل نهار قبل ولا التفكيك نهار من بعد، كتب التاريخ.")}</p>
      </section>
      <section className="rounded-2xl border border-teal-200 bg-teal-50/40 p-4">
        <p className="label">{L("Pour l'équipe terrain (chauffeur, installation)", "لفريق الميدان (السائق، التركيب)")}</p>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={L("Contact sur place", "جهة الاتصال فالبلاصة")}><Input name="site_contact_name" defaultValue={e?.site_contact_name ?? ""} placeholder="Ex. M. Bennani, wedding planner" /></Field>
          <Field label={L("Téléphone du contact sur place", "تيليفون جهة الاتصال")}><Input name="site_contact_phone" type="tel" defaultValue={e?.site_contact_phone ?? ""} /></Field>
          <Field label={L("Consignes d'accès", "تعليمات الدخول")} className="md:col-span-2"><Textarea name="access_notes" defaultValue={e?.access_notes ?? ""} rows={2} placeholder="Ex. Entrée camion par la rue arrière, 2e étage sans ascenseur, prise électrique côté jardin" /></Field>
        </div>
      </section>
      <Field label={L("Notes", "ملاحظات")}><Textarea name="notes" defaultValue={e?.notes ?? ""} rows={4} /></Field>
    </div>
  );
}
