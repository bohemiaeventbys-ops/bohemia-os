-- 13 déc : cachet + signature de la société (image envoyée par la propriétaire dans Paramètres), imprimé sur les factures ;
-- mode de règlement de la facture (Virement, Chèque, Espèces, Carte).
alter table public.company_settings add column if not exists stamp_path text;
alter table public.invoices add column if not exists payment_method text;
-- Stockage privé (aucune règle d'accès : seul le serveur lit et écrit, puis donne un lien signé).
insert into storage.buckets (id, name, public, file_size_limit) values ('company-assets', 'company-assets', false, 5242880)
on conflict (id) do nothing;
