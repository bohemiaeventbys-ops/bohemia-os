-- record_birthday_sale : utilisable aussi par la direction depuis la console (pas d'utilisateur connecté).
do $$
declare v text;
begin
  v := pg_get_functiondef('public.record_birthday_sale(uuid, numeric, numeric)'::regprocedure);
  v := replace(v, 'if not public.has_perm(''finance.view'') then', 'if auth.uid() is not null and not public.has_perm(''finance.view'') then');
  execute v;
end $$;
