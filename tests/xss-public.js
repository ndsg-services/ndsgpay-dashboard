// Test « textes piégés » des pages PUBLIQUES invite.html (lien d'invitation) et status.html (état du service).
// invite.html affiche le nom du commerce, le rôle et l'e-mail venus du serveur ; status.html affiche un message d'erreur réseau.
const { JSDOM, VirtualConsole } = require('jsdom'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..'); const log = console.log.bind(console); const flush = (ms = 80) => new Promise((r) => setTimeout(r, ms));
const INVITE = fs.readFileSync(process.env.INVITE_HTML || path.join(ROOT, 'invite.html'), 'utf8');
const STATUS = fs.readFileSync(process.env.STATUS_HTML || path.join(ROOT, 'status.html'), 'utf8');
let total = 0; let ok = 0; const fails = [];
const check = (n, c, d) => { total++; if (c) ok++; else fails.push(n + (d !== undefined ? ' — ' + JSON.stringify(d) : '')); };
const X = '<img src=x onerror="window.__vole=(window.__vole||0)+1">';
function load(html, url, fetchImpl) {
  const vc = new VirtualConsole(); vc.on('jsdomError', () => {});
  return new JSDOM(html, { url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, beforeParse(win) { win.fetch = fetchImpl; win.scrollTo = () => {}; } }).window;
}
const json = (o) => async () => ({ ok: true, status: 200, json: async () => o });
function bad(win, sel) { const box = win.document.querySelector(sel); const nodes = box ? box.querySelectorAll('img, script, iframe, svg, [onerror], [onload]') : []; return { box, nodes: [...nodes] }; }
(async () => {
  // invite.html
  let win = load(INVITE, 'https://ndsgpay.ndsgservices.com/invite.html?token=abc', json({ success: true, merchantName: X, role: X, email: X })); await flush();
  let r = bad(win, '#invite-info'); check('invite : aucun élément piégé créé', r.box && r.nodes.length === 0, r.nodes.map((e) => e.outerHTML.slice(0, 60)));
  r.nodes.forEach((e) => e.dispatchEvent(new win.Event('error'))); check('invite : le code du pirate ne s\'exécute pas', win.__vole === undefined, win.__vole);
  check('invite : le texte piégé est affiché tel quel (3 fois)', r.box && r.box.textContent.split('<img src=x').length - 1 === 3, r.box && r.box.textContent);
  win = load(INVITE, 'https://ndsgpay.ndsgservices.com/invite.html?token=abc', json({ success: true, merchantName: 'Boutique Chez Marie', role: 'Caissier', email: 'marie@exemple.ga' })); await flush();
  const t = win.document.getElementById('invite-info').textContent;
  check('invite : un vrai message s\'affiche normalement', t === 'Vous êtes invité(e) à rejoindre Boutique Chez Marie en tant que Caissier.marie@exemple.ga', t);
  check('invite : le nom et le rôle restent en gras', win.document.querySelectorAll('#invite-info strong').length === 2);
  let seen = ''; win = load(INVITE, 'https://ndsgpay.ndsgservices.com/invite.html?token=' + encodeURIComponent('a&b=c d'), async (u) => { seen = u; return { ok: true, json: async () => ({ success: false, error: 'x' }) }; }); await flush();
  check('invite : le jeton du lien est encodé dans la requête', /token=a%26b%3Dc%20d$/.test(seen), seen);
  // status.html
  win = load(STATUS, 'https://ndsgpay.ndsgservices.com/status.html', async () => { throw new Error(X); }); await flush(200);
  r = bad(win, '#operators-card'); check('status : aucun élément piégé dans le message d\'erreur', r.box && r.nodes.length === 0, r.nodes.map((e) => e.outerHTML.slice(0, 60)));
  r.nodes.forEach((e) => e.dispatchEvent(new win.Event('error'))); check('status : le code du pirate ne s\'exécute pas', win.__vole === undefined, win.__vole);
  check('status : le message est affiché tel quel', r.box && r.box.textContent.includes('Erreur : <img src=x'), r.box && r.box.textContent);
  win = load(STATUS, 'https://ndsgpay.ndsgservices.com/status.html', async () => { throw new Error('Failed to fetch'); }); await flush(200);
  check('status : un message normal s\'affiche', win.document.getElementById('operators-card').textContent.includes('Erreur : Failed to fetch'), win.document.getElementById('operators-card').textContent);
  log(`${ok} / ${total} vérifications réussies`); if (ok !== total) fails.forEach((f) => log('  ✗ ' + f)); process.exit(ok === total ? 0 : 1);
})().catch((e) => { log('ERREUR', e && e.stack || e); process.exit(2); });
