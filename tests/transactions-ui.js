// Test de l'écran admin « Transactions » (admin.html : le VRAI fichier) dans JSDOM.
//  A. Colonnes dans l'ordre : Date, Marchand, Type, Montant, Statut, Opérateur, Numéro, ID
//  B. Contenu des cellules : date et heure sur deux lignes, montant vert (+) pour un dépôt et rouge (−) pour un payout, statut et code d'échec
//  C. ID : version courte affichée, ID complet au clic (presse-papiers, ou repli), retour au texte d'origine
//  D. Données hostiles (nom, e-mail, ID, numéro) : affichées comme du texte, jamais comme du HTML ; l'ID complet reste intact
//  E. Recherche (ID ou numéro), filtre marchand et export CSV : inchangés
//  F. Pagination : 50 lignes par page, compteur « 1 à 50 sur 375 », Précédent / Suivant, retour page 1 au filtre, limite de 500 signalée
const { JSDOM, VirtualConsole } = require('jsdom');          // npm i jsdom (voir tests/README.md)
const fs = require('fs'); const path = require('path');
const FILE = process.env.ADMIN_HTML || path.resolve(__dirname, '..', 'admin.html');
const HTML = fs.readFileSync(FILE, 'utf8');
const log = console.log.bind(console); const flush = () => new Promise((r) => setTimeout(r, 30));
const groups = []; let G; let total = 0; let ok = 0;
const group = (n) => { G = { n, pass: 0, fails: [] }; groups.push(G); };
const check = (name, cond, detail) => { total++; if (cond) { ok++; G.pass++; } else G.fails.push(name + (detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 240) : '')); };
const norm = (s) => String(s).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();   // espaces fines de l'affichage français

const FULL1 = '8f14e45f-ceea-467a-9a2d-0123456789ab'; const FULL2 = '1c0d9a77-5b2e-4f6a-8d11-aabbccddeeff'; const FULL3 = 'c7b2a1d4-0000-4000-8000-feedfacecafe';
const tx = (o) => ({ txId: FULL1, type: 'deposit', merchant: { name: 'Client Un', email: 'un@client.test' }, correspondent: 'AIRTEL_GAB', msisdn: '24174709401', amount: 1500, currency: 'XAF', status: 'COMPLETED', createdAt: '2026-12-26T14:05:00.000Z', ...o });
const DATA = [
  tx({}),
  tx({ txId: FULL2, type: 'payout', amount: 2000, status: 'FAILED', failureCode: 'BALANCE_INSUFFICIENT', merchant: { name: 'Client Deux', email: 'deux@client.test' }, correspondent: 'MOOV_GAB', msisdn: '24162709401', createdAt: '2026-12-25T09:30:00.000Z' }),
  tx({ txId: FULL3, type: 'deposit', amount: 300, currency: 'USD', status: 'INITIATED', merchant: { name: 'Client Un', email: 'un@client.test' }, msisdn: '24100000000', createdAt: '2026-12-24T23:59:00.000Z' }),
];

async function page(transactions, { clipboard } = {}) {
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/navigation to another Document|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(HTML, { url: 'https://ndsgpay.ndsgservices.com/admin.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) { win.scrollTo = () => {}; win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      win.fetch = async () => ({ ok: true, status: 200, json: async () => ({ success: true, transactions, merchants: [], wallets: [] }) });
      if (clipboard === 'none') Object.defineProperty(win.navigator, 'clipboard', { value: undefined, configurable: true });
      else if (clipboard) Object.defineProperty(win.navigator, 'clipboard', { value: clipboard, configurable: true }); } });
  const win = dom.window; win.eval("adminKey = 'k'"); await win.loadTransactions('all', 'all'); await flush();
  const doc = win.document;
  const rows = () => [...doc.querySelectorAll('#tx-table-body tbody tr')];
  return { win, doc, errors, rows, heads: () => [...doc.querySelectorAll('#tx-table-body thead th')].map((th) => th.textContent.trim()), body: () => doc.getElementById('tx-table-body').innerHTML };
}

(async () => {
  group('A. Colonnes dans l\'ordre demandé');
  let p = await page(DATA);
  check('aucune erreur dans la page', p.errors.length === 0, p.errors);
  check('en-têtes : Date, Marchand, Type, Montant, Statut, Opérateur, Numéro, ID', JSON.stringify(p.heads()) === JSON.stringify(['Date', 'Marchand', 'Type', 'Montant', 'Statut', 'Opérateur', 'Numéro', 'ID']), p.heads());
  check('3 lignes, 8 cellules chacune', p.rows().length === 3 && p.rows().every((tr) => tr.querySelectorAll('td').length === 8), p.rows().length);
  check('ordre des lignes inchangé (celui du serveur : le plus récent d\'abord)', p.rows().map((tr) => tr.querySelector('.tx-id').dataset.id).join() === [FULL1, FULL2, FULL3].join());

  group('B. Contenu des cellules');
  const cells = (tr) => [...tr.querySelectorAll('td')]; const [r1, r2, r3] = p.rows();
  const d1 = new Date(DATA[0].createdAt);
  check('date et heure sur DEUX lignes (date, saut de ligne, heure)', cells(r1)[0].querySelectorAll('br').length === 1 && norm(cells(r1)[0].childNodes[0].textContent) === norm(d1.toLocaleDateString('fr-FR')) && norm(cells(r1)[0].querySelector('span').textContent) === norm(d1.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })), cells(r1)[0].innerHTML);
  check('marchand : nom en gras, e-mail dessous', cells(r1)[1].querySelector('strong').textContent === 'Client Un' && /un@client\.test/.test(cells(r1)[1].textContent), cells(r1)[1].innerHTML);
  check('type : « Dépôt » / « Payout »', /Dépôt/.test(cells(r1)[2].textContent) && /Payout/.test(cells(r2)[2].textContent));
  check('dépôt : montant « + 1 500 XAF » en vert', norm(cells(r1)[3].textContent) === '+ 1 500 XAF' && /var\(--success\)/.test(cells(r1)[3].getAttribute('style')) && cells(r1)[3].classList.contains('tx-in'), [cells(r1)[3].textContent, cells(r1)[3].getAttribute('style')]);
  check('payout : montant « − 2 000 XAF » en rouge', norm(cells(r2)[3].textContent) === '− 2 000 XAF' && /var\(--danger\)/.test(cells(r2)[3].getAttribute('style')) && cells(r2)[3].classList.contains('tx-out'), [cells(r2)[3].textContent, cells(r2)[3].getAttribute('style')]);
  check('devise du montant respectée (USD)', norm(cells(r3)[3].textContent) === '+ 300 USD', cells(r3)[3].textContent);
  check('statut : réussie / échec avec son code / en cours', /COMPLETED/.test(cells(r1)[4].textContent) && /FAILED/.test(cells(r2)[4].textContent) && /BALANCE_INSUFFICIENT/.test(cells(r2)[4].textContent) && /INITIATED/.test(cells(r3)[4].textContent), cells(r2)[4].textContent);
  check('opérateur et numéro', cells(r2)[5].textContent === 'MOOV_GAB' && cells(r2)[6].textContent === '24162709401');
  const nodate = tx({ createdAt: undefined, amount: 0, currency: undefined, merchant: undefined, txId: undefined });
  let q = await page([nodate]); check('transaction incomplète (sans date, marchand, ID, devise) : pas d\'erreur, devise XAF par défaut, « — » pour le marchand', q.errors.length === 0 && q.rows().length === 1 && /—/.test(q.rows()[0].querySelectorAll('td')[1].textContent) && /XAF/.test(q.rows()[0].querySelectorAll('td')[3].textContent), [q.errors, q.body().slice(0, 200)]);
  q = await page([]); check('aucune transaction : « Aucune transaction »', /Aucune transaction/.test(q.body()));

  group('C. ID court, clic pour copier l\'ID complet');
  const idBtn = (tr) => tr.querySelector('button.tx-id');
  check('ID affiché : 8 premiers caractères puis « … »', idBtn(r1).textContent === '8f14e45f…' && idBtn(r2).textContent === '1c0d9a77…', idBtn(r1).textContent);
  check('l\'ID complet est dans data-id et dans l\'info-bulle', idBtn(r1).dataset.id === FULL1 && idBtn(r1).title.startsWith(FULL1), [idBtn(r1).dataset.id, idBtn(r1).title]);
  check('c\'est un vrai bouton (type=button : jamais d\'envoi de formulaire), dernière colonne', idBtn(r1).type === 'button' && cells(r1)[7].contains(idBtn(r1)));
  const copied = []; const pending = [];
  p = await page(DATA, { clipboard: { writeText: (t) => { copied.push(t); return Promise.resolve(); } } }); p.win.setTimeout = (f) => { pending.push(f); return 1; };
  idBtn(p.rows()[1]).click(); await flush();
  check('clic : l\'ID COMPLET est copié (pas la version courte)', copied.length === 1 && copied[0] === FULL2, copied);
  check('clic : le bouton affiche « Copié ✓ » un instant', idBtn(p.rows()[1]).textContent === 'Copié ✓', idBtn(p.rows()[1]).textContent);
  pending.forEach((f) => f()); check('puis revient à l\'ID court', idBtn(p.rows()[1]).textContent === '1c0d9a77…', idBtn(p.rows()[1]).textContent);
  check('les autres lignes n\'ont pas bougé', idBtn(p.rows()[0]).textContent === '8f14e45f…');
  // repli (navigateur sans presse-papiers moderne)
  const fb = []; pending.length = 0; p = await page(DATA, { clipboard: 'none' }); p.win.setTimeout = (f) => { pending.push(f); return 1; };
  p.doc.execCommand = (c) => { const t = p.doc.querySelector('textarea'); fb.push([c, t && t.value]); return true; };
  idBtn(p.rows()[0]).click(); await flush();
  check('repli sans presse-papiers : copie l\'ID complet via une zone de texte, puis la retire', fb.length === 1 && fb[0][0] === 'copy' && fb[0][1] === FULL1 && !p.doc.querySelector('textarea') && idBtn(p.rows()[0]).textContent === 'Copié ✓', fb);
  const rej = []; p = await page(DATA, { clipboard: { writeText: () => Promise.reject(new Error('refusé')) } }); p.doc.execCommand = () => { rej.push(1); return true; }; idBtn(p.rows()[0]).click(); await flush(); await flush();
  check('presse-papiers refusé : on tente le repli, sans erreur dans la page', rej.length === 1 && p.errors.length === 0, [rej, p.errors]);

  group('D. Données hostiles : du texte, jamais du HTML');
  const EVIL = tx({ txId: '"><img src=x onerror=alert(1)>-id', merchant: { name: '<img src=x onerror=alert(2)>', email: '<script>alert(3)</script>' }, msisdn: '<b>1</b>', correspondent: '<i>op</i>', currency: '"><svg onload=alert(4)>', failureCode: '<u>x</u>', status: 'FAILED' });
  p = await page([EVIL]);
  check('aucune balise injectée dans le tableau (img, script, svg, b, i, u)', p.doc.querySelectorAll('#tx-table-body img, #tx-table-body script, #tx-table-body svg, #tx-table-body b, #tx-table-body i, #tx-table-body u').length === 0, p.body().slice(0, 300));
  check('les textes hostiles sont affichés tels quels', /<img src=x onerror=alert\(2\)>/.test(p.rows()[0].querySelectorAll('td')[1].textContent) && p.rows()[0].querySelectorAll('td')[6].textContent === '<b>1</b>');
  check('ID hostile : data-id identique à l\'original (copie fidèle), attribut non cassé', idBtn(p.rows()[0]).dataset.id === EVIL.txId && p.rows()[0].querySelectorAll('td').length === 8, idBtn(p.rows()[0]).dataset.id);
  check('aucun gestionnaire d\'événement injecté (onerror, onload)', !p.doc.querySelector('#tx-table-body [onerror], #tx-table-body [onload]') && p.errors.length === 0, p.errors);

  group('E. Recherche, filtre marchand et export CSV inchangés');
  p = await page(DATA); const setSearch = async (v) => { p.doc.getElementById('tx-search').value = v; p.win.applyFilters(); await flush(); };
  await setSearch('24162709401'); check('recherche par numéro : une ligne, compteur « 1 résultat »', p.rows().length === 1 && idBtn(p.rows()[0]).dataset.id === FULL2 && /1 résultat/.test(p.doc.getElementById('search-count').textContent), p.doc.getElementById('search-count').textContent);
  await setSearch('8F14E45F'); check('recherche par ID (début, sans tenir compte des majuscules)', p.rows().length === 1 && idBtn(p.rows()[0]).dataset.id === FULL1);
  await setSearch(''); p.doc.getElementById('merchant-filter').value = 'Client Un'; p.win.applyFilters(); await flush();
  check('filtre marchand : ses 2 transactions', p.rows().length === 2 && /2 résultats/.test(p.doc.getElementById('search-count').textContent), p.rows().length);
  const opts = [...p.doc.querySelectorAll('#merchant-filter option')].map((o) => o.value); check('liste des marchands : « all » puis chaque marchand une fois', JSON.stringify(opts) === JSON.stringify(['all', 'Client Un', 'Client Deux']), opts);
  const src = HTML.slice(HTML.indexOf('function exportCSV'), HTML.indexOf('function renderTransactions'));
  check('export CSV : mêmes 16 colonnes qu\'avant', /\['ID', 'Type', 'Marchand', 'Email', 'Pays', 'Opérateur', 'Numéro', 'Montant', 'Devise', 'Statut', 'Frais', 'Montant net', 'Motif', 'Code erreur', 'Message erreur', 'Date'\]/.test(src));

  group('F. Pagination : 50 lignes par page, compteur, Précédent / Suivant');
  // 337 dépôts + 38 payouts = 375 transactions (le cas réel du 26/12), du plus récent au plus ancien
  const BIG = []; for (let i = 0; i < 375; i++) BIG.push(tx({ txId: 'tx-' + String(i).padStart(4, '0') + '-' + 'x'.repeat(20), type: i % 10 === 0 && i < 380 && BIG.filter((x) => x.type === 'payout').length < 38 ? 'payout' : 'deposit', merchant: { name: i % 2 ? 'Client Un' : 'Client Deux', email: 'e@x.test' }, msisdn: '2411' + String(i).padStart(7, '0'), createdAt: new Date(Date.UTC(2026, 11, 26) - i * 60000).toISOString() }));
  BIG.filter((x) => x.type === 'payout').length; const nPay = BIG.filter((x) => x.type === 'payout').length;
  check('jeu d\'essai : 375 transactions dont 38 payouts', BIG.length === 375 && nPay === 38, [BIG.length, nPay]);
  const ids = (pp) => pp.rows().map((tr) => tr.querySelector('.tx-id').dataset.id);
  const counts = (pp) => [...pp.doc.querySelectorAll('.tx-pager .tx-count')].map((e) => e.textContent.trim());
  const btn = (pp, label, which = 0) => [...pp.doc.querySelectorAll('.tx-pager .pager-btn')].filter((b) => b.textContent.includes(label))[which];
  p = await page(BIG);
  check('page 1 : 50 lignes, compteur « 1 à 50 sur 375 »', p.rows().length === 50 && counts(p)[0] === '1 à 50 sur 375', [p.rows().length, counts(p)]);
  check('compteur identique au-dessus ET au-dessous du tableau', counts(p).length === 2 && counts(p)[0] === counts(p)[1] && p.doc.querySelectorAll('.tx-pager').length === 2);
  check('« Page 1 / 8 » ; Précédent désactivé, Suivant actif', /Page 1 \/ 8/.test(p.doc.querySelector('.tx-pager').textContent) && btn(p, 'Précédent').disabled === true && btn(p, 'Suivant').disabled === false);
  check('boutons de page : type=button, 2 jeux (haut et bas)', [...p.doc.querySelectorAll('.pager-btn')].length === 4 && [...p.doc.querySelectorAll('.pager-btn')].every((b) => b.type === 'button'));
  check('page 1 = les 50 plus récentes, dans l\'ordre du serveur', ids(p).join() === BIG.slice(0, 50).map((x) => x.txId).join());
  btn(p, 'Suivant').click(); await flush();
  check('Suivant : lignes 51 à 100, « 51 à 100 sur 375 », « Page 2 / 8 »', counts(p)[0] === '51 à 100 sur 375' && /Page 2 \/ 8/.test(p.doc.querySelector('.tx-pager').textContent) && ids(p).join() === BIG.slice(50, 100).map((x) => x.txId).join());
  check('page 2 : Précédent devient actif', btn(p, 'Précédent').disabled === false);
  btn(p, 'Suivant', 1).click(); await flush();   // le bouton du BAS fonctionne aussi
  check('bouton du bas : page 3', counts(p)[0] === '101 à 150 sur 375' && /Page 3 \/ 8/.test(p.doc.querySelector('.tx-pager').textContent));
  btn(p, 'Précédent').click(); await flush(); check('Précédent : retour page 2', counts(p)[0] === '51 à 100 sur 375');
  p.win.goTxPage(8); await flush();
  check('dernière page : 25 lignes, « 351 à 375 sur 375 », Suivant désactivé', p.rows().length === 25 && counts(p)[0] === '351 à 375 sur 375' && btn(p, 'Suivant').disabled === true && btn(p, 'Précédent').disabled === false, [p.rows().length, counts(p)]);
  check('dernière page : la toute dernière transaction est bien là', ids(p).pop() === BIG[374].txId);
  p.win.goTxPage(99); await flush(); check('page inexistante (99) : ramenée à la dernière', counts(p)[0] === '351 à 375 sur 375');
  p.win.goTxPage(0); await flush(); check('page 0 : ramenée à la première', counts(p)[0] === '1 à 50 sur 375');
  p.win.goTxPage('abc'); await flush(); check('valeur absurde : première page, sans erreur', counts(p)[0] === '1 à 50 sur 375' && p.errors.length === 0, p.errors);
  const seen = []; p.win.goTxPage(1); for (let n = 1; n <= 8; n++) { p.win.goTxPage(n); seen.push(...ids(p)); }
  check('les 8 pages mises bout à bout = les 375 transactions, sans doublon ni trou, dans l\'ordre', seen.length === 375 && seen.join() === BIG.map((x) => x.txId).join(), seen.length);
  p.win.goTxPage(3); p.doc.getElementById('tx-search').value = 'tx-0010'; p.win.applyFilters(); await flush();
  check('recherche pendant qu\'on est page 3 : retour page 1, résultat trouvé', p.rows().length === 1 && counts(p)[0] === '1 à 1 sur 1' && !/Page/.test(p.doc.querySelector('.tx-pager').textContent), [p.rows().length, counts(p)]);
  check('recherche : le compteur rappelle le nombre de lignes chargées', /filtre actif — 375 chargées/.test(p.doc.querySelector('.tx-pager').textContent), p.doc.querySelector('.tx-pager').textContent);
  p.doc.getElementById('tx-search').value = ''; p.win.goTxPage(4); p.doc.getElementById('merchant-filter').value = 'Client Un'; p.win.applyFilters(); await flush();
  const nUn = BIG.filter((x) => x.merchant.name === 'Client Un').length;
  check('filtre marchand depuis la page 4 : retour page 1, compteur sur le nombre filtré', counts(p)[0] === `1 à 50 sur ${nUn}` && /Page 1 \/ 4/.test(p.doc.querySelector('.tx-pager').textContent), counts(p));
  p.win.goTxPage(2); await flush();
  check('filtre actif puis page 2 : seules les lignes FILTRÉES (même marchand), compteur « 51 à 100 sur … »', counts(p)[0] === `51 à 100 sur ${nUn}` && p.rows().every((tr) => /Client Un/.test(tr.querySelectorAll('td')[1].textContent)), counts(p));
  await p.win.loadTransactions('all', 'all'); await flush(); p.win.goTxPage(2);
  await p.win.loadTransactions('deposit', 'all'); await flush();
  check('nouveau chargement (bouton Dépôts, Payouts…) : retour page 1', /^1 à /.test(counts(p)[0]), counts(p));
  q = await page(BIG.slice(0, 50)); check('exactement 50 lignes : une seule page, pas de boutons', q.rows().length === 50 && counts(q)[0] === '1 à 50 sur 50' && q.doc.querySelectorAll('.pager-btn').length === 0);
  q = await page(BIG.slice(0, 51)); check('51 lignes : deux pages, la 2e a 1 ligne', q.rows().length === 50 && /Page 1 \/ 2/.test(q.doc.querySelector('.tx-pager').textContent) && (q.win.goTxPage(2), q.rows().length === 1 && counts(q)[0] === '51 à 51 sur 51'));
  q = await page([]); check('aucune transaction : message seul, ni compteur ni boutons', /Aucune transaction/.test(q.body()) && q.doc.querySelectorAll('.tx-pager').length === 0);
  check('375 chargées (sous la limite) : aucun avertissement de limite', !/Limite de 500/.test(p.body()) && !/Limite de 500/.test((await page(BIG)).body()));
  const D500 = Array.from({ length: 500 }, (_, i) => tx({ txId: 'dep-' + i + '-' + 'y'.repeat(20) })); const D499 = D500.slice(0, 499);
  q = await page(D500); check('500 dépôts chargés : avertissement « Limite de 500 par type atteinte »', /Limite de 500 par type atteinte/.test(q.body()) && q.doc.querySelectorAll('.pager-warn').length === 2);
  q = await page(D499); check('499 dépôts : pas d\'avertissement', !/Limite de 500/.test(q.body()));
  q = await page(BIG); const copiedF = []; q.win.navigator.clipboard && 0; check('page suivante : l\'ID court copiable et la couleur des montants fonctionnent toujours', (q.win.goTxPage(2), q.rows()[0].querySelector('.tx-id').dataset.id === BIG[50].txId && /tx-(in|out)/.test(q.rows()[0].querySelectorAll('td')[3].className)));
  const csvSrc = HTML.slice(HTML.indexOf('function exportCSV'), HTML.indexOf('function renderTransactions')); check('export CSV : exporte TOUTES les lignes (pas seulement la page affichée)', /allTransactions/.test(csvSrc) && !/txPage|TX_PAGE_SIZE|txFiltered/.test(csvSrc));

  for (const g of groups) log(`${g.fails.length ? '✗' : '✓'} ${g.n.padEnd(66)} ${g.pass} réussis${g.fails.length ? ', ' + g.fails.length + ' ÉCHEC(S)' : ''}`);
  log(`\n${ok} / ${total} vérifications réussies`);
  if (ok !== total) { log('\nÉCHECS :'); groups.forEach((g) => g.fails.forEach((f) => log(`  ✗ [${g.n}] ${f}`))); }
  process.exit(ok === total ? 0 : 1);
})().catch((e) => { log('ERREUR', e && e.stack || e); process.exit(2); });
