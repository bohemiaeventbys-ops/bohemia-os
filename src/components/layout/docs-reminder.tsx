"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Pop-up à l'ouverture de l'appli : « Envoyez vos documents » tant qu'il en manque. */
export function DocsReminder({ missing }: { missing: string[] }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => {
    let seen = false;
    try { seen = sessionStorage.getItem("docs-reminder") === "1"; } catch {}
    if (!seen && missing.length) setOpen(true);
  }, [missing.length]);
  if (!open || !missing.length || path.startsWith("/profil")) return null;
  const close = () => { try { sessionStorage.setItem("docs-reminder", "1"); } catch {} setOpen(false); };
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-ink/50 p-4 print:hidden" role="dialog" aria-modal="true">
      <div className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-6 text-center shadow-2xl">
        <p className="text-5xl" aria-hidden>📄</p>
        <p className="text-xl font-bold">Il manque vos documents</p>
        <p className="text-[15px] text-ink-600">Merci d&apos;envoyer :</p>
        <ul className="space-y-1.5">
          {missing.map((m) => <li key={m} className="rounded-xl bg-rose-50 px-3 py-2 font-bold text-rose-700">{m}</li>)}
        </ul>
        <Link href="/profil#documents" onClick={close} className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-teal-700 px-4 text-lg font-bold text-white">📷 Envoyer maintenant</Link>
        <button type="button" onClick={close} className="w-full rounded-2xl px-4 py-3 font-semibold text-ink-500">Plus tard</button>
      </div>
    </div>
  );
}
