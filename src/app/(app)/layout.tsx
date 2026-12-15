import { redirect } from "next/navigation";
import { MobileNav, RubriqueTabs, Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { BackNav } from "@/components/layout/back-nav";
import { TapProgress } from "@/components/layout/tap-progress";
import { PasteImage } from "@/components/ui/paste-image";
import { DocsReminder } from "@/components/layout/docs-reminder";
import { OfficeNetLearner } from "@/components/layout/office-net-learner";
import { InstallBanner } from "@/components/layout/install-banner";
import { missingEmployeeDocs } from "@/lib/employee-docs";
import { Suspense } from "react";
import { getSession } from "@/lib/auth";
import { buildNav } from "@/lib/navigation";
import { getLang } from "@/lib/lang";
import { t } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { signedUrls } from "@/lib/storage";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // En parallèle (avant : la session, puis le reste) : un aller-retour de moins vers la base à chaque page.
  const supabase = await createClient();
  const [session, { count }, lang] = await Promise.all([
    getSession(),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    getLang(),
  ]);
  if (!session) redirect("/connexion?erreur=compte");
  const [urls, missingDocs] = await Promise.all([
    signedUrls(supabase, "avatars", [session.employee.photo_path]),
    session.can("finance.view") ? Promise.resolve([] as string[]) : missingEmployeeDocs(session.employee.id),
  ]);
  const nav = buildNav(session, lang);
  return (
    <div className="min-h-screen overflow-x-clip">
      <Sidebar {...nav} unread={count ?? 0} />
      <TapProgress />
      <PasteImage />
      <DocsReminder missing={missingDocs} />
      <OfficeNetLearner />
      <MobileNav main={nav.main} bottom={nav.bottom} unread={count ?? 0} moreLabel={t(lang, "nav.plus")} closeLabel={t(lang, "c.close")} keepOrder={session.simple} />
      <div className="lg:ps-64 print:ps-0">
        <Topbar items={[...nav.main, ...nav.bottom]} lang={lang} employee={session.employee} unread={count ?? 0} photoUrl={session.employee.photo_path ? urls.get(session.employee.photo_path) ?? null : null} />
        <main className="mx-auto max-w-[1400px] px-4 pb-28 pt-6 sm:px-8 lg:pb-10 lg:pt-8 print:p-0"><Suspense fallback={null}><BackNav label={t(lang, "c.back")} home="/semaine" homeLabel={t(lang, "c.home")} restartLabel={t(lang, "c.restart")} /></Suspense><InstallBanner /><Suspense fallback={null}><RubriqueTabs rubriques={nav.rubriques} /></Suspense>{children}</main>
      </div>
    </div>
  );
}
