"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { shrinkImage } from "@/lib/client/files";
import { endTrip, startTrip } from "./actions";

const FUELS = ["Vide", "1/4", "1/2", "3/4", "Plein"];

function PhotoPick({ label, hint, name, files, setFiles, multiple }: { label: string; hint: string; name: string; files: File[]; setFiles: (f: File[]) => void; multiple?: boolean }) {
  return (
    <label className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-3 ${files.length ? "border-sage-300 bg-sage-50" : "border-teal-200 bg-teal-50"}`}>
      <Camera className="h-7 w-7 shrink-0 text-teal-700" />
      <span className="flex-1"><b className="block">{label} {files.length ? `✅ ${files.length}` : ""}</b><span className="text-sm text-ink-500">{hint}</span></span>
      <input type="file" name={name} accept="image/*" capture="environment" multiple={multiple} className="sr-only"
        onChange={(e) => { const add = Array.from(e.target.files ?? []); setFiles(multiple ? [...files, ...add].slice(0, 8) : add.slice(0, 1)); }} />
    </label>
  );
}

/** Prise (mode « out ») ou dépôt (mode « in ») du véhicule, très simple sur téléphone. */
export function TripForm({ mode, vehicles, tripId, outKm }: { mode: "out" | "in"; vehicles?: { id: string; name: string; km: number | null }[]; tripId?: string; outKm?: number | null }) {
  const router = useRouter();
  const [vehicle, setVehicle] = useState(vehicles?.length === 1 ? vehicles[0].id : "");
  const [kmv, setKm] = useState("");
  const [fuel, setFuel] = useState("");
  const [compteur, setCompteur] = useState<File[]>([]);
  const [etat, setEtat] = useState<File[]>([]);
  const [parking, setParking] = useState<File[]>([]);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    setErr(null);
    const fd = new FormData();
    if (mode === "out") fd.set("vehicle_id", vehicle); else fd.set("trip_id", tripId ?? "");
    fd.set("km", kmv); fd.set("fuel", fuel); fd.set("problem", problem);
    try {
      setBusy("Préparation des photos…");
      for (const [k, list] of [["compteur", compteur], ["etat", etat], ["parking", parking]] as const) {
        for (const f of list) fd.append(k, new File([await shrinkImage(f, 1600, 0.8)], "photo.jpg", { type: "image/jpeg" }));
      }
      if (mode === "in") {
        setBusy("Position…");
        const pos = await new Promise<GeolocationPosition | null>((res) => {
          if (!navigator.geolocation) return res(null);
          navigator.geolocation.getCurrentPosition(res, () => res(null), { enableHighAccuracy: true, timeout: 8000 });
        });
        if (pos) { fd.set("lat", String(pos.coords.latitude)); fd.set("lng", String(pos.coords.longitude)); }
      }
      setBusy("Envoi…");
      const r = mode === "out" ? await startTrip(fd) : await endTrip(fd);
      if (!r.ok) { setErr(r.error); return; }
      router.refresh();
    } catch {
      setErr("Envoi impossible : vérifiez le réseau et réessayez.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {mode === "out" && vehicles && vehicles.length > 1 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {vehicles.map((v) => (
            <button key={v.id} type="button" onClick={() => setVehicle(v.id)} className={`rounded-2xl px-4 py-4 text-lg font-bold ring-2 ${vehicle === v.id ? "bg-teal-600 text-white ring-teal-600" : "bg-paper ring-line"}`}>🚚 {v.name}</button>
          ))}
        </div>
      )}
      <label className="block"><span className="label">Kilométrage au compteur</span>
        <input value={kmv} onChange={(e) => setKm(e.target.value)} inputMode="numeric" placeholder={outKm ? `plus de ${outKm}` : "Ex. 85 420"} className="field h-14 w-full text-center text-2xl font-bold" />
      </label>
      <div><span className="label">Carburant</span>
        <div className="grid grid-cols-5 gap-2">
          {FUELS.map((f) => <button key={f} type="button" onClick={() => setFuel(f)} className={`rounded-xl py-3 font-bold ring-2 ${fuel === f ? "bg-teal-600 text-white ring-teal-600" : "bg-paper ring-line"}`}>{f}</button>)}
        </div>
      </div>
      <PhotoPick label="Photo du compteur" hint="Kilométrage et carburant bien visibles" name="compteur" files={compteur} setFiles={setCompteur} />
      {mode === "in" && <PhotoPick label="Photo de l'endroit où il est garé" hint="On doit reconnaître la rue / le parking" name="parking" files={parking} setFiles={setParking} />}
      <PhotoPick label="Photos du véhicule" hint="Les 4 côtés : avant, arrière, gauche, droite" name="etat" files={etat} setFiles={setEtat} multiple />
      <label className="block"><span className="label">Un problème ? (rayure, choc, bruit, voyant…)</span>
        <textarea value={problem} onChange={(e) => setProblem(e.target.value)} rows={2} className="field w-full" placeholder="Laisser vide si tout va bien" />
      </label>
      {err && <p className="rounded-xl bg-clay-100 px-4 py-3 font-semibold text-clay-700">{err}</p>}
      <button type="button" disabled={!!busy} onClick={submit}
        className={`flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl text-xl font-bold text-white ${mode === "out" ? "bg-teal-700" : "bg-rose-600"} disabled:opacity-70`}>
        {busy ? <><Loader2 className="h-6 w-6 animate-spin" /> {busy}</> : mode === "out" ? "🔑 Je prends le véhicule" : "🅿️ Je dépose le véhicule"}
      </button>
    </div>
  );
}
