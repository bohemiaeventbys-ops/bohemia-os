// Données FICTIVES pour tester Bohemia OS en local (jamais sur la vraie base).
// Usage : node scripts/test/seed-fictif.mjs   (lit .env.local)
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const url = env.NEXT_PUBLIC_SUPABASE_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) throw new Error("Refus : ce script ne tourne que sur une base locale.");
const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const PASS = "Test-Bohemia-2026";
const ok = (r, what) => { if (r.error) throw new Error(`${what} : ${r.error.message}`); return r.data; };

async function user(email, first, last, role, dept, perms = []) {
  const { data: list } = await db.auth.admin.listUsers();
  let u = list.users.find((x) => x.email === email);
  if (!u) u = ok(await db.auth.admin.createUser({ email, password: PASS, email_confirm: true }), "compte " + email).user;
  const d = dept ? ok(await db.from("departments").select("id").eq("code", dept).single(), "dept").id : null;
  let emp = (await db.from("employees").select("id").eq("first_name", first).maybeSingle()).data;
  if (emp) ok(await db.from("employees").update({ user_id: u.id, email, role, department_id: d, last_name: last, status: "actif" }).eq("id", emp.id), "employé");
  else emp = ok(await db.from("employees").insert({ user_id: u.id, email, first_name: first, last_name: last, role, department_id: d }).select("id").single(), "employé");
  for (const p of perms) ok(await db.from("employee_permissions").upsert({ employee_id: emp.id, permission: p, granted: true }), "perm");
  return emp.id;
}

const owner = await user("direction@test.local", "Nadia", "Test", "admin", null);
await db.from("finance_owner").upsert({ employee_id: owner });
const douae = await user("douae@test.local", "Douae", "Test", "manager", "COM", ["quotes.make", "clients.manage", "events.manage"]);
const ayman = await user("ayman@test.local", "Ayman", "Test", "employee", "DEP", ["stock.move", "stock.manage"]);
const chauffeur = await user("chauffeur@test.local", "Mohamed", "Chauffeur", "employee", "TRA", []);
const install = await user("installateur@test.local", "Si Mohamed", "Installateur", "employee", "FLD", []);
const infog = await user("infographiste@test.local", "Khaoula", "Test", "employee", "GRA", ["design.manage"]);
const aymane = await user("aymane@test.local", "Aymane", "Magasinier", "employee", "DEP", []);
// Le chauffeur ne doit pas pouvoir déplacer le stock (droits « employé » simples)
await db.from("employee_permissions").upsert({ employee_id: chauffeur, permission: "stock.move", granted: false });
await db.from("employee_permissions").upsert({ employee_id: install, permission: "stock.move", granted: false });

// Cliente fictive + événement + devis + contrat
let client = (await db.from("clients").select("id").eq("name", "Salma Fictive").maybeSingle()).data;
if (!client) client = ok(await db.from("clients").insert({ name: "Salma Fictive", contact_name: "Salma", phone: "06 61 23 45 67", whatsapp: "+212 661-234567", email: "salma.fictive@example.com", city: "Casablanca" }).select("id").single(), "client");
const date = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
let ev = (await db.from("events").select("id").eq("name", "TEST Anniversaire Lina 6 ans").maybeSingle()).data;
if (!ev) ev = ok(await db.from("events").insert({
  name: "TEST Anniversaire Lina 6 ans", event_type: "anniversaire", status: "confirme", client_id: client.id, client_name: "Salma Fictive",
  client_phone: "0661234567", event_date: date, address: "Villa fictive, 12 rue des Tests, Casablanca", manager_id: douae, created_by: owner,
}).select("id").single(), "événement");
for (const e of [chauffeur, install, ayman]) await db.from("event_team").upsert({ event_id: ev.id, employee_id: e }, { onConflict: "event_id,employee_id" });

let q = (await db.from("quotes").select("id").eq("event_id", ev.id).maybeSingle()).data;
if (!q) {
  q = ok(await db.from("quotes").insert({ number: "DV-TEST-001", event_id: ev.id, client_id: client.id, title: "Décor anniversaire Stitch", status: "envoye", vat_rate: 20, deposit_pct: 50 }).select("id").single(), "devis");
  ok(await db.from("quote_lines").insert([
    { quote_id: q.id, section: "Décoration", label: "Arche de ballons Stitch", details: "Bleu, rose, blanc", qty: 1, unit_price: 2500, sort_order: 1 },
    { quote_id: q.id, section: "Mobilier", label: "Table enfants + 20 chaises", qty: 1, unit_price: 1200, sort_order: 2 },
    { quote_id: q.id, section: "Animation", label: "Atelier maquillage", qty: 20, unit_price: 50, sort_order: 3 },
  ]), "lignes");
  await db.from("quotes").update({ subtotal_mad: 4700, vat_mad: 940, total_mad: 5640 }).eq("id", q.id);
}
let c = (await db.from("contracts").select("id").eq("event_id", ev.id).maybeSingle()).data;
if (!c) c = ok(await db.from("contracts").insert({ number: "CT-TEST-001", quote_id: q.id, event_id: ev.id, client_id: client.id, body: "1. Objet. Contrat fictif de test.\n\n2. Paiement. Acompte de 50 %.", total_mad: 5640 }).select("id").single(), "contrat");

// Mobilier fictif : chaises (lot) + arche (suivie à l'unité), réservés sur l'événement ; un 2e événement réserve la même arche (conflit)
async function item(name, qty, units) {
  let it = (await db.from("stock_items").select("id, ref_code").eq("name", name).maybeSingle()).data;
  if (!it) it = ok(await db.from("stock_items").insert({ name, qty_good: qty, track_units: units }).select("id, ref_code").single(), "article");
  if (units) for (let n = 1; n <= qty; n++) await db.from("stock_units").upsert({ item_id: it.id, ref_code: `${it.ref_code}-${String(n).padStart(2, "0")}`, num: n }, { onConflict: "item_id,num" });
  return it;
}
const chaises = await item("TEST Chaise Tiffany blanche", 30, false);
const arche = await item("TEST Arche ronde dorée", 2, true);
await db.from("event_items").upsert([{ event_id: ev.id, item_id: chaises.id, qty: 3 }, { event_id: ev.id, item_id: arche.id, qty: 2 }], { onConflict: "event_id,item_id", ignoreDuplicates: true });
let ev2 = (await db.from("events").select("id").eq("name", "TEST Mariage même jour").maybeSingle()).data;
if (!ev2) ev2 = ok(await db.from("events").insert({ name: "TEST Mariage même jour", event_type: "mariage", status: "confirme", event_date: date, created_by: owner }).select("id").single(), "événement 2");
await db.from("event_items").upsert([{ event_id: ev2.id, item_id: arche.id, qty: 1 }], { onConflict: "event_id,item_id", ignoreDuplicates: true });

console.log(JSON.stringify({ owner, douae, ayman, chauffeur, install, infog, aymane, client: client.id, event: ev.id, quote: q.id, contract: c.id, event2: ev2.id, chaises: chaises.ref_code, arche: arche.ref_code, password: PASS }, null, 1));
