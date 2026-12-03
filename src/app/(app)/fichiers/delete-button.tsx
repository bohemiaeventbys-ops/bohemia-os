"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { deleteSharedFile } from "./actions";

export function DeleteFile({ id }: { id: string }) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  if (!ask) return <button type="button" onClick={() => setAsk(true)} className="rounded-lg p-2 text-ink-400 hover:bg-clay-50 hover:text-clay-700" aria-label="Retirer"><Trash2 className="h-4 w-4" /></button>;
  return (
    <span className="flex items-center gap-1">
      <button type="button" disabled={busy} onClick={async () => { setBusy(true); const r = await deleteSharedFile(id); setBusy(false); if (r.ok) router.refresh(); else alert(r.error); }}
        className="rounded-lg bg-clay-600 px-3 py-1.5 text-xs font-bold text-white">Retirer</button>
      <button type="button" onClick={() => setAsk(false)} className="rounded-lg px-2 py-1.5 text-xs">Non</button>
    </span>
  );
}
