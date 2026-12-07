"use client";

import { useEffect } from "react";

/**
 * Quand l'arabe est choisi : traduit TOUT le texte de l'interface à l'écran (titres, onglets, boutons,
 * catégories, messages, champs « placeholder », bulles d'aide…) grâce au dictionnaire lib/ar-dict.ts.
 *
 * - Les données saisies (noms d'articles, clients…) restent telles quelles, sauf si elles sont
 *   identiques à un texte de l'interface.
 * - Les documents officiels (devis, factures, contrats, bulletins, attestations) restent en français :
 *   ils sont marqués translate="no".
 * - On attend que React ait « pris en main » un morceau de page avant de le traduire, pour ne pas
 *   perturber le chargement.
 */

type Dict = { AR_STRINGS: Record<string, string>; AR_TEMPLATES: [string, string][] };

const SKIP_SELECTOR = '[translate="no"],[data-no-ar],textarea,script,style,noscript,code,pre,title,template,[hidden],[contenteditable="true"]';
// Pour les attributs (placeholder…), une zone de texte se traduit aussi.
const SKIP_ATTR_SELECTOR = '[translate="no"],[data-no-ar],script,style,noscript,[contenteditable="true"]';
const ATTRS = ["placeholder", "title", "aria-label", "alt"] as const;
const LETTER = /[A-Za-zÀ-ÿ]/;
// Ponctuation, symboles, chiffres et emojis autour d'un texte : on les garde et on traduit le cœur.
const AFFIX_START = /^[\s\p{P}\p{S}\d ‍️]+/u;
const AFFIX_END = /[\s\p{P}\p{S}\d ‍️]+$/u;

const DATE_WORDS: Record<string, string> = {
  lundi: "الاثنين", mardi: "الثلاثاء", mercredi: "الأربعاء", jeudi: "الخميس", vendredi: "الجمعة", samedi: "السبت", dimanche: "الأحد",
  "lun.": "الاثنين", "mar.": "الثلاثاء", "mer.": "الأربعاء", "jeu.": "الخميس", "ven.": "الجمعة", "sam.": "السبت", "dim.": "الأحد",
  lun: "الاثنين", mer: "الأربعاء", jeu: "الخميس", ven: "الجمعة", sam: "السبت", dim: "الأحد",
  janvier: "يناير", février: "فبراير", mars: "مارس", avril: "أبريل", mai: "ماي", juin: "يونيو", juillet: "يوليوز",
  août: "غشت", septembre: "شتنبر", octobre: "أكتوبر", novembre: "نونبر", décembre: "دجنبر",
  "janv.": "يناير", "févr.": "فبراير", "avr.": "أبريل", "juil.": "يوليوز", "sept.": "شتنبر", "oct.": "أكتوبر", "nov.": "نونبر", "déc.": "دجنبر",
  janv: "يناير", févr: "فبراير", avr: "أبريل", juil: "يوليوز", sept: "شتنبر", oct: "أكتوبر", nov: "نونبر", déc: "دجنبر",
  à: "على", au: "إلى", du: "من", le: "", de: "من", et: "و", h: "h",
};
const DATE_ANCHOR = /^(lun|mar|mer|jeu|ven|sam|dim|janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)/;

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function makeTranslate({ AR_STRINGS, AR_TEMPLATES }: Dict) {
  const exact = new Map<string, string>();
  const lower = new Map<string, string>();
  for (const [fr, ar] of Object.entries(AR_STRINGS)) {
    exact.set(fr, ar);
    lower.set(fr.toLowerCase(), ar);
  }
  const templates = AR_TEMPLATES.map(([fr, ar]) => {
    const order: number[] = [];
    const src = fr.split(/(\{\d+\})/).map((p) => {
      const m = p.match(/^\{(\d+)\}$/);
      if (m) { order.push(Number(m[1])); return "(.+?)"; }
      return escapeRe(p);
    }).join("");
    const literal = fr.replace(/\{\d+\}/g, "").length;
    return { re: new RegExp(`^${src}$`, "su"), order, ar, literal };
  }).sort((a, b) => b.literal - a.literal);

  const cache = new Map<string, string | null>();

  function core(s: string, depth = 0): string | null {
    if (!s || !LETTER.test(s)) return null;
    const hit = exact.get(s) ?? lower.get(s.toLowerCase());
    if (hit !== undefined) return hit;
    // Modèles avec valeurs : « Semaine du {0} au {1} »…
    for (const t of templates) {
      const m = s.match(t.re);
      if (!m) continue;
      let out = t.ar;
      t.order.forEach((n, i) => {
        const v = m[i + 1];
        const tv = depth < 2 ? translate(v, depth + 1) : null;
        out = out.replace(`{${n}}`, tv ?? v);
      });
      return out;
    }
    // Dates : « Lundi 7 décembre », « lun. 7 déc. à 14:00 »…
    const words = s.split(/\s+/);
    const alpha = words.filter((w) => LETTER.test(w));
    if (alpha.length && alpha.some((w) => DATE_ANCHOR.test(w.toLowerCase()))) {
      const ok = alpha.every((w) => DATE_WORDS[w.toLowerCase().replace(/,$/, "")] !== undefined);
      if (ok) {
        return words.map((w) => {
          const k = w.toLowerCase().replace(/,$/, "");
          return LETTER.test(w) ? DATE_WORDS[k] + (w.endsWith(",") ? "،" : "") : w;
        }).filter(Boolean).join(" ");
      }
    }
    return null;
  }

  function translate(raw: string, depth = 0): string | null {
    const s = raw.replace(/\s+/g, " ").trim();
    if (!s || !LETTER.test(s)) return null;
    const cached = cache.get(s);
    if (cached !== undefined) return cached;
    let out = core(s, depth);
    if (out === null) {
      const start = s.match(AFFIX_START)?.[0] ?? "";
      const rest = s.slice(start.length);
      const end = rest.match(AFFIX_END)?.[0] ?? "";
      const mid = rest.slice(0, rest.length - end.length);
      if ((start || end) && mid) {
        const t = core(mid, depth);
        if (t !== null) out = start + t + end;
      }
    }
    if (out === null && s.includes(" · ")) {
      // « Prestataires · WhatsApp », « Titre · BOHEMIA OS »
      const parts = s.split(" · ");
      const tr = parts.map((p) => translate(p, depth + 1));
      if (tr.some((t) => t !== null)) out = parts.map((p, i) => tr[i] ?? p).join(" · ");
    }
    if (out === null && s.includes(", ")) {
      // Listes : « Mariage, Anniversaire, Baptême »
      const parts = s.split(", ");
      const tr = parts.map((p) => translate(p, depth + 1));
      if (tr.every((t) => t !== null)) out = tr.join("، ");
    }
    cache.set(s, out);
    return out;
  }

  return translate;
}

function isManagedByReact(n: Node | null): boolean {
  if (!n) return true;
  for (const k in n) if (k.startsWith("__reactFiber$")) return true;
  return false;
}

export function ArabicTranslator() {
  useEffect(() => {
    let stopped = false;
    let observer: MutationObserver | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const pending = new Set<Node>();
    const startedAt = Date.now();
    const html = document.documentElement;

    const origConfirm = window.confirm;
    const origAlert = window.alert;
    const origPrompt = window.prompt;

    import("@/lib/ar-dict").then((dict) => {
      if (stopped) return;
      const translate = makeTranslate(dict);

      const skip = (el: Element | null) => !!el?.closest(SKIP_SELECTOR);
      // Avant que React ait pris en main un morceau de page (chargement en cours), on attend un peu.
      const ready = (n: Node | null) => (n !== null && isManagedByReact(n)) || Date.now() - startedAt > 4000;

      const doText = (node: Text) => {
        const v = node.nodeValue;
        if (!v || !LETTER.test(v)) return;
        const parent = node.parentElement;
        if (skip(parent)) return;
        // Texte seul dans sa balise : React ne crée pas d'objet pour lui, on regarde la balise.
        const textReady = isManagedByReact(node) || (parent!.childNodes.length === 1 && isManagedByReact(parent));
        if (!textReady && !ready(null)) { pending.add(node); return; }
        const t = translate(v);
        if (t === null) return;
        const lead = v.match(/^\s*/)?.[0] ?? "";
        const trail = v.match(/\s*$/)?.[0] ?? "";
        const next = lead + t + trail;
        if (next !== v) node.nodeValue = next;
      };

      const doAttrs = (el: Element) => {
        if (el.closest(SKIP_ATTR_SELECTOR)) return;
        if (!ready(el)) { pending.add(el); return; }
        for (const a of ATTRS) {
          const v = el.getAttribute(a);
          if (v && LETTER.test(v)) {
            const t = translate(v);
            if (t !== null && t !== v) el.setAttribute(a, t);
          }
        }
        if (el instanceof HTMLInputElement && (el.type === "submit" || el.type === "button") && el.value && LETTER.test(el.value)) {
          const t = translate(el.value);
          if (t !== null && t !== el.value) el.value = t;
        }
      };

      const walk = (root: Node) => {
        if (root.nodeType === Node.TEXT_NODE) { doText(root as Text); return; }
        if (root.nodeType !== Node.ELEMENT_NODE) return;
        const el = root as Element;
        doAttrs(el);
        if (skip(el)) return;
        const tw = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
          acceptNode: (n) => {
            if (n.nodeType !== Node.ELEMENT_NODE) return NodeFilter.FILTER_ACCEPT;
            if ((n as Element).tagName === "TEXTAREA") { doAttrs(n as Element); return NodeFilter.FILTER_REJECT; }
            return (n as Element).matches(SKIP_SELECTOR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
          },
        });
        let n = tw.nextNode();
        while (n) {
          if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
          else doAttrs(n as Element);
          n = tw.nextNode();
        }
      };

      const scheduleRetry = () => {
        if (retryTimer || !pending.size) return;
        retryTimer = setTimeout(() => {
          retryTimer = null;
          const list = [...pending];
          pending.clear();
          for (const n of list) if (n.isConnected) walk(n);
          scheduleRetry();
        }, 120);
      };

      const doTitle = () => {
        const el = document.querySelector("title");
        if (el && !isManagedByReact(el) && !ready(null)) { setTimeout(doTitle, 300); return; }
        const t = translate(document.title);
        if (t && t !== document.title) document.title = t;
      };

      walk(document.body);
      doTitle();
      scheduleRetry();
      html.setAttribute("data-ar-ready", "");

      observer = new MutationObserver((records) => {
        for (const r of records) {
          if (r.type === "childList") {
            if (r.target.nodeName === "TITLE") { doTitle(); continue; }
            r.addedNodes.forEach((n) => walk(n));
          } else if (r.type === "characterData") {
            if (r.target.parentNode?.nodeName === "TITLE") doTitle();
            else doText(r.target as Text);
          } else if (r.type === "attributes") {
            if (r.attributeName === "hidden") walk(r.target);
            else doAttrs(r.target as Element);
          }
        }
        scheduleRetry();
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS, "value", "hidden"] });
      const titleEl = document.querySelector("title");
      if (titleEl) observer.observe(titleEl, { childList: true, characterData: true, subtree: true });

      const tr = (m: unknown) => (typeof m === "string" ? translate(m) ?? m : m);
      window.confirm = (m?: string) => origConfirm.call(window, tr(m) as string);
      window.alert = (m?: unknown) => origAlert.call(window, tr(m));
      window.prompt = (m?: string, d?: string) => origPrompt.call(window, tr(m) as string, d);
    }).catch(() => html.setAttribute("data-ar-ready", ""));

    return () => {
      stopped = true;
      observer?.disconnect();
      if (retryTimer) clearTimeout(retryTimer);
      window.confirm = origConfirm;
      window.alert = origAlert;
      window.prompt = origPrompt;
      html.removeAttribute("data-ar-ready");
    };
  }, []);
  return null;
}
