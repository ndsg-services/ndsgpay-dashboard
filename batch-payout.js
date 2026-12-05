/* batch-payout.js — page « Paiement groupé » / "Bulk payout" du dashboard marchand (français et anglais).
 *
 * Fichier CSV (mêmes 6 colonnes que l'export bancaire habituel) : Country, Telco, Currency, MSISDN, Amount, Description.
 *   1. choisir le fichier (lu dans le navigateur, rien ne part) ;
 *   2. « Contrôler » : le serveur répond ligne par ligne PRÊTE ou EN ÉCHEC, et dit si le solde (frais compris) couvre le lot ;
 *   3. « Envoyer » seulement si tout est prêt ; un identifiant de lot unique évite tout double paiement si on recommence.
 *
 * Aucune donnée dans ce fichier : le contexte (adresse du serveur, jeton, droits, langue) est fourni par la page.
 * Tout texte venant du fichier ou du serveur est écrit comme du texte (textContent), jamais comme du HTML.
 * Les messages du serveur (erreurs de ligne, refus) restent dans la langue du serveur ; tout le reste suit la langue de la page.
 */
(function (root) {
  'use strict';

  var COLUMNS = ['country', 'telco', 'currency', 'msisdn', 'amount', 'description'];
  var HEADER_LABELS = ['Country', 'Telco', 'Currency', 'MSISDN', 'Amount', 'Description'];
  var MAX_LINES = 100;
  var MAX_FILE_BYTES = 256 * 1024;

  // ── Textes ────────────────────────────────────────────────────────────────────────────────────────────────
  var S = {
    fr: {
      title: 'Paiement groupé',
      intro1: 'Payez jusqu\'à {max} bénéficiaires en une fois, depuis un fichier CSV.',
      intro2: 'Colonnes : {cols}. Telco = code de l\'opérateur (ex. AIRTEL_GAB). MSISDN = numéro avec l\'indicatif pays, sans « + » (ex. 24174709401).',
      intro3: 'Le lot est envoyé en entier ou pas du tout : il doit tenir dans votre solde, frais compris.',
      template: '⬇ Modèle CSV',
      denied: 'Votre rôle permet de consulter cette page, mais pas d\'envoyer un paiement groupé.',
      check: 'Contrôler', checking: 'Contrôle…',
      send: 'Envoyer les {n} paiements', resume: 'Reprendre l\'envoi ({n} restante(s))', sending: 'Envoi en cours… ne fermez pas la page',
      newFile: 'Nouveau fichier',
      fileInfo: '{name} : {n} ligne(s). Cliquez sur « Contrôler ».',
      tooBig: 'Fichier trop volumineux.', unreadable: 'Impossible de lire le fichier.',
      valTitle: 'Contrôle du fichier',
      valSummary: '{total} ligne(s) : {ok} prête(s), {failed} en échec.',
      balance: 'Solde {cur} : disponible {avail} ; ce lot demande {needed} ({amount} + frais {fees})',
      balanceOk: ' — suffisant.', balanceKo: ' — il manque {missing}.',
      colsVal: ['#', 'Opérateur', 'Numéro', 'Montant', 'Frais', 'État'],
      colsRes: ['#', 'Opérateur', 'Numéro', 'Montant', 'État'],
      READY: 'Prête', FAILED: 'Échec', SENT: 'Envoyée', COMPLETED: 'Payée', NOT_SENT: 'Pas encore envoyée', DUPLICATE_IGNORED: 'Déjà reçue',
      allReady: 'Tout est prêt. Rien n\'a encore été envoyé.',
      fixLines: 'Corrigez les lignes en échec dans votre fichier, puis choisissez-le de nouveau. Un lot s\'envoie en entier ou pas du tout.',
      noBalance: 'Le solde ne couvre pas tout le lot. Rien ne sera envoyé.',
      resTitle: 'Résultat du lot',
      recorded: 'Lot enregistré.', already: 'Ce lot avait déjà été enregistré : aucun paiement n\'a été doublé.',
      resSummary: '{sent} envoyé(s), {failed} en échec{notSent} sur {total}.', resNotSent: ', {n} pas encore envoyé(s)',
      doneOk: 'Lot envoyé. Suivez les paiements dans « Transactions ».',
      doneFail: 'Lot traité : {n} ligne(s) refusée(s), leur montant est libéré. Suivez les paiements dans « Transactions ».',
      partial: 'Certaines lignes ne sont pas encore envoyées : reprenez l\'envoi, aucun paiement ne sera doublé.',
      e403: 'Vous n\'avez pas le droit d\'envoyer un paiement groupé.', e429: 'Trop de demandes. Patientez une minute puis recommencez.',
      checkFail: 'Contrôle impossible pour le moment.', checkNet: 'Erreur réseau : rien n\'a été envoyé.',
      sendFail: 'Envoi impossible pour le moment. Vous pouvez recommencer : aucun paiement ne sera doublé.',
      sendNet: 'Connexion interrompue : le lot a peut-être été enregistré. Cliquez de nouveau sur le bouton : aucun paiement ne sera doublé.',
      pEmpty: 'Le fichier est vide.', pQuote: 'Fichier illisible : un guillemet n\'est pas refermé.',
      pCols: 'Colonnes attendues : {cols}.', pMissing: ' Manquantes : {x}.', pUnknown: ' Inconnues : {x}.',
      pHeaderOnly: 'Le fichier ne contient que l\'en-tête : ajoutez au moins une ligne.',
      pTooMany: 'Le fichier contient {n} lignes ; maximum {max} par lot. Découpez-le en plusieurs fichiers.',
      pWide: 'Ligne {n} : trop de colonnes ({got} au lieu de {exp}). Mettez la description entre guillemets si elle contient une virgule.',
      locale: 'fr-FR'
    },
    en: {
      title: 'Bulk payout',
      intro1: 'Pay up to {max} recipients at once from a CSV file.',
      intro2: 'Columns: {cols}. Telco = operator code (e.g. AIRTEL_GAB). MSISDN = number with country code, no "+" (e.g. 24174709401).',
      intro3: 'The batch is sent in full or not at all: it must fit within your balance, fees included.',
      template: '⬇ CSV template',
      denied: 'Your role lets you view this page, but not send a bulk payout.',
      check: 'Check', checking: 'Checking…',
      send: 'Send the {n} payments', resume: 'Resume sending ({n} remaining)', sending: 'Sending… do not close the page',
      newFile: 'New file',
      fileInfo: '{name}: {n} line(s). Click "Check".',
      tooBig: 'File too large.', unreadable: 'Could not read the file.',
      valTitle: 'File check',
      valSummary: '{total} line(s): {ok} ready, {failed} failed.',
      balance: 'Balance {cur}: available {avail}; this batch needs {needed} ({amount} + fees {fees})',
      balanceOk: ' — sufficient.', balanceKo: ' — {missing} short.',
      colsVal: ['#', 'Operator', 'Number', 'Amount', 'Fee', 'Status'],
      colsRes: ['#', 'Operator', 'Number', 'Amount', 'Status'],
      READY: 'Ready', FAILED: 'Failed', SENT: 'Sent', COMPLETED: 'Paid', NOT_SENT: 'Not sent yet', DUPLICATE_IGNORED: 'Already received',
      allReady: 'All set. Nothing has been sent yet.',
      fixLines: 'Fix the failed lines in your file, then select it again. A batch is sent in full or not at all.',
      noBalance: 'Your balance does not cover the whole batch. Nothing will be sent.',
      resTitle: 'Batch result',
      recorded: 'Batch recorded.', already: 'This batch was already recorded: no payment was duplicated.',
      resSummary: '{sent} sent, {failed} failed{notSent} out of {total}.', resNotSent: ', {n} not sent yet',
      doneOk: 'Batch sent. Follow the payments in "Transactions".',
      doneFail: 'Batch processed: {n} line(s) refused, their amount is released. Follow the payments in "Transactions".',
      partial: 'Some lines have not been sent yet: resume sending, no payment will be duplicated.',
      e403: 'You are not allowed to send a bulk payout.', e429: 'Too many requests. Wait a minute and try again.',
      checkFail: 'Check unavailable right now.', checkNet: 'Network error: nothing was sent.',
      sendFail: 'Sending unavailable right now. You can try again: no payment will be duplicated.',
      sendNet: 'Connection lost: the batch may have been recorded. Click the button again: no payment will be duplicated.',
      pEmpty: 'The file is empty.', pQuote: 'Unreadable file: a quote is not closed.',
      pCols: 'Expected columns: {cols}.', pMissing: ' Missing: {x}.', pUnknown: ' Unknown: {x}.',
      pHeaderOnly: 'The file only contains the header: add at least one line.',
      pTooMany: 'The file contains {n} lines; maximum {max} per batch. Split it into several files.',
      pWide: 'Line {n}: too many columns ({got} instead of {exp}). Put the description in quotes if it contains a comma.',
      locale: 'en-US'
    }
  };
  function T(lang, key, vars) {
    var s = (S[lang] || S.fr)[key];
    if (s === undefined) s = S.fr[key];
    if (typeof s !== 'string') return s;
    return s.replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; });
  }

  // ── Lecture du CSV : virgule ou point-virgule, guillemets, BOM, fins de ligne Windows/Mac/Unix ──────────────
  function parseCsv(text, lang) {
    var s = String(text == null ? '' : text);
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    var firstLine = s.split(/\r\n|\r|\n/, 1)[0] || '';
    var delim = (firstLine.split(';').length > firstLine.split(',').length) ? ';' : ',';
    var rows = []; var row = []; var cell = ''; var inQ = false; var i = 0; var n = s.length;
    var pushCell = function () { row.push(cell); cell = ''; };
    var pushRow = function () { pushCell(); rows.push(row); row = []; };
    while (i < n) {
      var c = s[i];
      if (inQ) {
        if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i += 2; continue; } inQ = false; i++; continue; }
        cell += c; i++; continue;
      }
      if (c === '"' && cell === '') { inQ = true; i++; continue; }
      if (c === delim) { pushCell(); i++; continue; }
      if (c === '\r') { pushRow(); i += s[i + 1] === '\n' ? 2 : 1; continue; }
      if (c === '\n') { pushRow(); i++; continue; }
      cell += c; i++;
    }
    if (inQ) return { error: T(lang, 'pQuote') };
    if (cell !== '' || row.length) pushRow();
    rows = rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
    return { rows: rows };
  }

  // Colonnes attendues, dans n'importe quel ordre ; renvoie { lines } ou { error }
  function buildLines(text, lang) {
    var p = parseCsv(text, lang);
    if (p.error) return p;
    if (!p.rows.length) return { error: T(lang, 'pEmpty') };
    var header = p.rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var missing = COLUMNS.filter(function (c) { return header.indexOf(c) < 0; });
    var unknown = header.filter(function (h) { return COLUMNS.indexOf(h) < 0; });
    if (missing.length || unknown.length || header.length !== COLUMNS.length) {
      return { error: T(lang, 'pCols', { cols: HEADER_LABELS.join(', ') }) +
        (missing.length ? T(lang, 'pMissing', { x: missing.join(', ') }) : '') +
        (unknown.length ? T(lang, 'pUnknown', { x: unknown.join(', ') }) : '') };
    }
    var body = p.rows.slice(1);
    if (!body.length) return { error: T(lang, 'pHeaderOnly') };
    if (body.length > MAX_LINES) return { error: T(lang, 'pTooMany', { n: body.length, max: MAX_LINES }) };
    var idx = {}; COLUMNS.forEach(function (c) { idx[c] = header.indexOf(c); });
    var lines = [];
    for (var k = 0; k < body.length; k++) {
      var r = body[k];
      if (r.length > header.length && r.slice(header.length).some(function (x) { return String(x).trim() !== ''; })) {
        return { error: T(lang, 'pWide', { n: k + 2, got: r.length, exp: header.length }) };
      }
      var get = function (c) { return String(r[idx[c]] == null ? '' : r[idx[c]]).trim(); };
      var desc = get('description');
      lines.push({ country: get('country'), correspondent: get('telco'), currency: get('currency'), msisdn: get('msisdn'), amount: get('amount'), description: desc === '' ? undefined : desc });
    }
    return { lines: lines };
  }

  // Un identifiant par lot ; le même tant qu'on rejoue le même lot
  function newBatchId() {
    var c = root.crypto;
    if (c && typeof c.randomUUID === 'function') return 'dash-' + c.randomUUID();
    var hex = '';
    if (c && typeof c.getRandomValues === 'function') { var a = new Uint8Array(16); c.getRandomValues(a); a.forEach(function (b) { hex += ('0' + b.toString(16)).slice(-2); }); }
    else { for (var i = 0; i < 32; i++) hex += Math.floor(Math.random() * 16).toString(16); }
    return 'dash-' + hex;
  }

  // Cellule de CSV : neutralise les formules d'un tableur (=, +, -, @) et protège virgules, guillemets, retours à la ligne
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",;\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  var STATUS_KEY = { READY: 'READY', FAILED: 'FAILED', INITIATED: 'SENT', SUBMITTED: 'SENT', ACCEPTED: 'SENT', ENQUEUED: 'SENT', COMPLETED: 'COMPLETED', NOT_SENT: 'NOT_SENT', DUPLICATE_IGNORED: 'DUPLICATE_IGNORED' };

  function money(n, cur, lang) {
    var x = Number(n); if (!isFinite(x)) return String(n);
    var dec = (cur === 'USD' || cur === 'EUR') ? 2 : 0;
    return x.toLocaleString(T(lang, 'locale'), { minimumFractionDigits: dec, maximumFractionDigits: dec }).replace(/[  ]/g, ' ') + ' ' + cur;
  }

  function el(doc, tag, props, children) {
    var e = doc.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'text') e.textContent = props[k];
      else if (k === 'style') e.setAttribute('style', props[k]);
      else if (k === 'class') e.className = props[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), props[k]);
      else e.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c); });
    return e;
  }

  // ── Page ──────────────────────────────────────────────────────────────────────────────────────────────────
  // ctx : { api, getToken(), apiFetch(url, opts), canSend(), lang() }  — lang() rend 'fr' ou 'en' (français par défaut)
  function mount(host, ctx) {
    var doc = host.ownerDocument;
    var st = { lines: null, fileName: '', batchId: null, validation: null, busy: false, result: null, info: null, msg: null, sendLabel: null, checkBusy: false };
    var ui = {}; var labels = [];
    var lang = function () { return ctx.lang && ctx.lang() === 'en' ? 'en' : 'fr'; };
    var t = function (key, vars) { return T(lang(), key, vars); };

    function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
    // Libellé fixe : retraduit à chaque changement de langue
    function lab(node, key, vars) { labels.push({ node: node, key: key, vars: vars }); node.textContent = t(key, vars); return node; }

    // Message sous les boutons : { kind, key, vars } (texte de la page) ou { kind, raw } (texte du serveur)
    function say(kind, key, vars, raw, frRaw) { st.msg = (key || raw) ? { kind: kind, key: key, vars: vars, raw: raw, frRaw: frRaw } : null; paintMsg(); }
    function paintMsg() {
      var m = st.msg; var text = m ? (m.raw !== undefined ? m.raw : (m.frRaw && lang() === 'fr' ? m.frRaw : t(m.key, m.vars))) : '';
      ui.msg.textContent = text; ui.msg.style.display = text ? 'block' : 'none';
      ui.msg.style.color = !m ? '' : m.kind === 'ok' ? 'var(--success, #15803d)' : m.kind === 'warn' ? 'var(--warning, #b45309)' : 'var(--danger, #b91c1c)';
    }
    function paintInfo() { ui.fileInfo.textContent = st.info ? t('fileInfo', st.info) : ''; }
    function setSend(key, vars) { st.sendLabel = key ? { key: key, vars: vars } : null; paintSend(); }
    function paintSend() { if (st.sendLabel) ui.btnSend.textContent = t(st.sendLabel.key, st.sendLabel.vars); }
    function showSend(on) { ui.btnSend.style.display = on ? '' : 'none'; }

    function reset() {
      st.lines = null; st.fileName = ''; st.batchId = null; st.validation = null; st.result = null; st.busy = false; st.info = null; st.msg = null;
      ui.file.value = '';
      clear(ui.out); ui.btnCheck.disabled = true; showSend(false); ui.btnNew.style.display = 'none';
      paintMsg(); paintInfo();
    }

    function headers() { return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ctx.getToken() }; }
    async function post(path, body) {
      var r = await ctx.apiFetch(ctx.api + path, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
      var d = null; try { d = await r.json(); } catch (_) { d = null; }
      return { status: r.status, body: d || {} };
    }
    // Erreur à afficher : texte de la page pour les cas connus, sinon texte du serveur, sinon texte de repli
    function failMsg(r, fallbackKey) {
      if (r.status === 403) return { key: 'e403' };
      if (r.status === 429) return { key: 'e429' };
      if (r.body && r.body.error) return { raw: r.body.error };
      return { key: fallbackKey };
    }
    function sayFail(r, fallbackKey) { var f = failMsg(r, fallbackKey); say('err', f.key, undefined, f.raw); }

    // ─ Rendu : tableau des lignes ─
    function table(cols, rows) {
      var tb = el(doc, 'table', { style: 'width:100%;border-collapse:collapse;font-size:12px' });
      var thead = el(doc, 'thead'); var hr = el(doc, 'tr');
      cols.forEach(function (c) { hr.appendChild(el(doc, 'th', { text: c, style: 'text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);color:var(--text-muted);font-weight:500;white-space:nowrap' })); });
      thead.appendChild(hr); tb.appendChild(thead);
      var body = el(doc, 'tbody');
      rows.forEach(function (cells) {
        var tr = el(doc, 'tr');
        cells.forEach(function (c) {
          var td = el(doc, 'td', { style: 'padding:6px 8px;border-bottom:1px solid var(--border);vertical-align:top' });
          if (c && typeof c === 'object' && c.node) td.appendChild(c.node); else td.textContent = c == null ? '' : String(c);
          tr.appendChild(td);
        });
        body.appendChild(tr);
      });
      tb.appendChild(body);
      return el(doc, 'div', { style: 'overflow-x:auto;padding:0 12px 12px' }, [tb]);
    }
    function pill(text, color) { return el(doc, 'span', { text: text, style: 'font-weight:600;color:' + color }); }
    var statusText = function (s) { return STATUS_KEY[s] ? t(STATUS_KEY[s]) : String(s); };

    // Carte « contrôle du fichier » (sans toucher aux boutons ni au message)
    function paintValidation(v) {
      clear(ui.out);
      var failed = v.failedLines || 0; var l = lang();
      var summary = el(doc, 'div', { style: 'padding:14px 20px;font-size:13px' });
      summary.appendChild(el(doc, 'div', { text: t('valSummary', { total: v.total, ok: v.validLines, failed: failed }), style: 'font-weight:600;margin-bottom:6px' }));
      (v.balance || []).forEach(function (b) {
        summary.appendChild(el(doc, 'div', {
          text: t('balance', { cur: b.currency, avail: money(b.available, b.currency, l), needed: money(b.needed, b.currency, l), amount: money(b.amount, b.currency, l), fees: money(b.fees, b.currency, l) }) +
            (b.ok ? t('balanceOk') : t('balanceKo', { missing: money(b.missing, b.currency, l) })),
          style: 'color:' + (b.ok ? 'var(--text)' : 'var(--danger, #b91c1c)')
        }));
      });
      ui.out.appendChild(el(doc, 'div', { class: 'table-card', style: 'margin-top:16px' }, [
        el(doc, 'div', { class: 'table-header' }, [el(doc, 'div', { class: 'table-title', text: t('valTitle') })]),
        summary,
        table(t('colsVal'), (v.lines || []).map(function (ln) {
          var src = st.lines[ln.index] || {};
          var okLine = ln.status === 'READY';
          var state = el(doc, 'div');
          state.appendChild(pill(statusText(ln.status), okLine ? 'var(--success, #15803d)' : 'var(--danger, #b91c1c)'));
          (ln.errors || []).forEach(function (e) { state.appendChild(el(doc, 'div', { text: e, style: 'color:var(--danger, #b91c1c)' })); });
          return [ln.index + 1, src.correspondent, src.msisdn, src.amount + ' ' + (src.currency || 'XAF'), ln.fee == null ? '' : ln.fee, { node: state }];
        }))
      ]));
    }
    function renderValidation(v) {
      paintValidation(v);
      var failed = v.failedLines || 0;
      if (v.ready) {
        showSend(true); setSend('send', { n: v.total }); ui.btnSend.disabled = !ctx.canSend();
        say('ok', 'allReady');
      } else {
        showSend(false);
        say('warn', failed ? 'fixLines' : 'noBalance');
      }
    }

    // Carte « résultat du lot »
    function paintResult(d) {
      clear(ui.out);
      var summary = el(doc, 'div', { style: 'padding:14px 20px;font-size:13px' }, [
        el(doc, 'div', { text: t(d.alreadySubmitted ? 'already' : 'recorded'), style: 'margin-bottom:6px' }),
        el(doc, 'div', { text: t('resSummary', { sent: d.sent, failed: d.failed, notSent: d.notSent ? t('resNotSent', { n: d.notSent }) : '', total: d.total }), style: 'font-weight:600' })
      ]);
      ui.out.appendChild(el(doc, 'div', { class: 'table-card', style: 'margin-top:16px' }, [
        el(doc, 'div', { class: 'table-header' }, [
          el(doc, 'div', { class: 'table-title', text: t('resTitle') }),
          el(doc, 'button', { class: 'btn-sm', text: '⬇ CSV', type: 'button', onclick: function () { download(d); } })
        ]),
        summary,
        table(t('colsRes'), (d.results || []).map(function (x) {
          var src = st.lines[x.index] || {};
          var bad = x.status === 'FAILED'; var wait = x.status === 'NOT_SENT';
          var state = el(doc, 'div');
          state.appendChild(pill(statusText(x.status), bad ? 'var(--danger, #b91c1c)' : wait ? 'var(--warning, #b45309)' : 'var(--success, #15803d)'));
          if (x.error) state.appendChild(el(doc, 'div', { text: x.error, style: 'color:var(--danger, #b91c1c)' }));
          if (x.note) state.appendChild(el(doc, 'div', { text: x.note, style: 'color:var(--text-muted)' }));
          return [x.index + 1, src.correspondent, src.msisdn, src.amount + ' ' + (src.currency || 'XAF'), { node: state }];
        }))
      ]));
    }
    function renderResult(d) {
      paintResult(d);
      ui.btnCheck.disabled = true;
      if (d.complete) {
        showSend(false);
        if (d.failed) say('warn', 'doneFail', { n: d.failed }); else say('ok', 'doneOk');
      } else {
        showSend(true); setSend('resume', { n: d.notSent }); ui.btnSend.disabled = !ctx.canSend();
        // Le serveur parle français : en français on montre son message, en anglais le nôtre (choisi à l'affichage)
        say('warn', 'partial', undefined, undefined, d.message);
      }
      ui.btnNew.style.display = '';
    }

    function blobDownload(csv, name) {
      var Blob_ = root.Blob; var URL_ = root.URL;
      if (!Blob_ || !URL_ || !URL_.createObjectURL) return;
      var a = doc.createElement('a');
      a.href = URL_.createObjectURL(new Blob_([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = name;
      doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
    }
    function download(d) {
      var rows = [['Index', 'Telco', 'MSISDN', 'Amount', 'Currency', 'Status', 'Detail', 'PayoutId']];
      (d.results || []).forEach(function (x) {
        var s = st.lines[x.index] || {};
        rows.push([x.index + 1, s.correspondent, s.msisdn, s.amount, s.currency || 'XAF', x.status, x.error || x.note || '', x.payoutId]);
      });
      blobDownload(rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n', 'resultat-lot-' + String(st.batchId || 'ndsg').slice(0, 24) + '.csv');
    }
    function template() {
      blobDownload(HEADER_LABELS.join(',') + '\r\n' + 'GAB,AIRTEL_GAB,XAF,24174709401,1000,Paiement exemple\r\n', 'modele-paiement-groupe.csv');
    }

    // ─ Actions ─
    function onFile() {
      var f = ui.file.files && ui.file.files[0];
      st.validation = null; st.result = null; st.batchId = null; st.info = null; clear(ui.out); showSend(false); ui.btnNew.style.display = 'none'; paintInfo();
      if (!f) { st.lines = null; ui.btnCheck.disabled = true; say('', null); return; }
      if (f.size > MAX_FILE_BYTES) { st.lines = null; ui.btnCheck.disabled = true; say('err', 'tooBig'); return; }
      var reader = new root.FileReader();
      reader.onload = function () {
        var r = buildLines(reader.result, lang());
        if (r.error) { st.lines = null; ui.btnCheck.disabled = true; say('err', null, undefined, r.error); return; }
        st.lines = r.lines; st.fileName = f.name; st.batchId = newBatchId();
        ui.btnCheck.disabled = false;
        say('', null); st.info = { name: f.name, n: r.lines.length }; paintInfo();
      };
      reader.onerror = function () { st.lines = null; ui.btnCheck.disabled = true; say('err', 'unreadable'); };
      reader.readAsText(f);
    }

    async function onCheck() {
      if (!st.lines || st.busy) return;
      st.busy = true; ui.btnCheck.disabled = true; st.checkBusy = true; ui.btnCheck.textContent = t('checking'); say('', null);
      try {
        var r = await post('/pay/payouts/batch/validate', { payouts: st.lines });
        if (r.status === 200 && r.body.success) { st.validation = r.body; renderValidation(r.body); }
        else sayFail(r, 'checkFail');
      } catch (e) { say('err', 'checkNet'); }
      st.busy = false; st.checkBusy = false; ui.btnCheck.disabled = !st.lines; ui.btnCheck.textContent = t('check');
    }

    async function onSend() {
      if (!st.lines || st.busy || !ctx.canSend()) return;
      // Premier envoi : seulement après un contrôle réussi. Reprise : même lot, même identifiant.
      if (!st.result && !(st.validation && st.validation.ready)) return;
      st.busy = true; ui.btnSend.disabled = true; var prev = st.sendLabel; setSend('sending'); say('', null);
      try {
        var r = await post('/pay/payouts/batch', { batchId: st.batchId, payouts: st.lines });
        if (r.status === 200 && r.body.success) { st.result = r.body; renderResult(r.body); }
        else {
          // Refusé avant tout envoi (ligne, solde, droits) : on repart du contrôle
          if (!st.result) { st.validation = null; showSend(false); }
          sayFail(r, 'sendFail');
          st.sendLabel = prev; paintSend();
        }
      } catch (e) {
        // Réponse perdue : le lot a peut-être été enregistré. Rejouer le même lot (même identifiant) est sans risque.
        say('warn', 'sendNet');
        st.sendLabel = prev; paintSend();
      }
      st.busy = false; ui.btnSend.disabled = !ctx.canSend();
    }

    // Changement de langue : on retraduit tout sans perdre le fichier, le contrôle, le résultat ni l'identifiant de lot
    function refresh() {
      labels.forEach(function (l) { l.node.textContent = t(l.key, l.vars); });
      if (!st.checkBusy) ui.btnCheck.textContent = t('check');
      if (!st.busy) paintSend(); else if (st.sendLabel && st.sendLabel.key !== 'sending') paintSend();
      paintInfo(); paintMsg();
      if (st.result) paintResult(st.result); else if (st.validation) paintValidation(st.validation);
    }

    // ─ Construction de la page ─
    clear(host);
    ui.file = el(doc, 'input', { type: 'file', accept: '.csv,text/csv', id: 'batch-file', onchange: onFile, style: 'font-size:13px' });
    ui.fileInfo = el(doc, 'div', { style: 'font-size:12px;color:var(--text-muted);margin-top:6px' });
    ui.btnCheck = el(doc, 'button', { class: 'btn-sm primary', type: 'button', id: 'batch-check', onclick: onCheck, disabled: 'disabled', style: 'padding:9px 16px;font-size:13px' });
    ui.btnSend = el(doc, 'button', { class: 'btn-sm primary', type: 'button', id: 'batch-send', onclick: onSend, style: 'padding:9px 16px;font-size:13px;display:none' });
    ui.btnNew = lab(el(doc, 'button', { class: 'btn-sm', type: 'button', id: 'batch-new', onclick: function () { reset(); }, style: 'padding:9px 16px;font-size:13px;display:none' }), 'newFile');
    ui.msg = el(doc, 'div', { id: 'batch-msg', style: 'display:none;font-size:13px;margin-top:12px' });
    ui.out = el(doc, 'div', { id: 'batch-out' });
    ui.btnCheck.textContent = t('check');
    var intro = el(doc, 'div', { style: 'padding:16px 20px;font-size:13px;line-height:1.55' }, [
      lab(el(doc, 'div'), 'intro1', { max: MAX_LINES }),
      lab(el(doc, 'div', { style: 'color:var(--text-muted);margin-top:4px' }), 'intro2', { cols: HEADER_LABELS.join(', ') }),
      lab(el(doc, 'div', { style: 'color:var(--text-muted);margin-top:4px' }), 'intro3'),
      lab(el(doc, 'button', { class: 'btn-sm', type: 'button', id: 'batch-template', onclick: template, style: 'margin-top:10px' }), 'template')
    ]);
    var denied = ctx.canSend() ? null : lab(el(doc, 'div', { id: 'batch-denied', style: 'padding:0 20px 12px;font-size:13px;color:var(--warning, #b45309)' }), 'denied');
    host.appendChild(el(doc, 'div', { class: 'table-card' }, [
      el(doc, 'div', { class: 'table-header' }, [lab(el(doc, 'div', { class: 'table-title' }), 'title')]),
      intro, denied,
      el(doc, 'div', { style: 'padding:0 20px 16px' }, [
        ui.file, ui.fileInfo,
        el(doc, 'div', { style: 'display:flex;gap:10px;margin-top:12px;flex-wrap:wrap' }, [ui.btnCheck, ui.btnSend, ui.btnNew]),
        ui.msg
      ])
    ]));
    host.appendChild(ui.out);
    return { reset: reset, refresh: refresh };
  }

  var api = { mount: mount, parseCsv: parseCsv, buildLines: buildLines, newBatchId: newBatchId, csvCell: csvCell, MAX_LINES: MAX_LINES, texts: S };
  root.NDSGBatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
