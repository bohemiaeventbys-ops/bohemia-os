/** Collaboration influenceuse : montants et échéancier (partagé page + PDF). */
export type Collab = {
  event_id: string; instagram: string | null; total_cost: number; client_amount: number;
  pct1: number; pct2: number; pct3: number; paid1_on: string | null; paid2_on: string | null; paid3_on: string | null;
  our_work: string | null; her_part: string | null; terms: string | null; signed_on: string | null;
};

/** Échéancier : chaque part du montant payé par la cliente, payée ou non. */
export function collabSchedule(c: Collab) {
  const amount = Number(c.client_amount);
  const parts = [[c.pct1, c.paid1_on], [c.pct2, c.paid2_on], [c.pct3, c.paid3_on]] as const;
  let left = amount;
  return parts.map(([pct, paid], i) => {
    const v = i === 2 ? Math.round(left * 100) / 100 : Math.round(amount * pct) / 100;
    left -= v;
    return { n: i + 1, pct, amount: v, paid };
  });
}

