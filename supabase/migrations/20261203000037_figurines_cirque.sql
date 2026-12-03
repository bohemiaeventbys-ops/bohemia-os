-- BOHEMIA OS : la fenêtre mauve rayée va dans Princesse (3 déc). On retire les 2 photos Cirque importées le 3 déc ;
-- elles sont renvoyées triées (décor -> Cirque, fenêtre -> Princesse).
delete from public.figurine_photos p using public.figurine_themes t
where p.theme_id = t.id and t.kind = 'theme' and lower(trim(t.name)) = 'cirque'
  and p.path like '%/import-%' and p.created_at >= '2026-12-03 15:00+00' and p.created_at < '2026-12-03 15:30+00';
