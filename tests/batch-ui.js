// Test de la page « Paiement groupé » : le VRAI app.html + batch-payout.js dans JSDOM, avec un faux serveur.
//  A. Lecture du fichier CSV (virgule, point-virgule, guillemets, BOM, colonnes, 100 lignes, cellules dangereuses)
//  B. Page : menu, titre, contrôle (rien n'est envoyé), lignes prêtes / en échec, solde
//  C. Envoi : identifiant de lot, résultat, reprise, double clic, coupure réseau, refus du serveur
//  D. Droits : le rôle « Lecteur » voit la page mais ne peut rien envoyer
//  E. Données hostiles affichées comme du texte ; aucune mention du prestataire ; documentation
const { JSDOM, VirtualConsole } = require('jsdom');          // voir tests/README.md
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (f, env) => fs.readFileSync(process.env[env] || path.join(ROOT, f), 'utf8');
const APP = read('app.html', 'APP_HTML'); const BATCH = read('batch-payout.js', 'BATCH_JS'); const DOCS = read('docs.html', 'DOCS_HTML');
const inline = (html) => html.replace('<script src="/batch-payout.js"></script>', () => '<script>' + BATCH + '</script>');
const API = 'https://ndsgpay-backend.vercel.app/api';
const log = console.log.bind(console); const flush = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const groups = []; let G; let total = 0; let ok = 0;
const group = (n) => { G = { n, pass: 0, fails: [] }; groups.push(G); };
const check = (name, cond, detail) => { total++; if (cond) { ok++; G.pass++; } else G.fails.push(name + (detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); };
const norm = (t) => String(t).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

const Mod = require(path.join(ROOT, 'batch-payout.js'));
const H = 'Country,Telco,Currency,MSISDN,Amount,Description';
const row = (i, over = {}) => ['GAB', 'AIRTEL_GAB', 'XAF', String(24174000000 + i), '1000', 'Paie ' + i].map((v, k) => (over[k] !== undefined ? over[k] : v)).join(',');
const csv = (n, over) => [H, ...Array.from({ length: n }, (_, i) => row(i, over))].join('\r\n') + '\r\n';

// ── Faux serveur ──────────────────────────────────────────────────────────────────────────
const okValidate = (body) => ({ status: 200, body: { success: true, ready: true, total: body.payouts.length, validLines: body.payouts.length, failedLines: 0, balanceOk: true,
  balance: [{ currency: 'XAF', count: body.payouts.length, available: 97000, amount: 1000 * body.payouts.length, fees: 20 * body.payouts.length, needed: 1020 * body.payouts.length, ok: true, missing: 0 }],
  lines: body.payouts.map((_, i) => ({ index: i, status: 'READY', errors: [], fee: 20 })) } });
const okSend = (body) => ({ status: 200, body: { success: true, batchId: body.batchId, alreadySubmitted: false, total: body.payouts.length, sent: body.payouts.length, failed: 0, notSent: 0, complete: true,
  results: body.payouts.map((_, i) => ({ index: i, payoutId: 'pid-' + i, status: 'INITIATED' })) } });

function load({ role = 'MERCHANT_OWNER', validate = okValidate, send = okSend, lang } = {}) {
  const calls = []; const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/navigation to another Document|Not implemented/.test(e.message)) errors.push(e.message); });
  const state = { validate, send };
  const downloads = []; const blobs = [];
  const dom = new JSDOM(inline(APP), {
    url: 'https://ndsgpay.ndsgservices.com/app.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      win.scrollTo = () => {};
      if (lang) win.localStorage.setItem('ndsgpayDashLang', lang);
      win.matchMedia = win.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      win.URL.createObjectURL = (b) => { blobs.push(b); return 'blob:test'; };
      win.HTMLAnchorElement.prototype.click = function () { downloads.push({ name: this.download, blob: blobs[blobs.length - 1] }); };
      win.fetch = async (url, opts = {}) => {
        const call = { url: String(url), method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body ? JSON.parse(opts.body) : null }; calls.push(call);
        let r;
        if (/\/pay\/payouts\/batch\/validate$/.test(url)) r = typeof state.validate === 'function' ? state.validate(call.body, calls) : state.validate;
        else if (/\/pay\/payouts\/batch$/.test(url)) r = typeof state.send === 'function' ? state.send(call.body, calls) : state.send;
        else r = { status: 401, body: { success: false } };
        r = await r;
        if (r === 'network') throw new TypeError('Failed to fetch');
        return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
      };
    },
  });
  const win = dom.window; const doc = win.document; const $ = (id) => doc.getElementById(id);
  const api = {
    win, doc, $, calls, state, errors, downloads, blobs,
    open: async () => { await flush(); win.eval("jwtToken = 'tok-test'"); win.sessionStorage.setItem('ndsgpay_user', JSON.stringify({ role })); win.showPanel('batch'); await flush(); },
    pickText: async (text, name = 'lot.csv') => { const f = new win.File([text], name, { type: 'text/csv' }); Object.defineProperty($('batch-file'), 'files', { value: [f], configurable: true }); $('batch-file').dispatchEvent(new win.Event('change', { bubbles: true })); await flush(80); },
    click: async (id) => { win.eval("jwtToken = 'tok-test'"); $(id).click(); await flush(80); },
    msg: () => ($('batch-msg').style.display === 'none' ? '' : norm($('batch-msg').textContent)),
    out: () => norm($('batch-out').textContent),
    last: (re) => calls.filter((c) => re.test(c.url)).pop(),
    count: (re) => calls.filter((c) => re.test(c.url)).length,
    visible: (id) => $(id) && $(id).style.display !== 'none',
  };
  return api;
}
const VAL = /\/batch\/validate$/; const SEND = /\/batch$/;

(async () => {
  // ── A ────────────────────────────────────────────────────────────────────────────────────
  group('A. Lecture du fichier CSV');
  let r = Mod.buildLines(csv(2));
  check('fichier valide : 2 lignes, valeurs lues', !r.error && r.lines.length === 2 && r.lines[0].correspondent === 'AIRTEL_GAB' && r.lines[0].country === 'GAB' && r.lines[0].currency === 'XAF' && r.lines[0].msisdn === '24174000000' && r.lines[0].amount === '1000' && r.lines[0].description === 'Paie 0', r);
  check('les valeurs restent du texte (aucun zéro de tête perdu, aucun nombre converti)', Mod.buildLines(H + '\n,AIRTEL_GAB,XAF,0074709401,0100,\n').lines[0].msisdn === '0074709401' && Mod.buildLines(H + '\n,AIRTEL_GAB,XAF,0074709401,0100,\n').lines[0].amount === '0100');
  check('BOM suivi d\'un en-tête entre guillemets (tableur) : lu correctement', !Mod.buildLines('\uFEFF"Country","Telco","Currency","MSISDN","Amount","Description"\r\nGAB,AIRTEL_GAB,XAF,24174709401,1000,x\r\n').error);
  check('point-virgule accepté (tableur français)', Mod.buildLines(H.replace(/,/g, ';') + '\nGAB;AIRTEL_GAB;XAF;24174709401;1000;Test\n').lines[0].msisdn === '24174709401');
  check('BOM (Excel) et fins de ligne Windows / Mac / Unix', [csv(2), '﻿' + csv(2), csv(2).replace(/\r\n/g, '\n'), csv(2).replace(/\r\n/g, '\r')].every((t) => !Mod.buildLines(t).error && Mod.buildLines(t).lines.length === 2));
  check('description entre guillemets avec virgule et guillemets doublés', Mod.buildLines(H + '\nGAB,AIRTEL_GAB,XAF,24174709401,1000,"Salaire, ""décembre"""\n').lines[0].description === 'Salaire, "décembre"');
  check('lignes vides ignorées (y compris celles du tableur : ,,,,,)', Mod.buildLines(H + '\n\nGAB,AIRTEL_GAB,XAF,24174709401,1000,A\n,,,,,\n\n').lines.length === 1);
  check('colonnes dans un autre ordre, majuscules et espaces dans l\'en-tête acceptés', Mod.buildLines('Amount, MSISDN ,TELCO,currency,Country,DESCRIPTION\n1000,24174709401,AIRTEL_GAB,XAF,GAB,x\n').lines[0].correspondent === 'AIRTEL_GAB');
  check('description vide : omise (le serveur met « Virement NDSGPay »)', Mod.buildLines(H + '\nGAB,AIRTEL_GAB,XAF,24174709401,1000,\n').lines[0].description === undefined);
  check('colonne manquante : erreur qui nomme la colonne', /Manquantes : description/.test(Mod.buildLines('Country,Telco,Currency,MSISDN,Amount\nGAB,AIRTEL_GAB,XAF,1,1\n').error));
  check('colonne inconnue : erreur', /Inconnues : email/.test(Mod.buildLines(H + ',Email\nGAB,AIRTEL_GAB,XAF,1,1,x,y\n').error));
  check('colonne en double : erreur', !!Mod.buildLines('Country,Telco,Telco,MSISDN,Amount,Description\n1,2,3,4,5,6\n').error);
  check('fichier vide, espaces seuls, en-tête seul : erreurs claires', /vide/.test(Mod.buildLines('').error) && /vide/.test(Mod.buildLines('  \n \n').error) && /en-tête/.test(Mod.buildLines(H + '\n').error));
  check('100 lignes acceptées, 101 refusées avec le nombre', Mod.buildLines(csv(100)).lines.length === 100 && /101 lignes ; maximum 100/.test(Mod.buildLines(csv(101)).error));
  check('ligne avec trop de colonnes : erreur avec le numéro de ligne du fichier', /Ligne 3 : trop de colonnes/.test(Mod.buildLines(H + '\n' + row(0) + '\n' + row(1) + ',en trop\n').error));
  check('ligne trop courte : lue, champs manquants vides (le serveur la refusera avec la raison)', (() => { const x = Mod.buildLines(H + '\nGAB,AIRTEL_GAB\n'); return !x.error && x.lines[0].msisdn === '' && x.lines[0].amount === ''; })());
  check('guillemet non refermé : erreur, pas de plantage', /guillemet/.test(Mod.buildLines(H + '\nGAB,"AIRTEL_GAB,XAF,1,1,x\n').error));
  check('null / undefined / nombre : erreur, pas de plantage', [null, undefined, 42, {}].every((v) => !!Mod.buildLines(v).error || (Mod.buildLines(v).lines || []).length === 0));
  check('identifiant de lot : « dash- » + UUID, accepté par le serveur (8 à 64 car.)', /^dash-[A-Za-z0-9_-]{8,59}$/.test(Mod.newBatchId()) && Mod.newBatchId() !== Mod.newBatchId());
  check('export CSV : formules neutralisées (=, +, -, @), virgules et guillemets protégés', Mod.csvCell('=1+1') === "'=1+1" && Mod.csvCell('+33') === "'+33" && Mod.csvCell('-5') === "'-5" && Mod.csvCell('@x') === "'@x" && Mod.csvCell('a,b') === '"a,b"' && Mod.csvCell('a"b') === '"a""b"' && Mod.csvCell(null) === '' && Mod.csvCell(12) === '12');

  // ── B ────────────────────────────────────────────────────────────────────────────────────
  group('B. Page : contrôle du fichier');
  let p = load(); await p.open();
  check('la page se charge sans erreur de script', p.errors.length === 0, p.errors.slice(0, 2));
  check('entrée « Paiement groupé » dans le menu, juste après « Retrait »', (() => { const items = [...p.doc.querySelectorAll('.sidebar-nav .nav-item')].map((n) => norm(n.textContent)); const i = items.findIndex((t) => /^Retrait/.test(t)); return /Paiement groupé/.test(items[i + 1]); })());
  check('panneau affiché, titre « Paiement groupé »', p.$('panel-batch').classList.contains('active') && /Paiement\s+groupé/.test(p.$('topbar-title').textContent), p.$('topbar-title').textContent);
  check('« Contrôler » inactif tant qu\'aucun fichier n\'est choisi ; « Envoyer » caché', p.$('batch-check').disabled === true && !p.visible('batch-send'));
  check('aucun appel réseau à l\'ouverture de la page (hors vérification de session)', p.count(/batch/) === 0);
  await p.pickText(csv(3));
  check('fichier valide : lu dans le navigateur, « Contrôler » actif, aucun appel réseau', p.$('batch-check').disabled === false && p.count(/batch/) === 0 && /3 ligne/.test(norm(p.doc.querySelector('#batch-mount').textContent)));
  await p.click('batch-check');
  const v = p.last(VAL);
  check('contrôle : POST /pay/payouts/batch/validate avec le jeton, sans batchId', !!v && v.method === 'POST' && v.headers.Authorization === 'Bearer tok-test' && v.body.batchId === undefined && v.body.payouts.length === 3, v);
  check('lignes envoyées telles que dans le fichier (opérateur, numéro, montant, devise, pays, libellé)', JSON.stringify(v.body.payouts[1]) === JSON.stringify({ country: 'GAB', correspondent: 'AIRTEL_GAB', currency: 'XAF', msisdn: '24174000001', amount: '1000', description: 'Paie 1' }), v.body.payouts[1]);
  check('résultat affiché : 3 prêtes, solde annoncé, aucune envoi encore', /3 ligne\(s\) : 3 prête\(s\), 0 en échec/.test(p.out()) && /Solde XAF : disponible 97 000 XAF ; ce lot demande 3 060 XAF \(3 000 XAF \+ frais 60 XAF\) — suffisant/.test(p.out()) && p.count(SEND) === 0, p.out());
  check('bouton « Envoyer les 3 paiements » affiché et actif', p.visible('batch-send') && /Envoyer les 3 paiements/.test(p.$('batch-send').textContent) && p.$('batch-send').disabled === false);
  check('message : rien n\'a encore été envoyé', /Rien n'a encore été envoyé/.test(p.msg()));
  // fichier invalide : aucune requête
  p = load(); await p.open(); await p.pickText(H + '\nGAB,AIRTEL_GAB\n');
  check('fichier lisible mais incomplet : le contrôle serveur le dira ligne par ligne', p.$('batch-check').disabled === false);
  p = load(); await p.open(); await p.pickText('Nom,Tel\nA,B\n');
  check('mauvaises colonnes : message clair, « Contrôler » reste inactif, aucun appel', /Colonnes attendues/.test(p.msg()) && p.$('batch-check').disabled === true && p.calls.filter((c) => /batch/.test(c.url)).length === 0, p.msg());
  p = load(); await p.open(); await p.pickText(csv(101));
  check('101 lignes : refusé avant tout appel', /maximum 100/.test(p.msg()) && p.$('batch-check').disabled === true);
  p = load(); await p.open(); await p.pickText('x'.repeat(300 * 1024));
  check('fichier de plus de 256 Ko : refusé', /trop volumineux/.test(p.msg()) && p.$('batch-check').disabled === true);
  // lignes en échec
  p = load({ validate: (b) => ({ status: 200, body: { success: true, ready: false, total: 3, validLines: 1, failedLines: 2, balanceOk: true,
    balance: [{ currency: 'XAF', count: 1, available: 97000, amount: 1000, fees: 20, needed: 1020, ok: true, missing: 0 }],
    lines: [{ index: 0, status: 'READY', errors: [], fee: 20 }, { index: 1, status: 'FAILED', errors: ['Numéro invalide : chiffres seulement.', 'Montant sous le minimum de AIRTEL_GAB : 100.'], fee: null }, { index: 2, status: 'FAILED', errors: ['Opérateur inconnu : X.'], fee: null }] } }) });
  await p.open(); await p.pickText(csv(3)); await p.click('batch-check');
  check('lignes en échec : raison de chaque erreur affichée sous la ligne', /Numéro invalide/.test(p.out()) && /minimum de AIRTEL_GAB/.test(p.out()) && /Opérateur inconnu/.test(p.out()) && /1 prête\(s\), 2 en échec/.test(p.out()));
  check('lot non prêt : pas de bouton « Envoyer », message qui explique « tout ou rien »', !p.visible('batch-send') && /en entier ou pas du tout/.test(p.msg()), p.msg());
  // solde trop court
  p = load({ validate: () => ({ status: 200, body: { success: true, ready: false, total: 2, validLines: 2, failedLines: 0, balanceOk: false, balance: [{ currency: 'XAF', count: 2, available: 97000, amount: 120000, fees: 2400, needed: 122400, ok: false, missing: 25400 }], lines: [{ index: 0, status: 'READY', errors: [], fee: 1200 }, { index: 1, status: 'READY', errors: [], fee: 1200 }] } }) });
  await p.open(); await p.pickText(csv(2)); await p.click('batch-check');
  check('solde trop court : le manque est annoncé (25 400 XAF), pas de bouton « Envoyer »', /il manque 25 400 XAF/.test(p.out()) && !p.visible('batch-send') && /Le solde ne couvre pas tout le lot/.test(p.msg()), p.out());
  // erreurs du contrôle
  for (const [label, resp, re] of [['403', { status: 403, body: { success: false, error: 'Permission insuffisante' } }, /pas le droit/], ['429', { status: 429, body: { success: false } }, /Trop de demandes/], ['500', { status: 500, body: { success: false, error: 'Erreur lors du contrôle du lot' } }, /Erreur lors du contrôle/], ['réseau', 'network', /Erreur réseau : rien n'a été envoyé/]]) {
    p = load({ validate: resp }); await p.open(); await p.pickText(csv(1)); await p.click('batch-check');
    check(`contrôle impossible (${label}) : message clair, « Contrôler » de nouveau actif, rien envoyé`, re.test(p.msg()) && p.$('batch-check').disabled === false && p.count(SEND) === 0, p.msg());
  }
  p = load(); await p.open(); await p.pickText(csv(1)); p.$('batch-check').click(); p.$('batch-check').click(); await flush(100);
  check('double clic sur « Contrôler » : un seul appel', p.count(VAL) === 1, p.count(VAL));

  // ── C ────────────────────────────────────────────────────────────────────────────────────
  group('C. Envoi du lot');
  p = load(); await p.open(); await p.pickText(csv(3)); await p.click('batch-check'); await p.click('batch-send');
  let s = p.last(SEND);
  check('envoi : POST /pay/payouts/batch avec le jeton, batchId « dash-… » et les 3 lignes', !!s && s.method === 'POST' && s.headers.Authorization === 'Bearer tok-test' && /^dash-[A-Za-z0-9_-]{8,59}$/.test(s.body.batchId) && s.body.payouts.length === 3, s && s.body && s.body.batchId);
  check('les lignes envoyées sont exactement celles contrôlées', JSON.stringify(s.body.payouts) === JSON.stringify(p.last(VAL).body.payouts));
  check('résultat : « Lot enregistré », 3 envoyés, une ligne par paiement, bouton « Nouveau fichier »', /Lot enregistré/.test(p.out()) && /3 envoyé\(s\), 0 en échec sur 3/.test(p.out()) && (p.out().match(/Envoyée/g) || []).length === 3 && p.visible('batch-new'), p.out());
  check('lot complet : plus de bouton « Envoyer », message de suivi', !p.visible('batch-send') && /Lot envoyé\. Suivez les paiements/.test(p.msg()), p.msg());
  await p.click('batch-new');
  check('« Nouveau fichier » remet la page à zéro', p.out() === '' && p.msg() === '' && !p.visible('batch-new') && p.$('batch-check').disabled === true);
  // téléchargement du résultat
  p = load(); await p.open(); await p.pickText(H + '\nGAB,AIRTEL_GAB,XAF,24174709401,1000,"=HYPERLINK(""x"")"\n'); await p.click('batch-check'); await p.click('batch-send');
  const dlBtn = [...p.doc.querySelectorAll('#batch-out button')].find((b) => /CSV/.test(b.textContent)); dlBtn.click(); await flush();
  const dl = p.downloads[p.downloads.length - 1]; const text = await new Promise((res) => { const fr = new p.win.FileReader(); fr.onload = () => res(fr.result); fr.readAsText(dl.blob); });
  check('résultat téléchargeable : nom resultat-lot-….csv, en-tête, une ligne par paiement', /^resultat-lot-dash-/.test(dl.name) && /^Index,Telco,MSISDN,Amount,Currency,Status,Detail,PayoutId\r\n1,AIRTEL_GAB,24174709401,1000,XAF,INITIATED,,pid-0\r\n$/.test(text), text);
  // modèle
  p = load(); await p.open(); p.$('batch-template').click(); await flush();
  const tpl = await new Promise((res) => { const fr = new p.win.FileReader(); fr.onload = () => res(fr.result); fr.readAsText(p.downloads[0].blob); });
  check('modèle CSV : en-tête des 6 colonnes + une ligne d\'exemple lisible par la page elle-même', p.downloads[0].name === 'modele-paiement-groupe.csv' && !Mod.buildLines(tpl).error && Mod.buildLines(tpl).lines.length === 1, tpl);
  // formule neutralisée dans le CSV de résultat : vérifié sur une description dangereuse envoyée dans l'export via le numéro
  p = load(); await p.open(); await p.pickText(H + '\nGAB,=AIRTEL,XAF,24174709401,1000,x\n'); await p.click('batch-check'); await p.click('batch-send');
  [...p.doc.querySelectorAll('#batch-out button')].find((b) => /CSV/.test(b.textContent)).click(); await flush();
  const t2 = await new Promise((res) => { const fr = new p.win.FileReader(); fr.onload = () => res(fr.result); fr.readAsText(p.downloads[p.downloads.length - 1].blob); });
  check('export : une valeur du fichier qui commence par « = » est neutralisée', /,'=AIRTEL,/.test(t2) && !/,=AIRTEL,/.test(t2), t2);
  // double clic sur Envoyer
  p = load({ send: async (b) => { await flush(120); return okSend(b); } }); await p.open(); await p.pickText(csv(2)); await p.click('batch-check');
  p.$('batch-send').click(); p.$('batch-send').click(); p.$('batch-send').click(); await flush(300);
  check('triple clic sur « Envoyer » : un seul envoi', p.count(SEND) === 1, p.count(SEND));
  p = load({ send: async (b) => { await flush(120); return okSend(b); } }); await p.open(); await p.pickText(csv(2)); await p.click('batch-check');
  p.$('batch-send').click(); p.$('batch-send').disabled = false; p.$('batch-send').click(); await flush(300);
  check('même si le bouton est réactivé de force pendant l\'envoi : toujours un seul envoi (garde interne)', p.count(SEND) === 1, p.count(SEND));
  p = load({ validate: async (b) => { await flush(120); return okValidate(b); } }); await p.open(); await p.pickText(csv(1));
  p.$('batch-check').click(); p.$('batch-check').disabled = false; p.$('batch-check').click(); await flush(300);
  check('même si « Contrôler » est réactivé de force pendant le contrôle : un seul appel (garde interne)', p.count(VAL) === 1, p.count(VAL));
  p = load({ send: async (b) => { await flush(120); return okSend(b); } }); await p.open(); await p.pickText(csv(2)); await p.click('batch-check'); p.$('batch-send').click(); await flush(30);
  check('pendant l\'envoi : bouton inactif, message « ne fermez pas la page »', p.$('batch-send').disabled === true && /ne fermez pas la page/.test(p.$('batch-send').textContent), p.$('batch-send').textContent); await flush(300);
  // lot incomplet puis reprise
  let n = 0; const partial = (b) => { n++; if (n === 1) return { status: 200, body: { success: true, batchId: b.batchId, alreadySubmitted: false, total: 3, sent: 1, failed: 0, notSent: 2, complete: false, message: '2 ligne(s) pas encore envoyée(s) : renvoyez le même lot avec le même batchId pour terminer.', results: [{ index: 0, payoutId: 'a', status: 'INITIATED' }, { index: 1, payoutId: 'b', status: 'NOT_SENT', note: 'Pas encore envoyée : renvoyez le même lot (même batchId).' }, { index: 2, payoutId: 'c', status: 'NOT_SENT' }] } }; return { status: 200, body: { success: true, batchId: b.batchId, alreadySubmitted: true, total: 3, sent: 3, failed: 0, notSent: 0, complete: true, results: [0, 1, 2].map((i) => ({ index: i, payoutId: 'p' + i, status: 'INITIATED' })) } }; };
  p = load({ send: partial }); await p.open(); await p.pickText(csv(3)); await p.click('batch-check'); await p.click('batch-send');
  check('lot incomplet : 2 « Pas encore envoyée », bouton « Reprendre l\'envoi (2 restante(s)) », message de reprise', (p.out().match(/Pas encore envoyée/g) || []).length >= 2 && p.visible('batch-send') && /Reprendre l'envoi \(2 restante/.test(p.$('batch-send').textContent) && /renvoyez le même lot/.test(p.msg()), p.msg());
  const firstId = p.last(SEND).body.batchId; await p.click('batch-send');
  check('reprise : MÊME batchId et mêmes lignes, sans nouveau contrôle', p.count(SEND) === 2 && p.calls.filter((c) => SEND.test(c.url))[1].body.batchId === firstId && JSON.stringify(p.calls.filter((c) => SEND.test(c.url))[1].body.payouts) === JSON.stringify(p.calls.filter((c) => SEND.test(c.url))[0].body.payouts) && p.count(VAL) === 1);
  check('après la reprise : lot complet, « déjà enregistré : aucun paiement doublé »', /aucun paiement n'a été doublé/.test(p.out()) && !p.visible('batch-send') && /3 envoyé\(s\)/.test(p.out()));
  // lignes refusées par l'opérateur
  p = load({ send: (b) => ({ status: 200, body: { success: true, batchId: b.batchId, alreadySubmitted: false, total: 2, sent: 1, failed: 1, notSent: 0, complete: true, results: [{ index: 0, payoutId: 'a', status: 'INITIATED' }, { index: 1, payoutId: 'b', status: 'FAILED', error: 'Numéro invalide' }] } }) });
  await p.open(); await p.pickText(csv(2)); await p.click('batch-check'); await p.click('batch-send');
  check('ligne refusée : « Échec » avec la raison, message qui dit que le montant est libéré', /Échec/.test(p.out()) && /Numéro invalide/.test(p.out()) && /1 ligne\(s\) refusée\(s\), leur montant est libéré/.test(p.msg()), p.msg());
  // coupure réseau pendant l'envoi
  let calls = 0; p = load({ send: (b) => { calls++; return calls === 1 ? 'network' : okSend(b); } }); await p.open(); await p.pickText(csv(2)); await p.click('batch-check'); await p.click('batch-send');
  check('coupure pendant l\'envoi : message « le lot a peut-être été enregistré », bouton de nouveau actif', /peut-être été enregistré/.test(p.msg()) && p.$('batch-send').disabled === false && p.visible('batch-send'), p.msg());
  const id1 = p.last(SEND).body.batchId; await p.click('batch-send');
  check('nouvel essai : MÊME batchId (jamais de double paiement), puis résultat affiché', p.calls.filter((c) => SEND.test(c.url))[1].body.batchId === id1 && /Lot enregistré/.test(p.out()));
  // refus du serveur à l'envoi
  for (const [label, resp, re] of [['solde devenu insuffisant (400)', { status: 400, body: { success: false, error: "Lot refusé : Solde insuffisant. Il manque 500 XAF. Rien n'a été envoyé." } }, /Il manque 500 XAF/], ['batchId déjà utilisé (409)', { status: 409, body: { success: false, error: 'Ce batchId a déjà servi pour un lot différent. Utilisez un nouveau batchId.' } }, /batchId a déjà servi/], ['droits (403)', { status: 403, body: { success: false, error: 'Permission insuffisante' } }, /pas le droit/], ['500', { status: 500, body: { success: false, error: "Erreur lors de l'envoi du lot. Renvoyez le même lot avec le même batchId : aucune ligne ne sera payée deux fois." } }, /aucune ligne ne sera payée deux fois/]]) {
    p = load({ send: resp }); await p.open(); await p.pickText(csv(2)); await p.click('batch-check'); await p.click('batch-send');
    check(`envoi refusé (${label}) : message du serveur affiché, aucun résultat affiché`, re.test(p.msg()) && !/Lot enregistré/.test(p.out()), p.msg());
  }
  p = load({ send: { status: 400, body: { success: false, error: 'Lot refusé : Solde insuffisant.' } } }); await p.open(); await p.pickText(csv(2)); await p.click('batch-check'); await p.click('batch-send');
  check('refus avant envoi : « Envoyer » disparaît, il faut contrôler de nouveau', !p.visible('batch-send') && p.$('batch-check').disabled === false);
  // nouveau fichier = nouveau lot
  p = load(); await p.open(); await p.pickText(csv(2)); await p.click('batch-check'); await p.click('batch-send'); const a1 = p.last(SEND).body.batchId;
  await p.click('batch-new'); await p.pickText(csv(2)); await p.click('batch-check'); await p.click('batch-send'); const a2 = p.last(SEND).body.batchId;
  check('un autre fichier = un autre batchId', a1 !== a2 && /^dash-/.test(a2));
  p = load(); await p.open(); await p.pickText(csv(2)); await p.click('batch-check'); await p.pickText(csv(2, { 4: '2000' }));
  check('choisir un autre fichier après le contrôle efface le contrôle : plus de bouton « Envoyer »', !p.visible('batch-send') && p.out() === '');
  p = load(); await p.open(); await p.pickText(csv(2)); await p.click('batch-check'); await p.click('batch-send');
  check('l\'envoi ne part qu\'après un contrôle réussi (le bouton n\'existe pas avant)', p.count(SEND) === 1 && p.count(VAL) === 1);
  p = load(); await p.open(); await p.pickText(csv(2)); p.$('batch-send').click(); await flush();
  check('« Envoyer » sans contrôle (bouton caché, déclenché de force) : aucun appel', p.count(SEND) === 0);

  // ── D ────────────────────────────────────────────────────────────────────────────────────
  group('D. Droits');
  p = load({ role: 'MERCHANT_VIEWER' }); await p.open();
  check('Lecteur : la page s\'affiche avec une explication', !!p.$('batch-denied') && /pas d'envoyer un paiement groupé/.test(p.$('batch-denied').textContent));
  await p.pickText(csv(2)); await p.click('batch-check');
  check('Lecteur : le contrôle fonctionne mais le bouton « Envoyer » est inactif', p.visible('batch-send') && p.$('batch-send').disabled === true);
  p.$('batch-send').disabled = false; p.$('batch-send').click(); await flush();
  check('Lecteur : aucun envoi, même si on réactive le bouton de force et qu\'on clique', p.count(SEND) === 0);
  for (const role of ['MERCHANT_OWNER', 'MERCHANT_ADMIN', 'MERCHANT']) { p = load({ role }); await p.open(); check(`rôle ${role} : pas de message d'interdiction`, !p.$('batch-denied')); }
  p = load({ role: 'USER' }); await p.open(); check('rôle inconnu : traité comme sans droit', !!p.$('batch-denied'));

  // ── E ────────────────────────────────────────────────────────────────────────────────────
  group('E. Données hostiles, mentions, documentation');
  const HOSTILE = '<img src=x onerror="window.__pwn=1">';
  p = load({ validate: () => ({ status: 200, body: { success: true, ready: false, total: 1, validLines: 0, failedLines: 1, balanceOk: true, balance: [{ currency: 'XAF', count: 0, available: 1, amount: 0, fees: 0, needed: 0, ok: true, missing: 0 }], lines: [{ index: 0, status: 'FAILED', errors: [HOSTILE], fee: null }] } }) });
  await p.open(); await p.pickText(H + '\nGAB,' + HOSTILE.replace(/,/g, '') + ',XAF,<b>1</b>,<script>window.__pwn=2</script>,"' + HOSTILE.replace(/"/g, '""') + '"\n'); await p.click('batch-check');
  check('erreurs du serveur et valeurs du fichier : affichées comme du texte, aucune balise créée, aucun script exécuté', p.doc.querySelectorAll('#batch-out img, #batch-out script, #batch-out b').length === 0 && p.win.__pwn === undefined && /<img src=x/.test(p.out()), p.out().slice(0, 200));
  p = load({ send: (b) => ({ status: 200, body: { success: true, batchId: b.batchId, alreadySubmitted: false, total: 1, sent: 0, failed: 1, notSent: 0, complete: true, results: [{ index: 0, payoutId: 'x', status: 'FAILED', error: HOSTILE, note: HOSTILE }] } }) });
  await p.open(); await p.pickText(csv(1)); await p.click('batch-check'); await p.click('batch-send');
  check('résultat hostile : texte seulement', p.doc.querySelectorAll('#batch-out img').length === 0 && p.win.__pwn === undefined && /<img src=x/.test(p.out()));
  p = load({ send: { status: 400, body: { success: false, error: HOSTILE } } }); await p.open(); await p.pickText(csv(1)); await p.click('batch-check'); await p.click('batch-send');
  check('message d\'erreur hostile : texte seulement', p.doc.querySelectorAll('#batch-msg img').length === 0 && p.win.__pwn === undefined && /<img src=x/.test(p.msg()));
  check('aucun innerHTML dans batch-payout.js', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(BATCH));
  check('aucune mention du prestataire dans la page, le script et la documentation', !/pawa/i.test(BATCH) && !/pawa/i.test(APP) && !/pawa/i.test(DOCS));
  check('le script est chargé par app.html, avant le script principal', (() => { const i = APP.indexOf('<script src="/batch-payout.js"></script>'); const j = APP.indexOf('function showPanel'); return i > 0 && j > i; })());
  check('documentation : section « /api/pay/payouts/batch » avec batchId, 100 lignes, tout ou rien, 409, validate', /\/api\/pay\/payouts\/batch<\/span>/.test(DOCS) && /batchId/.test(DOCS) && /100 lignes/.test(DOCS) && /en entier ou pas du tout/.test(DOCS) && /409/.test(DOCS) && /\/api\/pay\/payouts\/batch\/validate/.test(DOCS));
  check('documentation : placée juste après le payout seul et avant le statut d\'une collecte', (() => { const a = DOCS.indexOf('/api/pay/payouts</span>'); const b = DOCS.indexOf('/api/pay/payouts/batch</span>'); const c = DOCS.indexOf('/api/deposits/:depositId</span>'); return a > 0 && b > a && c > b; })());
  p = load(); await flush(); p.$('nav-batch').click(); await flush();
  check('le bouton du menu ouvre bien la page « Paiement groupé »', p.$('panel-batch').classList.contains('active') && !p.$('panel-overview').classList.contains('active') && !!p.$('batch-file'));
  p = load(); await p.open();
  check('les autres pages du dashboard fonctionnent encore : « Retrait » s\'ouvre sans erreur', (() => { try { p.win.showPanel('retrait'); return p.$('panel-retrait').classList.contains('active') && !p.$('panel-batch').classList.contains('active'); } catch (e) { return false; } })() && p.errors.length === 0, p.errors.slice(0, 2));


  // ── F ────────────────────────────────────────────────────────────────────────────────────
  group('F. Anglais');
  const FRENCH = /Contrôler|Envoyer|Paiement|Modèle|ligne\(s\)|Colonnes|opérateur|bénéficiaires|Nouveau fichier|en échec|prête/i;
  check('lecture du CSV : messages en anglais (colonnes, vide, trop long, guillemet, ligne trop large)', /^Expected columns: Country, Telco/.test(Mod.buildLines('Nom,Tel\nA,B\n', 'en').error) && /Missing: country, telco/.test(Mod.buildLines('Nom,Tel\nA,B\n', 'en').error) && /Unknown: nom, tel/.test(Mod.buildLines('Nom,Tel\nA,B\n', 'en').error) && /is empty/.test(Mod.buildLines('', 'en').error) && /maximum 100 per batch/.test(Mod.buildLines(csv(101), 'en').error) && /quote is not closed/.test(Mod.buildLines(H + '\nGAB,"x\n', 'en').error) && /Line 3: too many columns \(7 instead of 6\)/.test(Mod.buildLines(H + '\n' + row(0) + '\n' + row(1) + ',extra\n', 'en').error) && /only contains the header/.test(Mod.buildLines(H + '\n', 'en').error));
  check('sans langue précisée : français (le défaut de la page)', /^Colonnes attendues/.test(Mod.buildLines('Nom,Tel\nA,B\n').error) && /^Colonnes attendues/.test(Mod.buildLines('Nom,Tel\nA,B\n', 'de').error));
  check('les deux langues ont exactement les mêmes textes (aucune clé oubliée)', JSON.stringify(Object.keys(Mod.texts.fr).sort()) === JSON.stringify(Object.keys(Mod.texts.en).sort()) && Object.keys(Mod.texts.fr).every((k) => Array.isArray(Mod.texts.fr[k]) ? Mod.texts.fr[k].length === Mod.texts.en[k].length : (typeof Mod.texts.fr[k] === 'string' && typeof Mod.texts.en[k] === 'string')));
  check('mêmes variables {x} dans chaque texte français et anglais', Object.keys(Mod.texts.fr).every((k) => typeof Mod.texts.fr[k] !== 'string' || (Mod.texts.fr[k].match(/\{\w+\}/g) || []).sort().join() === (Mod.texts.en[k].match(/\{\w+\}/g) || []).sort().join()));
  p = load({ lang: 'en' }); await p.open();
  check('menu : « Bulk payout » (après « Withdrawal »), titre « Bulk payout »', (() => { const items = [...p.doc.querySelectorAll('.sidebar-nav .nav-item')].map((n) => norm(n.textContent)); const i = items.findIndex((x) => /^Withdrawal/.test(x)); return /Bulk payout/.test(items[i + 1]); })() && /Bulk\s+payout/.test(p.$('topbar-title').textContent), p.$('topbar-title').textContent);
  check('page entièrement en anglais, aucun mot français', !FRENCH.test(norm(p.$('batch-mount').textContent)) && /Pay up to 100 recipients at once/.test(p.$('batch-mount').textContent) && /Expected|Columns: Country, Telco, Currency, MSISDN, Amount, Description/.test(p.$('batch-mount').textContent) && /CSV template/.test(p.$('batch-template').textContent) && p.$('batch-check').textContent === 'Check', norm(p.$('batch-mount').textContent).slice(0, 200));
  await p.pickText(csv(3));
  check('fichier choisi : « lot.csv: 3 line(s). Click "Check". »', /lot\.csv: 3 line\(s\)\. Click "Check"\./.test(norm(p.$('batch-mount').textContent)));
  await p.click('batch-check');
  check('contrôle en anglais : résumé, solde (séparateur anglais), statuts, colonnes', /3 line\(s\): 3 ready, 0 failed\./.test(p.out()) && /Balance XAF: available 97,000 XAF; this batch needs 3,060 XAF \(3,000 XAF \+ fees 60 XAF\) — sufficient\./.test(p.out()) && (p.out().match(/Ready/g) || []).length === 3 && /#OperatorNumberAmountFeeStatus/.test(p.out()) && !FRENCH.test(p.out()), p.out().slice(0, 300));
  check('bouton « Send the 3 payments », message « All set. Nothing has been sent yet. »', /Send the 3 payments/.test(p.$('batch-send').textContent) && p.msg() === 'All set. Nothing has been sent yet.', p.msg());
  await p.click('batch-send');
  check('envoi en anglais : « Batch recorded. », « 3 sent, 0 failed out of 3. », statuts « Sent », colonnes, message final', /Batch recorded\./.test(p.out()) && /3 sent, 0 failed out of 3\./.test(p.out()) && (p.out().match(/Sent/g) || []).length >= 3 && /#OperatorNumberAmountStatus/.test(p.out()) && p.msg() === 'Batch sent. Follow the payments in "Transactions".' && p.$('batch-new').textContent === 'New file' && !FRENCH.test(p.out()), [p.msg(), p.out().slice(0, 200)]);
  // échecs de ligne, solde, refus
  p = load({ lang: 'en', validate: () => ({ status: 200, body: { success: true, ready: false, total: 2, validLines: 1, failedLines: 1, balanceOk: false, balance: [{ currency: 'XAF', count: 1, available: 97000, amount: 120000, fees: 2400, needed: 122400, ok: false, missing: 25400 }], lines: [{ index: 0, status: 'READY', errors: [], fee: 1 }, { index: 1, status: 'FAILED', errors: ['Numéro invalide : chiffres seulement.'], fee: null }] } }) });
  await p.open(); await p.pickText(csv(2)); await p.click('batch-check');
  check('lignes en échec et solde court en anglais ; l\'erreur du serveur reste telle quelle', /1 ready, 1 failed/.test(p.out()) && /25,400 XAF short/.test(p.out()) && /Failed/.test(p.out()) && /Numéro invalide : chiffres seulement\./.test(p.out()) && /Fix the failed lines in your file/.test(p.msg()), p.msg());
  p = load({ lang: 'en', validate: () => ({ status: 200, body: { success: true, ready: false, total: 1, validLines: 1, failedLines: 0, balanceOk: false, balance: [{ currency: 'XAF', count: 1, available: 1, amount: 5, fees: 1, needed: 6, ok: false, missing: 5 }], lines: [{ index: 0, status: 'READY', errors: [], fee: 1 }] } }) });
  await p.open(); await p.pickText(csv(1)); await p.click('batch-check');
  check('solde insuffisant : message anglais', p.msg() === 'Your balance does not cover the whole batch. Nothing will be sent.', p.msg());
  for (const [label, resp, re] of [['403', { status: 403, body: { success: false } }, /^You are not allowed to send a bulk payout\.$/], ['429', { status: 429, body: { success: false } }, /^Too many requests\. Wait a minute/], ['sans message', { status: 500, body: {} }, /^Check unavailable right now\.$/], ['réseau', 'network', /^Network error: nothing was sent\.$/]]) {
    p = load({ lang: 'en', validate: resp }); await p.open(); await p.pickText(csv(1)); await p.click('batch-check');
    check(`contrôle impossible (${label}) : message anglais`, re.test(p.msg()), p.msg());
  }
  p = load({ lang: 'en', send: { status: 500, body: {} } }); await p.open(); await p.pickText(csv(1)); await p.click('batch-check'); await p.click('batch-send');
  check('envoi impossible sans message du serveur : texte anglais de repli', /^Sending unavailable right now\. You can try again/.test(p.msg()), p.msg());
  p = load({ lang: 'en', send: 'network' }); await p.open(); await p.pickText(csv(1)); await p.click('batch-check'); await p.click('batch-send');
  check('coupure pendant l\'envoi : message anglais, bouton de nouveau « Send the 1 payments »', /^Connection lost: the batch may have been recorded/.test(p.msg()) && /Send the 1 payments/.test(p.$('batch-send').textContent), [p.msg(), p.$('batch-send').textContent]);
  let k = 0; const part = (b) => ({ status: 200, body: { success: true, batchId: b.batchId, alreadySubmitted: k++ > 0, total: 3, sent: 1, failed: 0, notSent: 2, complete: false, message: '2 ligne(s) pas encore envoyée(s) : renvoyez le même lot.', results: [{ index: 0, payoutId: 'a', status: 'INITIATED' }, { index: 1, payoutId: 'b', status: 'NOT_SENT' }, { index: 2, payoutId: 'c', status: 'NOT_SENT' }] } });
  p = load({ lang: 'en', send: part }); await p.open(); await p.pickText(csv(3)); await p.click('batch-check'); await p.click('batch-send');
  check('lot incomplet en anglais : « Resume sending (2 remaining) », « Not sent yet », message anglais (pas celui du serveur)', /Resume sending \(2 remaining\)/.test(p.$('batch-send').textContent) && /Not sent yet/.test(p.out()) && /1 sent, 0 failed, 2 not sent yet out of 3\./.test(p.out()) && /^Some lines have not been sent yet: resume sending/.test(p.msg()), [p.msg(), p.out().slice(0, 160)]);
  await p.click('batch-send');
  check('reprise en anglais : « This batch was already recorded: no payment was duplicated. »', /This batch was already recorded: no payment was duplicated\./.test(p.out()));
  p = load({ lang: 'en', send: (b) => ({ status: 200, body: { success: true, batchId: b.batchId, alreadySubmitted: false, total: 2, sent: 1, failed: 1, notSent: 0, complete: true, results: [{ index: 0, payoutId: 'a', status: 'COMPLETED' }, { index: 1, payoutId: 'b', status: 'FAILED', error: 'Numéro invalide' }] } }) });
  await p.open(); await p.pickText(csv(2)); await p.click('batch-check'); await p.click('batch-send');
  check('ligne refusée en anglais : « Paid », « Failed », message « 1 line(s) refused, their amount is released… »', /Paid/.test(p.out()) && /Failed/.test(p.out()) && /Numéro invalide/.test(p.out()) && /^Batch processed: 1 line\(s\) refused, their amount is released\./.test(p.msg()), p.msg());
  p = load({ lang: 'en', role: 'MERCHANT_VIEWER' }); await p.open();
  check('Lecteur en anglais : explication en anglais', /^Your role lets you view this page, but not send a bulk payout\.$/.test(norm(p.$('batch-denied').textContent)));
  p = load({ lang: 'en' }); await p.open(); await p.pickText('Nom,Tel\nA,B\n');
  check('fichier aux mauvaises colonnes en anglais : message anglais', /^Expected columns: Country, Telco/.test(p.msg()) && p.$('batch-check').disabled === true, p.msg());
  p = load({ lang: 'en' }); await p.open(); await p.pickText('x'.repeat(300 * 1024));
  check('fichier trop gros en anglais : « File too large. »', p.msg() === 'File too large.', p.msg());
  // changement de langue en direct
  p = load(); await p.open();
  check('par défaut : français', /Payez jusqu'à 100 bénéficiaires/.test(p.$('batch-mount').textContent) && p.$('batch-check').textContent === 'Contrôler');
  await p.pickText(csv(3)); await p.click('batch-check');
  const idBefore = p.last(VAL).body.payouts; const linesBefore = JSON.stringify(idBefore);
  p.win.dashSetLang('en'); await flush();
  check('passage en anglais : page, fichier, tableau, solde, bouton, message tous retraduits', p.$('batch-check').textContent === 'Check' && /lot\.csv: 3 line\(s\)/.test(norm(p.$('batch-mount').textContent)) && /3 line\(s\): 3 ready/.test(p.out()) && /Balance XAF: available 97,000 XAF/.test(p.out()) && /Send the 3 payments/.test(p.$('batch-send').textContent) && p.msg() === 'All set. Nothing has been sent yet.' && !FRENCH.test(norm(p.$('batch-mount').textContent) + p.out() + p.msg()) && /Bulk\s+payout/.test(p.$('topbar-title').textContent), p.out().slice(0, 200));
  check('le menu change aussi (« Bulk payout »)', /Bulk payout/.test(norm(p.$('nav-batch').textContent)));
  check('rien n\'est perdu : pas de nouvel appel réseau, « Check » toujours actif, même contrôle', p.count(VAL) === 1 && p.$('batch-check').disabled === false && p.visible('batch-send'));
  await p.click('batch-send'); const sentEn = p.last(SEND);
  check('envoi après le changement de langue : mêmes lignes qu\'au contrôle, batchId valide, résultat en anglais', JSON.stringify(sentEn.body.payouts) === linesBefore && /^dash-/.test(sentEn.body.batchId) && /Batch recorded\./.test(p.out()) && /Batch sent\./.test(p.msg()));
  p.win.dashSetLang('fr'); await flush();
  check('retour au français : résultat, message, bouton « Nouveau fichier » retraduits ; même résultat', /Lot enregistré\./.test(p.out()) && /3 envoyé\(s\), 0 en échec sur 3\./.test(p.out()) && /^Lot envoyé\./.test(p.msg()) && p.$('batch-new').textContent === 'Nouveau fichier' && p.count(SEND) === 1);
  // changement de langue pendant un lot incomplet : la reprise garde le même batchId
  k = 0; p = load({ send: part }); await p.open(); await p.pickText(csv(3)); await p.click('batch-check'); await p.click('batch-send'); const first = p.last(SEND).body.batchId;
  p.win.dashSetLang('en'); await flush();
  check('lot incomplet puis changement de langue : « Resume sending (2 remaining) », message anglais', /Resume sending \(2 remaining\)/.test(p.$('batch-send').textContent) && /^Some lines have not been sent yet/.test(p.msg()), p.msg());
  await p.click('batch-send');
  check('reprise après changement de langue : même batchId', p.calls.filter((c) => SEND.test(c.url))[1].body.batchId === first);
  // message du serveur : affiché tel quel, aussi après changement de langue
  p = load({ validate: { status: 500, body: { success: false, error: 'Erreur lors du contrôle du lot' } } }); await p.open(); await p.pickText(csv(1)); await p.click('batch-check');
  check('message d\'erreur du serveur : affiché tel quel dans la langue du serveur', p.msg() === 'Erreur lors du contrôle du lot');
  p.win.dashSetLang('en'); await flush();
  check('et il reste affiché après changement de langue', p.msg() === 'Erreur lors du contrôle du lot');
  check('anglais : toujours aucune mention du prestataire, aucun innerHTML', !/pawa/i.test(JSON.stringify(Mod.texts)) && !/innerHTML/.test(BATCH));

  const bad = groups.filter((g) => g.fails.length);
  groups.forEach((g) => log((g.fails.length ? '✗ ' : '✓ ') + g.n + `  (${g.pass}/${g.pass + g.fails.length})`));
  bad.forEach((g) => g.fails.forEach((f) => log('   ✗ ' + g.n.split('.')[0] + ' · ' + f)));
  log(`\n${ok} / ${total} vérifications réussies`); process.exit(ok === total ? 0 : 1);
})().catch((e) => { log('ERREUR', e.stack); process.exit(2); });
