-- Awane 0002 et Magy Print F-2026-0386 : HT viré, reste (TVA) payé en cash (confirmé le 8 déc).
update public.expenses
set reconcile = 'banque',
    notes = 'HT viré par banque + TVA payée en CASH (confirmé 8 déc).'
where legacy_id in ('rappro-03592594d6398376', 'rappro-dca1deebd5cf3780');
