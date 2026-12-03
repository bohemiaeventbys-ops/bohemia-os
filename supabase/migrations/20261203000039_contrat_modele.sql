-- BOHEMIA OS : contrat client sur le modèle de la propriétaire (« Contrat de prestation & location », 3 déc)
-- - contracts.fields : cases du contrat modifiées à la main (thème, horaires DJ, reprise matériel…)
-- - conditions 1 à 7 de son modèle : deviennent le texte par défaut, et remplacent l'ancien texte des contrats pas encore envoyés.
alter table public.contracts add column if not exists fields jsonb not null default '{}'::jsonb;

update public.company_settings set contract_terms = '1. Réservation et paiement. Réservation confirmée après signature et encaissement de 50 % du total. Solde de 50 % en espèces à la livraison, immédiatement avant le démarrage de l’événement, contre reçu. À défaut, le démarrage peut être suspendu après rappel au client.

2. Installation et horaires. Pour un anniversaire à 14 h : livraison et installation entre 9 h et 12 h, décor prêt au plus tard à 12 h ; DJ et animation de 14 h à 18 h. En été, pour un début à 15 h : fin à 19 h maximum. Toute autre plage est précisée ci-dessus ; prolongation uniquement sur accord écrit et tarif accepté.

3. Décor et stands. Le devis et le visuel référencés définissent les éléments et quantités inclus. Toute substitution significative ou prestation supplémentaire exige l’accord écrit du client. Les stands servent le nombre de personnes et la durée réservés ; tout dépassement est soumis à disponibilité et accord tarifaire préalable.

4. Location et restitution. Le matériel et les figurines restent la propriété de Bohemia Events, sauf vente expressément prévue. Une figurine peut être conservée avec accord préalable, au prix de **200 DH par figurine**. Aucun autre élément ne peut être emporté. Inventaire contradictoire à la remise et à la reprise ; perte ou casse imputable au client facturée au coût justifié de réparation ou remplacement, hors usure normale.

5. Accès et équipe. Le client assure un accès libre, un espace dégagé et les branchements convenus. Pour garantir un rendu soigné et respecter les délais, l’équipe dispose d’un espace de travail serein ; les demandes passent par un interlocuteur unique. En extérieur, une solution abritée est convenue en cas d’intempéries. Les enfants restent sous la surveillance d’un adulte responsable.

6. Gâteau et douceurs. Leur état apparent est vérifié ensemble à la remise ; les réserves sont notées immédiatement. Les consignes de conservation sont communiquées. Bohemia ne répond pas des dommages ultérieurs dus à la chaleur, au stockage ou aux manipulations du client ou de tiers ; ses propres fautes et défauts initiaux restent couverts. Allergies à signaler avant validation. Bougie offerte selon disponibilité, non garantie sauf mention au devis : prévoir une bougie de secours.

7. Modification, annulation et litige. Toute demande est faite par écrit ; report selon disponibilité et accord. En cas d’annulation du client, seuls les frais engagés non récupérables et prestations réalisées, justifiés, sont retenus ; le surplus est remboursé. Si Bohemia annule, les sommes des prestations non exécutées sont remboursées, sans limiter les droits légaux. En cas de force majeure, recherche d’un report ou règlement des prestations non exécutées selon la loi. Réclamation au contact indiqué ; recherche amiable, puis juridiction compétente. Droit marocain et droits impératifs du consommateur applicables.'
where contract_terms like 'Article 1 — Objet%';

update public.contracts set body = (select contract_terms from public.company_settings limit 1)
where status = 'brouillon' and body like 'Article 1 — Objet%'
  and (select contract_terms from public.company_settings limit 1) like '1. Réservation%';
