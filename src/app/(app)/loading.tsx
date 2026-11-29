/** Affiché tout de suite quand on touche un menu ou un lien, pendant que la page se prépare. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Chargement" className="animate-pulse space-y-5">
      <div className="fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-olive-100">
        <div className="h-full w-1/3 animate-[loadbar_1.1s_ease-in-out_infinite] bg-olive-700" />
      </div>
      <div className="space-y-2">
        <div className="h-4 w-32 rounded-full bg-sand-200" />
        <div className="h-8 w-64 max-w-full rounded-xl bg-sand-200" />
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <div className="h-40 rounded-2xl bg-paper ring-1 ring-line" />
          <div className="h-64 rounded-2xl bg-paper ring-1 ring-line" />
        </div>
        <div className="hidden h-72 rounded-2xl bg-paper ring-1 ring-line lg:block" />
      </div>
    </div>
  );
}
