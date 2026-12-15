-- 15 déc : la propriétaire retire l'accès de Ghita à Bohemia OS.
-- Compte de connexion bloqué (réversible) + sessions fermées ; la fiche employé et tout l'historique restent.
do $$
declare v_c int; v_user uuid;
begin
  select count(*), min(user_id::text)::uuid into v_c, v_user from public.employees where lower(first_name) like 'ghita%';
  if v_c <> 1 then raise notice 'Retrait accès : % fiche(s) trouvée(s)', v_c; return; end if;
  if v_user is null then raise notice 'Retrait accès : pas de compte de connexion'; return; end if;
  update auth.users set banned_until = 'infinity' where id = v_user;
  delete from auth.sessions where user_id = v_user;
  delete from auth.refresh_tokens where user_id = v_user::text;
  raise notice 'Retrait accès : fait';
exception when others then
  raise notice 'Retrait accès : impossible (%)', sqlerrm;
end $$;
