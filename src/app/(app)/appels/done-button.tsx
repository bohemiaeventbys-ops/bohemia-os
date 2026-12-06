"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Undo2 } from "lucide-react";
import { markFollowupDone } from "./actions";

/** « C'est fait » : l'action (appel, message) est marquée effectuée. */
export function DoneButton({ id, done }: { id: string; done: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button type="button" disabled={pending}
      onClick={() => start(async () => { const r = await markFollowupDone(id, done); if (r.ok) router.refresh(); else alert(r.error); })}
      className={done ? "inline-flex h-11 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-semibold text-ink-500" : "inline-flex h-11 items-center gap-1.5 rounded-xl bg-olive-700 px-3 font-bold text-white"}>
      {done ? <><Undo2 className="h-4 w-4" /> Rouvrir</> : <><Check className="h-4 w-4" /> C&apos;est fait</>}
    </button>
  );
}
