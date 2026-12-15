-- 15 déc : le véhicule d'une mission (chauffeur, livraison, démontage) pour repérer les chevauchements de véhicule.
alter table public.event_assignments add column if not exists vehicle_id uuid references public.vehicles (id) on delete set null;
create index if not exists event_assignments_vehicle_idx on public.event_assignments (vehicle_id, start_at) where vehicle_id is not null;
