// Test « textes piégés » de la page admin (admin.html : le VRAI fichier) dans JSDOM.
// Un marchand s'inscrit avec un nom contenant du code (l'inscription est publique) : la page admin doit l'AFFICHER comme du texte,
// jamais l'exécuter. Chaque liste de la page reçoit des données piégées ; on vérifie que
//   (1) aucun élément <img>/<script>/<svg>/<iframe> ni attribut on…= n'est créé à partir des données ;
//   (2) le texte piégé apparaît tel quel à l'écran ;
//   (3) le code du pirate ne s'exécute pas, même quand on déclenche l'événement « erreur de chargement » de toute image.
const { JSDOM, VirtualConsole } = require('jsdom');          // npm i jsdom (voir tests/README.md)
const fs = require('fs'); const path = require('path');
const FILE = process.env.ADMIN_HTML || path.resolve(__dirname, '..', 'admin.html');
const HTML = fs.readFileSync(FILE, 'utf8');
const log = console.log.bind(console); const flush = () => new Promise((r) => setTimeout(r, 40));
const groups = []; let G; let total = 0; let ok = 0;
const group = (n) => { G = { n, pass: 0, fails: [] }; groups.push(G); };
const check = (name, cond, detail) => { total++; if (cond) { ok++; G.pass++; } else G.fails.push(name + (detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); };

const X = '<img src=x onerror="window.__vole=(window.__vole||0)+1">';   // le « code du pirate »
const LITERAL = '<img src=x';                                          // ce qui doit s'afficher en clair
const evilMerchant = { id: 'm1', name: X, email: X, phone: X, isActive: false, publicKey: X, secretKey: null, totalTransactions: 1, currencies: ['XAF'], correspondents: [],
  _count: { deposits: 0, payouts: 0 }, createdAt: '2026-12-01T10:00:00Z', balancesByCurrency: {}, balancesByCorrespondent: { ['AIRTEL_GAB']: { correspondent: X, flag: X, country: 'GAB', currency: X, depositVolume: 1000, payoutVolume: 0, fees: 30, withdrawals: 0, availableBalance: 970 } } };
const evilWithdrawal = { id: 'w1', merchant: { name: X, email: X }, correspondent: X, currency: X, amount: 1000, bankName: X, accountName: X, accountNumber: X, status: 'PENDING', requestedAt: '2026-12-01T10:00:00Z' };
const evilTx = { txId: 'abcdef123456', type: 'deposit', merchant: { name: X, email: X }, correspondent: X, msisdn: X, amount: 500, currency: X, status: 'FAILED', failureCode: X, createdAt: '2026-12-01T10:00:00Z' };
const evilLog = { id: 'l1', action: 'USER_PASSWORD_RESET', targetName: X, detail: X, createdAt: '2026-12-01T10:00:00Z', targetId: 'm1' };
const evilFee = { correspondent: X, depositFee: 0.03, payoutFee: 0.02, note: X };
const evilWallet = { country: X, currency: X, balance: '100', mno: X };
const evilDelivery = { id: 'd1', transactionId: 't1', merchantName: X, event: X, transactionStatus: X, url: X, outcome: X, httpStatus: 500, durationMs: 12, detail: X, createdAt: '2026-12-01T10:00:00Z' };

async function page(responder) {
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/navigation to another Document|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(HTML, { url: 'https://ndsgpay.ndsgservices.com/admin.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) { win.scrollTo = () => {}; win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      win.alert = () => {}; win.confirm = () => true; win.fetch = async (url) => ({ ok: true, status: 200, json: async () => responder(String(url)) }); } });
  const win = dom.window; win.eval("adminKey = 'CLE-ADMIN-SECRETE'"); win.eval("allMerchants = [" + JSON.stringify(evilMerchant) + "]"); return { win, errors };
}
const ALL = { success: true, merchants: [evilMerchant], withdrawals: [evilWithdrawal], transactions: [evilTx], logs: [evilLog], fees: [evilFee], wallets: [evilWallet], deliveries: [evilDelivery], total: 1, pages: 1, page: 1 };

async function verify(name, win, selector, mustShowLiteral = true) {
  const box = win.document.querySelector(selector);
  check(`${name} : conteneur présent`, !!box, selector);
  if (!box) return;
  const bad = box.querySelectorAll('img, script, svg, iframe, object, embed, [onerror], [onload]');
  check(`${name} : aucun élément piégé créé à partir des données`, bad.length === 0, [...bad].map((e) => e.outerHTML.slice(0, 80)));
  if (mustShowLiteral) check(`${name} : le texte piégé est affiché tel quel`, box.textContent.includes(LITERAL), box.textContent.slice(0, 120));
  bad.forEach((el) => { try { el.dispatchEvent(new win.Event('error')); el.dispatchEvent(new win.Event('load')); } catch (e) {} });
  check(`${name} : le code du pirate ne s'exécute pas`, win.__vole === undefined, win.__vole);
}

(async () => {
  group('A. Liste des marchands et fiche marchand');
  let { win } = await page(() => ALL);
  win.renderMerchants([evilMerchant]); await flush(); await verify('liste des marchands', win, '#table-body');
  ({ win } = await page(() => ALL)); win.openModal('m1'); await flush(); await verify('fiche marchand (e-mail, téléphone, clé publique)', win, '#modal-body'); await verify('taux par opérateur de la fiche', win, '#corr-fees-list');

  group('B. Demandes de virement, transactions, journal d\'audit');
  ({ win } = await page(() => ALL)); await win.loadWithdrawals(); await flush(); await verify('demandes de virement (banque, compte, marchand)', win, '#withdrawals-body');
  ({ win } = await page(() => ALL)); await win.loadTransactions(); await flush(); await verify('transactions (marchand, numéro, code d\'échec)', win, '#tx-table-body');
  ({ win } = await page(() => ALL)); await win.loadAuditLogs(); await flush(); await verify('journal d\'audit (nom visé, détail)', win, '#audit-logs-body');

  group('C. Soldes, wallets, envois de webhooks');
  ({ win } = await page(() => ALL)); await win.loadBalances(); await flush(); await verify('soldes marchands (nom, e-mail, opérateur, devise)', win, '#balances-body');
  ({ win } = await page(() => ALL)); await win.loadPawapayWallets(); await flush(); await verify('wallets (pays, devise)', win, '#pawapay-wallets-body', false);
  ({ win } = await page(() => ALL)); await win.loadWebhookDeliveries(1); await flush(); await verify('envois de webhooks', win, '#wh-body', false);

  group('D. Messages d\'erreur venant du serveur');
  ({ win } = await page(() => ({ success: false, error: X }))); await win.loadBalances(); await flush(); await verify('erreur affichée dans les soldes', win, '#balances-body');
  ({ win } = await page(() => ({ success: false, error: X }))); await win.loadPawapayWallets(); await flush(); await verify('erreur affichée dans les wallets', win, '#pawapay-wallets-body');

  group('E. Contrôle : l\'affichage normal reste correct');
  ({ win } = await page(() => ({ success: true }))); await flush(); const m = { ...evilMerchant, name: 'Boutique Marie & Fils', email: 'marie@exemple.com', phone: '+241 06 00 00 00', publicKey: 'pk_live_123', balancesByCorrespondent: {} };
  win.renderMerchants([m]); await flush(); const t = win.document.querySelector('#table-body').textContent;
  check('un vrai nom s\'affiche normalement (avec « & »)', t.includes('Boutique Marie & Fils') && t.includes('marie@exemple.com') && t.includes('+241 06 00 00 00'), t.slice(0, 160));

  for (const g of groups) log(`${g.fails.length ? '✗' : '✓'} ${g.n.padEnd(58)} ${g.pass} réussis${g.fails.length ? ', ' + g.fails.length + ' ÉCHEC(S)' : ''}`);
  log(`\n${ok} / ${total} vérifications réussies`);
  if (ok !== total) { log('\nÉCHECS :'); groups.forEach((g) => g.fails.forEach((f) => log(`  ✗ [${g.n}] ${f}`))); }
  process.exit(ok === total ? 0 : 1);
})().catch((e) => { log('ERREUR', e && e.stack || e); process.exit(2); });
