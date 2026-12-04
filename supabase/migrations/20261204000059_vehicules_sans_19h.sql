-- Pas d'horaire fixe : on retire l'alerte « pas déposé à 19 h ».
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('bohemia-vehicules-soir') where exists (select 1 from cron.job where jobname = 'bohemia-vehicules-soir');
  end if;
end $$;
drop function if exists public.vehicle_trips_evening();
