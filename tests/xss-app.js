// Test « textes piégés » de la page marchand (app.html : le VRAI fichier) dans JSDOM.
// Un employé à droits limités (caissier, Lecteur) ou un appel d'API peut placer du texte dans le nom d'un membre, le numéro d'un payeur,
// la banque d'un virement, la devise… La page doit l'AFFICHER comme du texte, jamais l'exécuter, et ne pas laisser un texte sortir
// d'un gestionnaire inline (onclick="…('valeur')").
const { JSDOM, VirtualConsole } = require('jsdom');          // npm i jsdom (voir tests/README.md)
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const FILE = process.env.APP_HTML || path.join(ROOT, 'app.html');
let APP = fs.readFileSync(FILE, 'utf8');
for (const f of ['batch-payout.js', 'password-change.js']) APP = APP.replace(`<script src="/${f}"></script>`, () => '<script>' + fs.readFileSync(path.join(ROOT, f), 'utf8') + '</script>');
const log = console.log.bind(console); const flush = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const groups = []; let G; let total = 0; let ok = 0;
const group = (n) => { G = { n, pass: 0, fails: [] }; groups.push(G); };
const check = (name, cond, detail) => { total++; if (cond) { ok++; G.pass++; } else G.fails.push(name + (detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); };

const X = '<img src=x onerror="window.__vole=(window.__vole||0)+1">'; const LITERAL = '<img src=x';
const BREAK = "X','Y');window.__vole=(window.__vole||0)+1;('";     // sortie d'un texte dans onclick="f('…')"
const T0 = '2026-12-01T10:00:00Z';
const DATA = { success: true,
  members: [{ id: 'u1', name: X, email: X, role: 'MERCHANT_VIEWER' }], invites: [{ id: 'i1', name: X, email: X, role: 'MERCHANT_VIEWER', expiresAt: '2030-01-01T00:00:00Z' }],
  data: [{ depositId: 'dep12345678', status: 'COMPLETED', msisdn: X, correspondent: X, currency: X, amount: 1000, createdAt: T0 }],
  balances: [{ correspondent: BREAK, currency: BREAK, availableBalance: 100, flag: X, country: X }],
  stats: { currencies: [X, 'EUR'], balancesByCurrency: { [X]: { depositVolume: 1, payoutVolume: 2, fees: 3, withdrawals: 0, availableBalance: 4 }, EUR: { depositVolume: 1, payoutVolume: 2, fees: 3, withdrawals: 0, availableBalance: 4 } },
    balancesByCorrespondent: {}, totalTransactions: 1, successRate: 100, failureStats: [] },
  transactions: [{ type: 'deposit', status: 'COMPLETED', msisdn: X, correspondent: X, currency: X, amount: 1000, createdAt: T0 }], summary: { totalCollect: 1000, totalPayout: 0, count: 1 } };
const withdrawals = [{ id: 'w1234567890', amount: 1000, currency: X, status: 'PENDING', bankName: X, accountName: X, accountNumber: X, requestedAt: T0 }];
const entries = [{ type: X, correspondent: X, currency: X, amount: 500, balanceAfter: 1500, createdAt: T0 }];
const bal = { depositVolume: 1000, payoutVolume: 0, fees: 30, withdrawals: 0, availableBalance: 970, currency: X, correspondent: X, flag: X, country: X };

async function page() {
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/navigation to another Document|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(APP, { url: 'https://ndsgpay.ndsgservices.com/app.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) { win.scrollTo = () => {}; win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      win.fetch = async () => ({ ok: true, status: 200, json: async () => DATA }); win.alert = () => {}; win.confirm = () => true; } });
  const win = dom.window; await flush(); win.eval("jwtToken = 'jeton-test'"); return { win, errors };
}
async function verify(name, win, sel, literal = true) {
  const box = win.document.querySelector(sel); check(`${name} : conteneur présent`, !!box, sel); if (!box) return;
  const bad = box.querySelectorAll(sel === 'body' ? 'img, iframe, object, embed, [onerror], [onload]' : 'img, script, iframe, object, embed, [onerror], [onload]');   // la page entière contient ses propres <script>
  check(`${name} : aucun élément piégé créé`, bad.length === 0, [...bad].map((e) => e.outerHTML.slice(0, 70)));
  if (literal) check(`${name} : le texte piégé est affiché tel quel`, box.textContent.includes(LITERAL), box.textContent.replace(/\s+/g, ' ').slice(0, 100));
  bad.forEach((el) => { try { el.dispatchEvent(new win.Event('error')); el.dispatchEvent(new win.Event('load')); } catch (e) { /* rien */ } });
  check(`${name} : le code du pirate ne s'exécute pas`, win.__vole === undefined, win.__vole);
}
(async () => {
  group('A. Équipe, transactions, virements');
  let { win } = await page(); await win.loadTeam(); await flush(); await verify('équipe (nom, e-mail, invitations)', win, '#team-members-list'); await verify('invitations en attente', win, '#pending-invites-list');
  ({ win } = await page()); await win.loadRecentTransactions(); await flush(); await verify('dernières transactions (numéro, opérateur, devise)', win, '#recent-tx-body');
  ({ win } = await page()); win.renderWithdrawals(withdrawals); await flush(); await verify('demandes de virement (banque, titulaire, compte)', win, 'body');

  ({ win } = await page());
  win.document.body.insertAdjacentHTML('beforeend', '<div id="panel-transactions"><div class="table-card"></div></div>');
  win.renderTransactions([{ type: 'deposit', depositId: 'dep12345678', status: X, msisdn: X, correspondent: X, currency: X, amount: 1000, createdAt: T0 }]); await flush();
  await verify('liste « Transactions » (numéro, opérateur, devise, statut)', win, '#panel-transactions');
  ({ win } = await page());
  win.document.body.insertAdjacentHTML('beforeend', '<input id="ph-from" value="2026-12-01"><input id="ph-to" value="2026-12-02"><div id="ph-summary"></div><div id="ph-list"></div>');
  win._currentPosHistoryId = 'k1'; await win.loadPosHistoryDate(); await flush();
  await verify('historique d\'une clé caisse (numéro, opérateur, devise)', win, '#ph-list'); await verify('résumé de l\'historique caisse', win, '#ph-summary', false);

  ({ win } = await page()); await win.loadStats(); await flush(150); await verify('tableaux de bord : montants par devise (accueil et analyses)', win, 'body', false);
  ({ win } = await page()); await win.loadRetraitPanel(); await flush(150); await verify('panneau retrait : solde par devise', win, 'body', false);

  group('B. Relevé et soldes');
  ({ win } = await page()); win.renderReleve(entries, 1); await flush(); await verify('relevé (type, opérateur, devise)', win, 'body');
  ({ win } = await page()); win.renderMultiCurrencyBalances({ [X]: bal }, [X], { [X]: bal }, [X]); await flush(); await verify('soldes par devise et par opérateur', win, 'body', false);

  group('C. Texte qui sort d\'un gestionnaire inline (onclick)');
  ({ win } = await page()); await win.openWithdrawalModal(); await flush();
  const row = win.document.querySelector('#wd-balances-list [onclick]'); check('ligne cliquable du choix d\'opérateur présente', !!row);
  if (row) { try { row.click(); } catch (e) { /* rien */ } await flush(); }
  check('le code placé dans la devise ne s\'exécute pas au clic', win.__vole === undefined, win.__vole);
  check('la devise piégée est transmise comme simple texte, intacte', row ? win.eval('wdSelectedCurrency') === BREAK : false, row ? win.eval('wdSelectedCurrency') : null);

  group('D. Contrôle : affichage normal');
  ({ win } = await page()); win.renderWithdrawals([{ id: 'w1234567890', amount: 1000, currency: 'XAF', status: 'PENDING', bankName: 'BGFI Bank & Cie', accountName: 'Marie D.', accountNumber: 'GA21 0001', requestedAt: T0 }]); await flush();
  const t = win.document.body.textContent; check('un vrai nom de banque s\'affiche normalement (avec « & »)', t.includes('BGFI Bank & Cie') && t.includes('Marie D.') && t.includes('GA21 0001'), t.replace(/\s+/g, ' ').slice(0, 120));

  for (const g of groups) log(`${g.fails.length ? '✗' : '✓'} ${g.n.padEnd(58)} ${g.pass} réussis${g.fails.length ? ', ' + g.fails.length + ' ÉCHEC(S)' : ''}`);
  log(`\n${ok} / ${total} vérifications réussies`);
  if (ok !== total) { log('\nÉCHECS :'); groups.forEach((g) => g.fails.forEach((f) => log(`  ✗ [${g.n}] ${f}`))); }
  process.exit(ok === total ? 0 : 1);
})().catch((e) => { log('ERREUR', e && e.stack || e); process.exit(2); });
