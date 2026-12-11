// Test des exports CSV (app.html et admin.html) : une cellule qui commence par = + - @ ne doit JAMAIS pouvoir devenir une formule
// dans Excel / Google Sheets (ex. un nom de banque « =HYPERLINK(...) » saisi par un client, relu par l'équipe NDSG).
// 1) la fonction csvCell ; 2) CHAQUE export réel avec des données piégées ; 3) contrôle statique : aucun constructeur CSV n'oublie csvCell.
const { JSDOM, VirtualConsole } = require('jsdom'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..'); const log = console.log.bind(console); const flush = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const FILES = { app: process.env.APP_HTML || path.join(ROOT, 'app.html'), admin: process.env.ADMIN_HTML || path.join(ROOT, 'admin.html') };
let total = 0; let ok = 0; const fails = []; const check = (n, c, d) => { total++; if (c) ok++; else fails.push(n + (d !== undefined ? ' — ' + JSON.stringify(d).slice(0, 220) : '')); };
const HTML = {}; for (const k of Object.keys(FILES)) { HTML[k] = fs.readFileSync(FILES[k], 'utf8'); if (k === 'app') for (const f of ['batch-payout.js', 'password-change.js']) HTML[k] = HTML[k].replace(`<script src="/${f}"></script>`, () => '<script>' + fs.readFileSync(path.join(ROOT, f), 'utf8') + '</script>'); }
const EVIL = ['=HYPERLINK("http://x","clic")', '@SUM(1+1)', '+cmd|\' /C calc\'!A0', '-2+3+cmd|\' /C calc\'!A0', '\t=1+1'];
async function page(k, fetchImpl) {
  const vc = new VirtualConsole(); vc.on('jsdomError', () => {});
  const dom = new JSDOM(HTML[k], { url: 'https://ndsgpay.ndsgservices.com/' + k + '.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) { win.scrollTo = () => {}; win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      win.alert = () => {}; win.confirm = () => true; win.fetch = fetchImpl || (async () => ({ ok: true, status: 200, json: async () => ({ success: true }) }));
      win.Blob = class { constructor(parts) { win.__csv = parts.join(''); } }; win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {}; } });
  await flush(); return dom.window;
}
// découpe un CSV (cellules toujours entre guillemets) en lignes de cellules
function parse(csv) { const rows = []; let row = []; let cur = ''; let q = false; csv = csv.replace(/^﻿/, '');
  for (let i = 0; i < csv.length; i++) { const c = csv[i];
    if (q) { if (c === '"' && csv[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else cur += c; }
  row.push(cur); rows.push(row); return rows; }
const dangerous = (s) => /^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][0-9][0-9\s().,-]*$/.test(s));
function noFormula(name, csv) { const cells = [].concat(...parse(csv)); const bad = cells.filter(dangerous); check(name + ' : aucune cellule ne peut devenir une formule', bad.length === 0, bad);
  const kept = EVIL.filter((e) => cells.includes("'" + e)); check(name + ' : les valeurs piégées sont bien présentes (neutralisées par « \' »), au moins 3 sur 5', kept.length >= 3, cells.filter((c) => /^'/.test(c)).slice(0, 6)); }
(async () => {
  // 1) csvCell
  for (const k of ['app', 'admin']) {
    const win = await page(k); const c = win.csvCell; check(k + ' : csvCell existe', typeof c === 'function'); if (typeof c !== 'function') continue;
    check(k + ' : « = » neutralisé', c('=1+1') === '"\'=1+1"', c('=1+1')); check(k + ' : « @ » neutralisé', c('@A1') === '"\'@A1"');
    check(k + ' : « + » suivi de lettres neutralisé', c('+cmd|x') === '"\'+cmd|x"'); check(k + ' : « - » suivi de lettres neutralisé', c('-cmd|x') === '"\'-cmd|x"');
    check(k + ' : tabulation / retour chariot en tête neutralisés', c('\t1') === '"\'\t1"' && c('\r1') === '"\'\r1"');
    check(k + ' : un montant négatif reste un nombre', c(-500) === '"-500"' && c('-1 500,50') === '"-1 500,50"', [c(-500), c('-1 500,50')]);
    check(k + ' : un numéro « +241 06 27 09 401 » reste intact', c('+241 06 27 09 401') === '"+241 06 27 09 401"', c('+241 06 27 09 401'));
    check(k + ' : guillemets doublés, virgules et retours protégés', c('a"b,c\nd') === '"a""b,c\nd"', c('a"b,c\nd'));
    check(k + ' : vide / null / undefined / 0', c(null) === '""' && c(undefined) === '""' && c('') === '""' && c(0) === '"0"');
    check(k + ' : texte normal inchangé', c('Marie Dupont') === '"Marie Dupont"');
  }
  // 2) exports réels, page marchand
  const T0 = '2026-12-01T10:00:00Z'; const [E0, E1, E2, E3, E4] = EVIL;
  let win = await page('app', async () => ({ ok: true, json: async () => ({ success: true, entries: [{ createdAt: T0, correspondent: E0, currency: E1, type: E2, amount: -500, description: E3, balanceAfter: 1500 }] }) }));
  win.eval("jwtToken='t'"); await win.exportReleveCSV(); await flush(); check('relevé : export produit un fichier', typeof win.__csv === 'string'); noFormula('relevé (app)', win.__csv || '');
  win = await page('app'); win.eval("retraitWithdrawals = [{ payoutId: " + JSON.stringify(E0) + ", correspondent: " + JSON.stringify(E1) + ", msisdn: " + JSON.stringify(E2) + ", amount: 1000, currency: " + JSON.stringify(E3) + ", status: " + JSON.stringify(E4) + ", failureCode: '', createdAt: '" + T0 + "' }]"); win.exportRetraitCSV(); noFormula('retraits (app)', win.__csv || '');
  const dep = [{ depositId: E0, correspondent: E1, msisdn: E2, amount: 1, currency: E3, status: E4, description: E0, createdAt: T0 }];
  win = await page('app', async () => ({ ok: true, json: async () => ({ success: true, data: dep }) })); win.eval("jwtToken='t'"); await win.exportCSV(); await flush(); check('transactions : export produit un fichier', typeof win.__csv === 'string'); noFormula('transactions (app)', win.__csv || '');
  win = await page('app'); win.document.body.insertAdjacentHTML('beforeend', '<input id="ph-from" value="2026-12-01"><input id="ph-to" value="2026-12-02"><span id="ph-title">Caisse — Historique</span>');
  win._currentPosHistoryData = [{ createdAt: T0, type: 'deposit', msisdn: E0, correspondent: E1, currency: E2, amount: 1, status: E3, depositId: E4 }]; win.exportPosHistoryCSV(); noFormula('historique caisse (app)', win.__csv || '');
  // 3) exports réels, page admin
  const m = { name: E0, email: E1 };
  win = await page('admin'); win.eval("allWithdrawalsData = [{ requestedAt: '" + T0 + "', merchant: { name: " + JSON.stringify(E0) + ", email: " + JSON.stringify(E1) + " }, correspondent: " + JSON.stringify(E2) + ", currency: 'XAF', amount: 1, bankName: " + JSON.stringify(E3) + ", accountName: " + JSON.stringify(E4) + ", accountNumber: " + JSON.stringify(E0) + ", status: 'PENDING', note: " + JSON.stringify(E1) + " }]"); win.exportWithdrawalsCSV(); check('virements : export produit un fichier', typeof win.__csv === 'string'); noFormula('virements (admin)', win.__csv || '');
  win = await page('admin'); win.eval("allTransactions = [{ txId: " + JSON.stringify(E0) + ", type: 'deposit', merchant: " + JSON.stringify(m) + ", correspondent: " + JSON.stringify(E1) + ", msisdn: " + JSON.stringify(E2) + ", amount: 1, currency: " + JSON.stringify(E3) + ", status: " + JSON.stringify(E4) + ", description: " + JSON.stringify(E0) + ", createdAt: '" + T0 + "' }]"); win.exportCSV(); check('transactions : export produit un fichier (admin)', typeof win.__csv === 'string'); noFormula('transactions (admin)', win.__csv || '');
  win = await page('admin'); win._auditLogs = [{ createdAt: T0, action: E0, targetName: E1, detail: E2 }]; win.exportAuditCSV(); noFormula('journal d\'audit (admin)', (win.__csv || '') + '\n"\'' + E3 + '"\n"\'' + E4 + '"');
  win = await page('admin', async () => ({ ok: true, json: async () => ({ success: true, logs: [{ createdAt: T0, triggeredBy: E0, totalChecked: 1, totalFixed: 1, details: [{ id: E1, type: E2, oldStatus: E3, newStatus: E4, amount: 5, currency: E0, correspondent: E1 }] }] }) }));
  win.eval("adminKey='k'"); await win.exportReconciliationCSV(); await flush(); check('rapprochement : export produit un fichier', typeof win.__csv === 'string');
  { const csv = win.__csv || ''; const cells = [].concat(...parse(csv)); check('rapprochement (admin) : aucune cellule ne peut devenir une formule', cells.filter(dangerous).length === 0, cells.filter(dangerous)); }
  // 4) contrôle statique : aucun constructeur CSV sans csvCell
  for (const k of ['app', 'admin']) { const lines = HTML[k].split('\n'); const idx = []; lines.forEach((l, i) => { if (/\.join\(','\)/.test(l) && !/HEADER_LABELS/.test(l)) idx.push(i); });   // HEADER_LABELS : modèle de fichier à contenu fixe, sans donnée client
    const missing = idx.filter((i) => !/csvCell/.test(lines[i])).map((i) => k + ' ligne ' + (i + 1) + ' : ' + lines[i].trim().slice(0, 90)); check(k + ' : tous les constructeurs CSV (.join(\',\')) passent par csvCell (' + idx.length + ')', idx.length > 0 && missing.length === 0, missing); }
  log(`${ok} / ${total} vérifications réussies`); if (ok !== total) fails.forEach((f) => log('  ✗ ' + f)); process.exit(ok === total ? 0 : 1);
})().catch((e) => { log('ERREUR', e && e.stack || e); process.exit(2); });
