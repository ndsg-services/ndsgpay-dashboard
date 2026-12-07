// Test de la réinitialisation du mot de passe : le VRAI app.html + password-change.js dans JSDOM (côté client),
// et admin-reset.js + le câblage de admin.html (côté admin NDSG), avec un faux serveur.
//  A. Écran « Choisissez un nouveau mot de passe » : affiché seulement si le mot de passe est temporaire, rien d'autre ne se charge avant
//  B. Contrôles avant envoi (champs, correspondance, longueur, différent du temporaire) : aucun appel réseau
//  C. Envoi : requête, nouveau jeton gardé, application chargée avec ce jeton ; refus du serveur, panne réseau, 429, double clic
//  D. Reprise : refus 403 PASSWORD_CHANGE_REQUIRED d'une action, panne au démarrage, déconnexion, langue FR/EN
//  E. Fiche marchand (admin) : un bouton par utilisateur, confirmation, mot de passe affiché une seule fois, copie, masquage, erreurs
//  F. Sécurité : texte hostile affiché comme du texte, aucun mot de passe gardé dans le navigateur, aucune mention du prestataire
const { JSDOM, VirtualConsole } = require('jsdom');          // voir tests/README.md
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (f, env) => fs.readFileSync(process.env[env] || path.join(ROOT, f), 'utf8');
const APP = read('app.html', 'APP_HTML'); const PWD = read('password-change.js', 'PWD_JS'); const BATCH = read('batch-payout.js', 'BATCH_JS');
const ADMIN_HTML = read('admin.html', 'ADMIN_HTML'); const RESET = read('admin-reset.js', 'RESET_JS');
const inlineApp = (html) => html.replace('<script src="/batch-payout.js"></script>', () => '<script>' + BATCH + '</script>').replace('<script src="/password-change.js"></script>', () => '<script>' + PWD + '</script>');
const API = 'https://ndsgpay-backend.vercel.app/api';
const log = console.log.bind(console); const flush = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const groups = []; let G; let total = 0; let ok = 0;
const group = (n) => { G = { n, pass: 0, fails: [] }; groups.push(G); };
const check = (name, cond, detail) => { total++; if (cond) { ok++; G.pass++; } else G.fails.push(name + (detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); };
const norm = (t) => String(t).replace(/[  ]/g, ' ').replace(/\s+/g, ' ').trim();

const TEMP = 'Kd7m-Qp4w-Tn9h'; const NEWPWD = 'MonNouveauMdp-2026';
const MERCH = { id: 'm1', name: 'Client SARL', isActive: true, apiKey: 'k', depositFee: 0.03, payoutFee: 0.02 };

// ── Faux serveur (côté client) ─────────────────────────────────────────────────────────────────
function loadApp({ flagged = true, role = 'MERCHANT_VIEWER', lang, me, password, stats, token = 'tok-temp', cachedFlag } = {}) {
  const calls = []; const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/navigation to another Document|Not implemented/.test(e.message)) errors.push(e.message); });
  const nav = []; const state = { me, password, stats };
  const dom = new JSDOM(inlineApp(APP), {
    url: 'https://ndsgpay.ndsgservices.com/app.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      win.scrollTo = () => {}; win.__ndsgNavigate = (u) => nav.push(u);
      win.matchMedia = win.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      if (lang) win.localStorage.setItem('ndsgpayDashLang', lang);
      win.sessionStorage.setItem('ndsgpay_jwt', token);
      win.sessionStorage.setItem('ndsgpay_merchant', JSON.stringify(MERCH));
      win.sessionStorage.setItem('ndsgpay_user', JSON.stringify({ id: 'u1', role, mustChangePassword: cachedFlag === undefined ? flagged : cachedFlag }));
      win.fetch = async (url, opts = {}) => {
        const call = { url: String(url), method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body ? JSON.parse(opts.body) : null }; calls.push(call);
        let r;
        if (/\/auth\/me$/.test(url)) r = typeof state.me === 'function' ? state.me(call, calls) : (state.me || { status: 200, body: { success: true, user: { id: 'u1', email: 'c@x.test', name: 'C', role, mustChangePassword: flagged && !state.changed }, merchant: MERCH } });
        else if (/\/auth\/password$/.test(url)) r = typeof state.password === 'function' ? state.password(call, calls) : (state.password || { status: 200, body: { success: true, message: 'ok', token: 'tok-libre' } });
        else if (state.stats) r = typeof state.stats === 'function' ? state.stats(call, calls) : state.stats;
        else r = { status: 200, body: { success: true } };
        r = await r;
        if (r === 'network') throw new TypeError('Failed to fetch');
        if (/\/auth\/password$/.test(url) && r.body && r.body.success) state.changed = true;   // le serveur baisse le drapeau
        return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body, clone() { return this; } };
      };
    },
  });
  const win = dom.window; const doc = win.document; const $ = (id) => doc.getElementById(id);
  return {
    win, doc, $, calls, errors, nav, state,
    overlay: () => $('pwdf-overlay'), shown: () => !!$('pwdf-overlay') && $('pwdf-overlay').style.display !== 'none',
    appShown: () => $('app').style.display === 'block',
    fill: (cur, nw, cf) => { $('pwdf-current').value = cur; $('pwdf-next').value = nw; $('pwdf-confirm').value = cf; },
    submit: async () => { $('pwdf-form').dispatchEvent(new win.Event('submit', { cancelable: true, bubbles: true })); await flush(60); },
    msg: () => ($('pwdf-msg').style.display === 'none' ? '' : norm($('pwdf-msg').textContent)),
    count: (re, m) => calls.filter((c) => re.test(c.url) && (!m || c.method === m)).length,
    last: (re) => calls.filter((c) => re.test(c.url)).pop(),
    text: () => norm(doc.body.textContent),
  };
}
const ME = /\/auth\/me$/; const PW = /\/auth\/password$/;

(async () => {
  // ── A ──────────────────────────────────────────────────────────────
  group('A. Écran de changement : seulement pour un mot de passe temporaire');
  let p = loadApp({ flagged: false }); await flush(60);
  check('la page se charge sans erreur de script', p.errors.length === 0, p.errors.slice(0, 2));
  check('mot de passe ordinaire : pas d\'écran de changement, application chargée', !p.shown() && p.appShown() && /Client SARL/.test(p.$('app').textContent));
  p = loadApp({ flagged: true }); await flush(60);
  check('mot de passe temporaire : écran affiché, plein écran, au-dessus de tout', p.shown() && /position:\s*fixed/.test(p.overlay().getAttribute('style')) && Number(/z-index:\s*(\d+)/.exec(p.overlay().getAttribute('style'))[1]) >= 10000);
  check('titre et explication en français, bouton « Enregistrer et continuer »', /Choisissez un nouveau mot de passe/.test(p.text()) && /réinitialisé par NDSG/.test(p.text()) && norm(p.$('pwdf-submit').textContent) === 'Enregistrer et continuer');
  check('l\'application n\'est PAS chargée derrière l\'écran', !p.appShown());
  check('seul appel réseau : la lecture du profil (/auth/me) avec le jeton', p.calls.length === 1 && ME.test(p.calls[0].url) && p.calls[0].headers.Authorization === 'Bearer tok-temp', p.calls.map((c) => c.url));
  check('trois champs mot de passe, avec les bons « autocomplete »', ['pwdf-current', 'pwdf-next', 'pwdf-confirm'].map((i) => p.$(i).type + ':' + p.$(i).getAttribute('autocomplete')).join() === 'password:current-password,password:new-password,password:new-password');
  check('accessibilité : rôle dialogue modal, titre relié', p.overlay().getAttribute('role') === 'dialog' && p.overlay().getAttribute('aria-modal') === 'true' && p.overlay().getAttribute('aria-labelledby') === 'pwdf-title');
  check('la page ne défile plus derrière l\'écran', p.doc.body.style.overflow === 'hidden');
  const Pwd = require(path.join(ROOT, 'password-change.js'));
  check('needsChange : seul le booléen vrai compte (pas « false », « true », 1, null, objet vide)', Pwd.needsChange({ mustChangePassword: true }) === true && [{ mustChangePassword: 'false' }, { mustChangePassword: 'true' }, { mustChangePassword: 1 }, { mustChangePassword: false }, { mustChangePassword: null }, {}, null, undefined].every((u) => Pwd.needsChange(u) === false));
  p = loadApp({ flagged: false, cachedFlag: false, me: { status: 403, body: { success: false, code: 'PASSWORD_CHANGE_REQUIRED', error: 'x' } } }); await flush(60);
  check('le serveur refuse même la lecture du profil (403 PASSWORD_CHANGE_REQUIRED) : écran affiché, application NON chargée derrière', p.shown() && !p.appShown());
  p = loadApp({ flagged: false, cachedFlag: true }); await flush(60);
  check('le serveur fait foi : drapeau faux côté serveur → pas d\'écran, même si le navigateur gardait « vrai »', !p.shown() && p.appShown());

  // ── B ──────────────────────────────────────────────────────────────
  group('B. Contrôles avant envoi (aucun appel réseau)');
  p = loadApp(); await flush(60); const n0 = p.calls.length;
  p.fill('', '', ''); await p.submit(); check('champs vides → « Tous les champs sont requis. »', p.msg() === 'Tous les champs sont requis.' && p.calls.length === n0, p.msg());
  p.fill(TEMP, NEWPWD, ''); await p.submit(); check('confirmation vide → champs requis', /requis/.test(p.msg()) && p.calls.length === n0);
  p.fill(TEMP, NEWPWD, NEWPWD + 'x'); await p.submit(); check('confirmation différente → message', /ne correspondent pas/.test(p.msg()) && p.calls.length === n0, p.msg());
  p.fill(TEMP, 'court', 'court'); await p.submit(); check('moins de 8 caractères → message', /au moins 8 caractères/.test(p.msg()) && p.calls.length === n0, p.msg());
  p.fill(TEMP, 'Abcdefg', 'Abcdefg'); await p.submit(); check('7 caractères refusés', /au moins 8/.test(p.msg()) && p.calls.length === n0);
  p.fill(TEMP, TEMP, TEMP); await p.submit(); check('nouveau = temporaire → message, rien envoyé', /différent du mot de passe temporaire/.test(p.msg()) && p.calls.length === n0, p.msg());
  p.fill(TEMP, '12345678', '12345678'); await p.submit(); check('8 caractères pile acceptés par le contrôle local (partent au serveur)', p.count(PW, 'PATCH') === 1);

  // ── C ──────────────────────────────────────────────────────────────
  group('C. Envoi');
  p = loadApp(); await flush(60); p.fill(TEMP, NEWPWD, NEWPWD); await p.submit();
  const req = p.last(PW);
  check('PATCH /auth/password avec le jeton et les deux mots de passe', !!req && req.method === 'PATCH' && req.headers.Authorization === 'Bearer tok-temp' && req.body.currentPassword === TEMP && req.body.newPassword === NEWPWD && Object.keys(req.body).length === 2, req);
  check('succès : l\'écran disparaît', !p.shown() && p.doc.body.style.overflow === '');
  check('le NOUVEAU jeton remplace l\'ancien (navigateur et page)', p.win.sessionStorage.getItem('ndsgpay_jwt') === 'tok-libre' && p.win.eval('jwtToken') === 'tok-libre');
  check('le drapeau est baissé dans le navigateur', JSON.parse(p.win.sessionStorage.getItem('ndsgpay_user')).mustChangePassword === false);
  const me2 = p.calls.filter((c) => ME.test(c.url));
  check('l\'application se charge ensuite : /auth/me relu avec le nouveau jeton', me2.length === 2 && me2[1].headers.Authorization === 'Bearer tok-libre' && p.appShown() && /Client SARL/.test(p.$('app').textContent), me2.map((c) => c.headers.Authorization));
  check('champs vidés après succès', p.$('pwdf-current').value === '' && p.$('pwdf-next').value === '' && p.$('pwdf-confirm').value === '');
  p = loadApp({ password: { status: 400, body: { success: false, error: 'Mot de passe actuel incorrect' } } }); await flush(60); p.fill('mauvais', NEWPWD, NEWPWD); await p.submit();
  check('refus du serveur : son message est affiché, l\'écran reste, rien n\'est chargé', p.shown() && p.msg() === 'Mot de passe actuel incorrect' && !p.appShown() && p.win.sessionStorage.getItem('ndsgpay_jwt') === 'tok-temp');
  check('après un refus, le bouton redevient utilisable et on peut recommencer', p.$('pwdf-submit').disabled === false && norm(p.$('pwdf-submit').textContent) === 'Enregistrer et continuer');
  p.state.password = { status: 200, body: { success: true, token: 'tok-libre' } }; p.fill(TEMP, NEWPWD, NEWPWD); await p.submit();
  check('nouvel essai réussi après un refus', !p.shown() && p.appShown() && p.msg() === '');
  p = loadApp({ password: 'network' }); await flush(60); p.fill(TEMP, NEWPWD, NEWPWD); await p.submit();
  check('panne réseau : « Erreur réseau. Réessayez. », écran conservé, bouton libre', p.shown() && p.msg() === 'Erreur réseau. Réessayez.' && p.$('pwdf-submit').disabled === false);
  p = loadApp({ password: { status: 429, body: { success: false, error: 'rate' } } }); await flush(60); p.fill(TEMP, NEWPWD, NEWPWD); await p.submit();
  check('429 : message « Trop de tentatives »', /Trop de tentatives/.test(p.msg()), p.msg());
  p = loadApp({ password: { status: 500, body: null } }); await flush(60); p.fill(TEMP, NEWPWD, NEWPWD); await p.submit();
  check('500 sans message : texte générique, pas de plantage', /n'a pas pu être enregistré/.test(p.msg()) && p.shown(), p.msg());
  p = loadApp({ password: { status: 200, body: { success: true } } }); await flush(60); p.fill(TEMP, NEWPWD, NEWPWD); await p.submit();
  check('succès sans nouveau jeton : on ne laisse pas passer, message, écran conservé', p.shown() && /n'a pas confirmé/.test(p.msg()) && p.win.sessionStorage.getItem('ndsgpay_jwt') === 'tok-temp', p.msg());
  let release; const gate = new Promise((r) => { release = r; });
  p = loadApp({ password: async () => { await gate; return { status: 200, body: { success: true, token: 'tok-libre' } }; } }); await flush(60); p.fill(TEMP, NEWPWD, NEWPWD);
  p.$('pwdf-form').dispatchEvent(new p.win.Event('submit', { cancelable: true, bubbles: true })); await flush(10);
  check('pendant l\'envoi : bouton grisé « Enregistrement… »', p.$('pwdf-submit').disabled === true && /Enregistrement/.test(p.$('pwdf-submit').textContent));
  p.$('pwdf-form').dispatchEvent(new p.win.Event('submit', { cancelable: true, bubbles: true })); p.$('pwdf-form').dispatchEvent(new p.win.Event('submit', { cancelable: true, bubbles: true })); await flush(10);
  release(); await flush(80);
  check('double validation : une seule requête PATCH', p.count(PW, 'PATCH') === 1, p.count(PW, 'PATCH'));
  p = loadApp(); await flush(60); const sub = new p.win.Event('submit', { cancelable: true, bubbles: true }); p.$('pwdf-form').dispatchEvent(sub);
  check('la validation du formulaire ne recharge jamais la page (preventDefault)', sub.defaultPrevented === true);

  // ── D ──────────────────────────────────────────────────────────────
  group('D. Reprise, déconnexion, langue');
  p = loadApp({ flagged: false, stats: (c, all) => (/\/stats$/.test(c.url) && p && p.state.block ? { status: 403, body: { success: false, code: 'PASSWORD_CHANGE_REQUIRED', error: 'x' } } : { status: 200, body: { success: true } }) }); await flush(60);
  check('départ normal : pas d\'écran', !p.shown() && p.appShown());
  p.state.block = true; let threw = null; try { await p.win.eval(`apiFetch('${API}/stats', { headers: {} })`); } catch (e) { threw = e; }
  check('une action refusée 403 PASSWORD_CHANGE_REQUIRED fait apparaître l\'écran', p.shown() && !!threw && /à changer/.test(threw.message));
  p = loadApp({ flagged: false, stats: { status: 403, body: { success: false, error: 'Réservé aux administrateurs' } } }); await flush(60); threw = null;
  try { const r = await p.win.eval(`apiFetch('${API}/team', { headers: {} })`); threw = r.status; } catch (e) { threw = 'err'; }
  check('un autre 403 (droits) ne montre PAS l\'écran et reste lisible par l\'appelant', !p.shown() && threw === 403, threw);
  p = loadApp({ flagged: true, me: 'network' }); await flush(60);
  check('panne réseau au démarrage avec un navigateur qui sait « mot de passe temporaire » : écran, pas l\'application', p.shown() && !p.appShown());
  p = loadApp({ flagged: false, cachedFlag: false, me: 'network' }); await flush(60);
  check('panne réseau au démarrage, mot de passe ordinaire : comportement d\'avant (application depuis le cache)', !p.shown() && p.appShown());
  p = loadApp(); await flush(60); p.$('pwdf-logout').click(); await flush(30);
  check('« Se déconnecter » : navigateur vidé, retour à la page de connexion', p.win.sessionStorage.length === 0 && p.nav.includes('/'), p.nav);
  p = loadApp({ lang: 'en' }); await flush(60);
  check('langue anglaise : titre, explication, champs et bouton en anglais', /Choose a new password/.test(p.text()) && /was reset by NDSG/.test(p.text()) && norm(p.$('pwdf-submit').textContent) === 'Save and continue' && /Temporary password/.test(p.text()) && norm(p.$('pwdf-logout').textContent) === 'Log out');
  p.fill(TEMP, 'x', 'x'); await p.submit(); check('erreur en anglais', /at least 8 characters/.test(p.msg()), p.msg());
  p = loadApp(); await flush(60); p.fill(TEMP, 'x', 'x'); await p.submit(); p.win.dashApplyLang('en'); await flush(10);
  check('changement de langue en direct : tout retraduit, message d\'erreur gardé et retraduit', /Choose a new password/.test(p.text()) && /at least 8 characters/.test(p.msg()) && norm(p.$('pwdf-submit').textContent) === 'Save and continue', p.msg());
  p.win.dashApplyLang('fr'); await flush(10); check('retour en français', /Choisissez un nouveau mot de passe/.test(p.text()));
  p.fill(TEMP, NEWPWD, NEWPWD);
  check('le changement de langue ne vide pas les champs', p.$('pwdf-next').value === NEWPWD);

  // ── E : fiche marchand (admin) ────────────────────────────────────
  group('E. Fiche marchand (admin) : réinitialiser un mot de passe');
  const merchant = () => ({ id: 'm1', name: 'Client SARL', users: [
    { id: 'u-own', email: 'owner@client.test', name: 'Awa Owner', role: 'MERCHANT_OWNER', mustChangePassword: false },
    { id: 'u-adm', email: 'adm@client.test', name: 'Bob Admin', role: 'MERCHANT_ADMIN', mustChangePassword: false },
    { id: 'u-view', email: 'view@client.test', name: 'Lea Viewer', role: 'MERCHANT_VIEWER', mustChangePassword: true },
    { id: 'u-old', email: 'old@client.test', name: '', role: 'MERCHANT', mustChangePassword: false }] });
  function loadReset({ confirmAnswer = true, server, clipboard = true } = {}) {
    const calls = []; const confirms = []; const writes = []; const dom = new JSDOM('<!doctype html><div id="user-resets"></div>', { url: 'https://ndsgpay.ndsgservices.com/admin.html', runScripts: 'outside-only', pretendToBeVisual: true });
    const win = dom.window; win.eval(RESET);
    if (clipboard) Object.defineProperty(win.navigator, 'clipboard', { value: { writeText: async (t) => { writes.push(t); } }, configurable: true });
    const state = { server: server || ((c) => ({ status: 200, body: { success: true, user: { id: c.id }, temporaryPassword: TEMP } })) };
    win.fetch = async (url, opts = {}) => { const id = decodeURIComponent(/users\/([^/]+)\/reset-password/.exec(url)[1]); const c = { url: String(url), method: opts.method, headers: opts.headers || {}, id }; calls.push(c); let r = typeof state.server === 'function' ? state.server(c) : state.server; r = await r; if (r === 'network') throw new TypeError('Failed to fetch'); return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => { if (r.body === undefined) throw new Error('pas du JSON'); return r.body; } }; };
    const m = merchant(); const host = win.document.getElementById('user-resets');
    const ctx = { api: API, getAdminKey: () => 'cle-admin-secrete', confirm: (msg) => { confirms.push(msg); return confirmAnswer; } };
    win.NDSGAdminReset.render(host, m, ctx);
    const rows = () => [...host.querySelectorAll('.reset-user')];
    return { win, doc: win.document, host, m, ctx, calls, confirms, writes, state, rows, row: (i) => rows()[i], btn: (i) => rows()[i].querySelector('.reset-btn'),
      click: async (i) => { rows()[i].querySelector('.reset-btn').click(); await flush(30); }, text: () => norm(host.textContent), res: (i) => rows()[i].querySelector('.reset-result'), pw: (i) => rows()[i].querySelector('.reset-password') };
  }
  let a = loadReset();
  check('un bloc par utilisateur, avec nom, e-mail et rôle en français', a.rows().length === 4 && /Awa Owner/.test(a.row(0).textContent) && /owner@client\.test/.test(a.row(0).textContent) && /Propriétaire/.test(a.row(0).textContent) && /Administrateur/.test(a.row(1).textContent) && /Lecteur/.test(a.row(2).textContent) && /Propriétaire/.test(a.row(3).textContent));
  check('nom absent : l\'e-mail sert de nom', /old@client\.test/.test(a.row(3).textContent));
  check('indication « mot de passe temporaire en attente » seulement pour qui est déjà réinitialisé', a.rows().map((r) => r.querySelector('.reset-pending').style.display !== 'none').join() === 'false,false,true,false');
  check('titre « Accès au dashboard », aucun mot de passe affiché au départ', /Accès au dashboard/.test(a.text()) && !a.doc.querySelector('.reset-password'));
  a = loadReset({ confirmAnswer: false }); await a.click(1);
  check('confirmation refusée → aucun appel, rien d\'affiché', a.calls.length === 0 && !a.pw(1) && a.confirms.length === 1);
  check('la confirmation nomme l\'utilisateur et prévient que l\'ancien mot de passe ne marchera plus', /adm@client\.test/.test(a.confirms[0]) && /ne fonctionnera plus/.test(a.confirms[0]));
  a = loadReset(); await a.click(1);
  check('POST /admin/users/<id>/reset-password avec la clé admin', a.calls.length === 1 && a.calls[0].method === 'POST' && a.calls[0].url === API + '/admin/users/u-adm/reset-password' && a.calls[0].headers['x-admin-key'] === 'cle-admin-secrete', a.calls[0]);
  check('le mot de passe temporaire est affiché à l\'admin', !!a.pw(1) && a.pw(1).textContent === TEMP && a.res(1).style.display === 'block');
  check('explication : affiché une seule fois, à transmettre, à changer à la première connexion', /une seule fois/.test(a.res(1).textContent) && /changer à sa première connexion/.test(a.res(1).textContent) && /adm@client\.test/.test(a.res(1).textContent));
  check('l\'utilisateur passe « en attente » (drapeau local et indication)', a.m.users[1].mustChangePassword === true && a.row(1).querySelector('.reset-pending').style.display !== 'none');
  check('les AUTRES utilisateurs ne montrent aucun mot de passe', !a.pw(0) && !a.pw(2) && !a.pw(3));
  check('le bouton est redevenu utilisable, avec son libellé', a.btn(1).disabled === false && norm(a.btn(1).textContent) === 'Réinitialiser le mot de passe');
  await a.click(1); check('on peut réinitialiser une deuxième fois (nouvelle confirmation, nouvel appel)', a.calls.length === 2 && a.confirms.length === 2);
  a.row(1).querySelector('.reset-copy').click(); await flush(20);
  check('« Copier » : le presse-papiers reçoit exactement le mot de passe, libellé « Copié ✓ »', a.writes.length === 1 && a.writes[0] === TEMP && /Copié/.test(a.row(1).querySelector('.reset-copy').textContent), a.writes);
  a.row(1).querySelector('.reset-hide').click();
  check('« Masquer » : le mot de passe disparaît entièrement de la page', !a.pw(1) && !a.doc.body.textContent.includes(TEMP) && a.res(1).style.display === 'none');
  a = loadReset({ clipboard: false }); await a.click(0); a.row(0).querySelector('.reset-copy').click(); await flush(20);
  check('sans presse-papiers : le mot de passe est sélectionné et on le dit', /Sélectionné/.test(a.row(0).querySelector('.reset-copy').textContent));
  a = loadReset(); await a.click(2); a.win.NDSGAdminReset.render(a.host, a.m, a.ctx);
  check('fermer puis rouvrir la fiche (nouveau rendu) : le mot de passe n\'est plus nulle part', !a.doc.body.textContent.includes(TEMP) && !a.doc.querySelector('.reset-password'));
  for (const [label, resp, re] of [['utilisateur introuvable (404)', { status: 404, body: { success: false, error: 'Utilisateur introuvable' } }, /Utilisateur introuvable/], ['compte ADMIN refusé (403)', { status: 403, body: { success: false, error: 'Ce compte ne peut pas être réinitialisé ici' } }, /ne peut pas être réinitialisé/], ['clé admin refusée (401)', { status: 401, body: { success: false, error: 'Accès admin requis' } }, /Accès admin requis/], ['500 sans JSON', { status: 500 }, /a échoué/], ['succès sans mot de passe', { status: 200, body: { success: true } }, /a échoué/]]) {
    a = loadReset({ server: resp }); await a.click(0);
    check(`${label} : message d'erreur, aucun mot de passe, drapeau inchangé`, re.test(a.row(0).querySelector('.reset-msg').textContent) && a.row(0).querySelector('.reset-msg').style.display === 'block' && !a.pw(0) && a.m.users[0].mustChangePassword === false && a.btn(0).disabled === false, a.row(0).querySelector('.reset-msg').textContent);
  }
  a = loadReset({ server: 'network' }); await a.click(0);
  check('panne réseau : « rien n\'a été changé », bouton libre', /rien n'a été changé/.test(a.row(0).querySelector('.reset-msg').textContent) && !a.pw(0) && a.btn(0).disabled === false);
  let rel; const gate2 = new Promise((r) => { rel = r; }); a = loadReset({ server: async (c) => { await gate2; return { status: 200, body: { success: true, temporaryPassword: TEMP } }; } });
  a.btn(0).click(); await flush(10); const wasDisabled = a.btn(0).disabled; a.btn(0).click(); a.btn(0).click(); await flush(10); rel(); await flush(40);
  check('double clic pendant l\'appel : une seule requête, bouton grisé pendant', wasDisabled === true && a.calls.length === 1 && a.confirms.length === 1, a.calls.length);
  a = loadReset({ server: { status: 200, body: { success: true, temporaryPassword: TEMP } } }); await a.click(0); a.state.server = { status: 403, body: { success: false, error: 'Accès admin requis' } }; await a.click(0);
  check('une erreur après un succès efface l\'ancien mot de passe affiché (jamais un résultat périmé)', !a.pw(0) && /Accès admin requis/.test(a.row(0).querySelector('.reset-msg').textContent));
  const emptyA = loadReset(); emptyA.win.NDSGAdminReset.render(emptyA.host, { id: 'm2', users: [] }, emptyA.ctx); check('marchand sans utilisateur : « Aucun utilisateur. »', /Aucun utilisateur/.test(emptyA.text()) && emptyA.rows().length === 0);
  const noUsers = loadReset(); noUsers.win.NDSGAdminReset.render(noUsers.host, { id: 'm3' }, noUsers.ctx); check('marchand sans liste d\'utilisateurs (ancien serveur) : pas de plantage', /Aucun utilisateur/.test(noUsers.text()));
  check('câblage admin.html : module chargé, point de montage dans la fiche, appel au rendu avec la clé admin et la confirmation du navigateur', /<script src="admin-reset\.js"><\/script>/.test(ADMIN_HTML) && /id="user-resets"/.test(ADMIN_HTML) && /NDSGAdminReset\.render\(document\.getElementById\('user-resets'\), m, \{ api: API, getAdminKey: \(\) => adminKey, confirm: \(msg\) => confirm\(msg\) \}\)/.test(ADMIN_HTML));
  check('fermer la fiche vide la zone des mots de passe', /function closeModal\(\) \{[\s\S]{0,260}getElementById\('user-resets'\)[\s\S]{0,120}textContent = ''/.test(ADMIN_HTML));
  check('le point de montage est placé avant le bloc des frais dans la fiche', ADMIN_HTML.indexOf('id="user-resets"') > 0 && ADMIN_HTML.indexOf('id="user-resets"') < ADMIN_HTML.indexOf('Taux de frais personnalisés'));

  // ── F ──────────────────────────────────────────────────────────────
  group('F. Sécurité');
  const EVIL = '<img src=x onerror="window.__pwn=1">';
  p = loadApp({ password: { status: 400, body: { success: false, error: EVIL } } }); await flush(60); p.fill(TEMP, NEWPWD, NEWPWD); await p.submit();
  check('message du serveur hostile : affiché comme texte, aucun élément créé, aucun script exécuté', p.msg() === EVIL && !p.$('pwdf-msg').querySelector('img') && !p.win.__pwn);
  a = loadReset(); a.m.users[0].name = EVIL; a.m.users[0].email = '"><b id="x">e@x.test'; a.win.NDSGAdminReset.render(a.host, a.m, a.ctx);
  check('nom / e-mail hostiles de la fiche admin : texte seulement', !a.host.querySelector('img') && !a.host.querySelector('#x') && a.row(0).textContent.includes(EVIL) && !a.win.__pwn);
  p = loadApp(); await flush(60); p.fill(TEMP, NEWPWD, NEWPWD); await p.submit();
  const dumpStore = (w) => JSON.stringify([...Array(w.sessionStorage.length).keys()].map((i) => [w.sessionStorage.key(i), w.sessionStorage.getItem(w.sessionStorage.key(i))])) + JSON.stringify([...Array(w.localStorage.length).keys()].map((i) => [w.localStorage.key(i), w.localStorage.getItem(w.localStorage.key(i))]));
  check('aucun mot de passe (temporaire ni nouveau) gardé dans le navigateur', !dumpStore(p.win).includes(TEMP) && !dumpStore(p.win).includes(NEWPWD));
  check('aucun mot de passe écrit dans le HTML de la page', !p.doc.documentElement.outerHTML.includes(NEWPWD));
  a = loadReset(); await a.click(0);
  check('admin : le mot de passe temporaire n\'est dans aucun stockage du navigateur', !dumpStore(a.win).includes(TEMP));
  check('admin : la clé admin n\'est jamais affichée', !a.doc.body.textContent.includes('cle-admin-secrete'));
  for (const [name, src] of [['password-change.js', PWD], ['admin-reset.js', RESET]]) {
    check(`${name} : aucun innerHTML / insertAdjacentHTML / document.write / eval`, !/innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
    check(`${name} : ni localStorage ni sessionStorage`, !/localStorage|sessionStorage/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
  }
  check('password-change.js (vu par les marchands) : aucune mention du prestataire de paiement', !/pawa/i.test(PWD));
  check('les textes français et anglais ont les mêmes clés', Object.keys(require(path.join(ROOT, 'password-change.js')).texts.fr).sort().join() === Object.keys(require(path.join(ROOT, 'password-change.js')).texts.en).sort().join());

  const bad = groups.filter((g) => g.fails.length);
  groups.forEach((g) => log((g.fails.length ? '✗ ' : '✓ ') + g.n + `  (${g.pass}/${g.pass + g.fails.length})`));
  bad.forEach((g) => g.fails.forEach((f) => log('   ✗ ' + g.n.split('.')[0] + ' · ' + f)));
  log(`\n${ok} / ${total} vérifications réussies`); process.exit(ok === total ? 0 : 1);
})().catch((e) => { log('ERREUR', e.stack); process.exit(2); });
