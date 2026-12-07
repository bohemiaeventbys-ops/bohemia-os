/**
 * Liste les textes de l'interface qui n'ont pas encore de traduction arabe.
 * Lancer depuis la racine du projet : node scripts/i18n/missing.cjs
 * Puis ajouter les lignes manquantes dans src/lib/ar-dict.ts.
 */
const ts = require(require('path').join(process.cwd(),'node_modules/typescript'));
const fs = require('fs'), path = require('path');
const root = process.cwd();
const files = [];
(function walk(d){ for (const f of fs.readdirSync(d)) { const p=path.join(d,f); const s=fs.statSync(p); if(s.isDirectory()) walk(p); else if(/\.(tsx?|)$/.test(f) && /\.tsx?$/.test(f)) files.push(p);} })(path.join(root,'src'));
const strs = new Map(), tpls = new Map();
const CLASSY = /(^|\s)(-?[a-z]+(-[a-z0-9.\/\[\]%#]+)+|flex|grid|block|hidden|inline|relative|absolute|truncate|italic|underline|uppercase|sr-only|shrink-0|grow)(\s|$)/;
function looksText(s){
  s = s.trim();
  if (s.length < 2) return false;
  if (!/[A-Za-zÀ-ÿ]/.test(s)) return false;
  if (/^[a-z0-9_.\-\/:@#?=&%]+$/.test(s) && !/[à-ÿ]/.test(s)) return false; // identifiers, paths, keys
  if (/^[A-Z0-9_]+$/.test(s)) return false;
  if (/^(https?:|\/|\.\/|@\/|#)/.test(s)) return false;
  if (CLASSY.test(s) && !/[À-ÿ]/.test(s) && s.split(/\s+/).every(w=>/^[!-]?[a-z0-9:\[\]\-\/.%#_()]+$/.test(w))) return false;
  if (/^(select|insert|update|delete)\b/i.test(s) && /,|\*|\(/.test(s)) return false;
  if (/^[a-z_]+(\([^)]*\))?(,\s*[a-z_*]+(\([^)]*\))?)*$/.test(s)) return false; // supabase selects
  if (/^[\w.-]+\.(png|jpe?g|svg|pdf|css|js|webp|xlsx|csv)$/i.test(s)) return false;
  if (/^(Africa\/|fr-FR|ar-MA|en-|application\/|image\/|text\/)/.test(s)) return false;
  if (/^[a-z]+([A-Z][a-z]+)+$/.test(s)) return false; // camelCase
  if (/^[a-z][a-z0-9]*(\.[a-zA-Z0-9_\-]+)+$/.test(s)) return false; // keys like nav.x
  if (/^[a-z_]+(\.[a-z_]+)?\.(eq|neq|in|is|ilike|gte|lte)\./.test(s)) return false;
  return true;
}
function dec(s){return s.replace(/&apos;/g,"'").replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&nbsp;/g,'\u00a0').replace(/&lt;/g,'<').replace(/&gt;/g,'>');}
function add(map, s, f){ s=dec(s).replace(/\s+/g,' ').trim(); if(!s) return; if(!map.has(s)) map.set(s,new Set()); map.get(s).add(path.relative(root,f)); }
for (const f of files) {
  if (f.includes('/lib/i18n.ts')) continue;
  const src = ts.createSourceFile(f, fs.readFileSync(f,'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  (function visit(n){
    if (ts.isImportDeclaration(n)||ts.isExportDeclaration(n)) return;
    if (ts.isJsxText(n)) { if (looksText(n.text)) add(strs, n.text, f); }
    else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const p = n.parent;
      if (p && ts.isJsxAttribute(p) && ['className','href','src','type','name','id','key','method','encType','accept','autoComplete','inputMode','pattern','target','rel','role','htmlFor','form','variant','tone','size','color','icon','dir','lang'].includes(p.name.getText())) {}
      else if (p && (ts.isElementAccessExpression(p) || ts.isLiteralTypeNode(p))) {}
      else if (p && ts.isCallExpression(p) && /\.(from|select|eq|in|order|rpc|neq|is|gte|lte|lt|gt|or|match|ilike|like|storage|bucket|upload|getPublicUrl|get|set|delete|has|startsWith|includes|split|join|replace|padStart|toLocaleDateString|toLocaleString|createElement|getAll|querySelector|addEventListener|removeEventListener|on)$/.test(p.expression.getText().slice(-30).replace(/^[^.]*/,'')) && p.arguments[0]===n) {}
      else if (p && ts.isCallExpression(p) && ['cn','clsx','redirect','revalidatePath','fetch','require','Intl.DateTimeFormat','Intl.NumberFormat','can','hasPerm','requirePerm'].includes(p.expression.getText())) {}
      else if (p && ts.isPropertyAssignment(p) && p.name===n) {}
      else if (p && ts.isBinaryExpression(p) && /^[=!]==?$/.test(p.operatorToken.getText())) {}
      else if (p && ts.isCaseClause(p)) {}
      else if (looksText(n.text)) add(strs, n.text, f);
    }
    else if (ts.isTemplateExpression(n)) {
      let pat = n.head.text, k=0; for (const sp of n.templateSpans){ pat += `{${k++}}` + sp.literal.text; }
      const p=n.parent;
      if (p && ts.isCallExpression(p) && ['cn','clsx','redirect','revalidatePath','fetch'].includes(p.expression.getText())) {}
      else if (p && ts.isJsxExpression(p) && p.parent && ts.isJsxAttribute(p.parent) && ['className','href','src','key','id','style'].includes(p.parent.name.getText())) {}
      else { const rest=pat.replace(/\{\d+\}/g,' '); if (looksText(rest) && /[A-Za-zÀ-ÿ]{3,}/.test(rest) && !/(^|[^a-z])(eq|in|is|ilike|neq|gte|lte)\.|T\d\d:|^[\s\/?=&.#:a-z_-]*$/.test(pat)) add(tpls, pat, f); }
    }
    ts.forEachChild(n, visit);
  })(src);
}
// Compare avec le dictionnaire src/lib/ar-dict.ts et affiche ce qui n'est pas encore traduit.
const dictSrc = fs.readFileSync(path.join(root, 'src/lib/ar-dict.ts'), 'utf8');
const known = new Set([...dictSrc.matchAll(/^\s+("(?:[^"\\]|\\.)*"):/gm)].map(m => JSON.parse(m[1])).concat([...dictSrc.matchAll(/^\s+\[("(?:[^"\\]|\\.)*"),/gm)].map(m => JSON.parse(m[1]))));
const miss = [...strs.keys(), ...tpls.keys()].filter(s => !known.has(s));
for (const s of miss) console.log(`${(strs.get(s) || tpls.get(s)) ? [...(strs.get(s) || tpls.get(s))][0] : ''} | ${s}`);
console.error(`${miss.length} texte(s) sans traduction arabe.`);
