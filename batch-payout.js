/* batch-payout.js — page « Paiement groupé » du dashboard marchand.
 *
 * Fichier CSV (mêmes 6 colonnes que l'export bancaire habituel) : Country, Telco, Currency, MSISDN, Amount, Description.
 *   1. choisir le fichier (lu dans le navigateur, rien ne part) ;
 *   2. « Contrôler » : le serveur répond ligne par ligne PRÊTE ou EN ÉCHEC, et dit si le solde (frais compris) couvre le lot ;
 *   3. « Envoyer » seulement si tout est prêt ; un identifiant de lot unique évite tout double paiement si on recommence.
 *
 * Aucune donnée dans ce fichier : le contexte (adresse du serveur, jeton, droits) est fourni par la page.
 * Tout texte venant du fichier ou du serveur est écrit comme du texte (textContent), jamais comme du HTML.
 */
(function (root) {
  'use strict';

  var COLUMNS = ['country', 'telco', 'currency', 'msisdn', 'amount', 'description'];
  var HEADER_LABELS = ['Country', 'Telco', 'Currency', 'MSISDN', 'Amount', 'Description'];
  var MAX_LINES = 100;
  var MAX_FILE_BYTES = 256 * 1024;

  // ── Lecture du CSV : virgule ou point-virgule, guillemets, BOM, fins de ligne Windows/Mac/Unix ──────────────
  function parseCsv(text) {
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
    if (inQ) return { error: 'Fichier illisible : un guillemet n\'est pas refermé.' };
    if (cell !== '' || row.length) pushRow();
    // Lignes entièrement vides ignorées
    rows = rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
    return { rows: rows };
  }

  // Colonnes attendues, dans n'importe quel ordre ; renvoie { lines } ou { error }
  function buildLines(text) {
    var p = parseCsv(text);
    if (p.error) return p;
    if (!p.rows.length) return { error: 'Le fichier est vide.' };
    var header = p.rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var missing = COLUMNS.filter(function (c) { return header.indexOf(c) < 0; });
    var unknown = header.filter(function (h) { return COLUMNS.indexOf(h) < 0; });
    if (missing.length || unknown.length || header.length !== COLUMNS.length) {
      return { error: 'Colonnes attendues : ' + HEADER_LABELS.join(', ') + '. ' +
        (missing.length ? 'Manquantes : ' + missing.join(', ') + '. ' : '') +
        (unknown.length ? 'Inconnues : ' + unknown.join(', ') + '.' : '') };
    }
    var body = p.rows.slice(1);
    if (!body.length) return { error: 'Le fichier ne contient que l\'en-tête : ajoutez au moins une ligne.' };
    if (body.length > MAX_LINES) return { error: 'Le fichier contient ' + body.length + ' lignes ; maximum ' + MAX_LINES + ' par lot. Découpez-le en plusieurs fichiers.' };
    var idx = {}; COLUMNS.forEach(function (c) { idx[c] = header.indexOf(c); });
    var lines = [];
    for (var k = 0; k < body.length; k++) {
      var r = body[k];
      if (r.length > header.length && r.slice(header.length).some(function (x) { return String(x).trim() !== ''; })) {
        return { error: 'Ligne ' + (k + 2) + ' : trop de colonnes (' + r.length + ' au lieu de ' + header.length + '). Mettez la description entre guillemets si elle contient une virgule.' };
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

  var STATUS_LABELS = { READY: 'Prête', FAILED: 'Échec', INITIATED: 'Envoyée', SUBMITTED: 'Envoyée', ACCEPTED: 'Envoyée', ENQUEUED: 'Envoyée', COMPLETED: 'Payée', NOT_SENT: 'Pas encore envoyée', DUPLICATE_IGNORED: 'Déjà reçue' };
  var statusLabel = function (s) { return STATUS_LABELS[s] || String(s); };

  function money(n, cur) {
    var x = Number(n); if (!isFinite(x)) return String(n);
    var dec = (cur === 'USD' || cur === 'EUR') ? 2 : 0;
    return x.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec }).replace(/[  ]/g, ' ') + ' ' + cur;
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
  // ctx : { api, getToken(), apiFetch(url, opts), canSend() }
  function mount(host, ctx) {
    var doc = host.ownerDocument;
    var st = { lines: null, fileName: '', batchId: null, validation: null, busy: false, result: null };
    var ui = {};

    function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
    function say(kind, text) {
      ui.msg.textContent = text || '';
      ui.msg.style.display = text ? 'block' : 'none';
      ui.msg.style.color = kind === 'ok' ? 'var(--success, #15803d)' : kind === 'warn' ? 'var(--warning, #b45309)' : 'var(--danger, #b91c1c)';
    }
    function reset(keepMessage) {
      st.lines = null; st.fileName = ''; st.batchId = null; st.validation = null; st.result = null; st.busy = false;
      ui.file.value = '';
      clear(ui.out); ui.btnCheck.disabled = true; ui.btnSend.style.display = 'none'; ui.btnNew.style.display = 'none';
      if (!keepMessage) say('', '');
    }

    function headers() { return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ctx.getToken() }; }
    async function post(path, body) {
      var r = await ctx.apiFetch(ctx.api + path, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
      var d = null; try { d = await r.json(); } catch (_) { d = null; }
      return { status: r.status, body: d || {} };
    }
    function errText(r, fallback) {
      if (r.status === 403) return 'Vous n\'avez pas le droit d\'envoyer un paiement groupé.';
      if (r.status === 429) return 'Trop de demandes. Patientez une minute puis recommencez.';
      return (r.body && r.body.error) || fallback;
    }

    // ─ Rendu : tableau des lignes ─
    function table(cols, rows) {
      var t = el(doc, 'table', { style: 'width:100%;border-collapse:collapse;font-size:12px' });
      var thead = el(doc, 'thead'); var hr = el(doc, 'tr');
      cols.forEach(function (c) { hr.appendChild(el(doc, 'th', { text: c, style: 'text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);color:var(--text-muted);font-weight:500;white-space:nowrap' })); });
      thead.appendChild(hr); t.appendChild(thead);
      var tb = el(doc, 'tbody');
      rows.forEach(function (cells) {
        var tr = el(doc, 'tr');
        cells.forEach(function (c) {
          var td = el(doc, 'td', { style: 'padding:6px 8px;border-bottom:1px solid var(--border);vertical-align:top' });
          if (c && typeof c === 'object' && c.node) td.appendChild(c.node); else td.textContent = c == null ? '' : String(c);
          tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      t.appendChild(tb);
      return el(doc, 'div', { style: 'overflow-x:auto;padding:0 12px 12px' }, [t]);
    }
    function pill(text, color) { return el(doc, 'span', { text: text, style: 'font-weight:600;color:' + color }); }

    function renderValidation(v) {
      clear(ui.out);
      var failed = v.failedLines || 0;
      var summary = el(doc, 'div', { style: 'padding:14px 20px;font-size:13px' });
      summary.appendChild(el(doc, 'div', { text: v.total + ' ligne(s) : ' + v.validLines + ' prête(s), ' + failed + ' en échec.', style: 'font-weight:600;margin-bottom:6px' }));
      (v.balance || []).forEach(function (b) {
        var ok = b.ok;
        summary.appendChild(el(doc, 'div', {
          text: 'Solde ' + b.currency + ' : disponible ' + money(b.available, b.currency) + ' ; ce lot demande ' + money(b.needed, b.currency) + ' (' + money(b.amount, b.currency) + ' + frais ' + money(b.fees, b.currency) + ')' + (ok ? ' — suffisant.' : ' — il manque ' + money(b.missing, b.currency) + '.'),
          style: 'color:' + (ok ? 'var(--text)' : 'var(--danger, #b91c1c)')
        }));
      });
      ui.out.appendChild(el(doc, 'div', { class: 'table-card', style: 'margin-top:16px' }, [
        el(doc, 'div', { class: 'table-header' }, [el(doc, 'div', { class: 'table-title', text: 'Contrôle du fichier' })]),
        summary,
        table(['#', 'Opérateur', 'Numéro', 'Montant', 'Frais', 'État'], (v.lines || []).map(function (l) {
          var src = st.lines[l.index] || {};
          var okLine = l.status === 'READY';
          var state = el(doc, 'div');
          state.appendChild(pill(statusLabel(l.status), okLine ? 'var(--success, #15803d)' : 'var(--danger, #b91c1c)'));
          (l.errors || []).forEach(function (e) { state.appendChild(el(doc, 'div', { text: e, style: 'color:var(--danger, #b91c1c)' })); });
          return [l.index + 1, src.correspondent, src.msisdn, src.amount + ' ' + (src.currency || 'XAF'), l.fee == null ? '' : l.fee, { node: state }];
        }))
      ]));
      if (v.ready) {
        ui.btnSend.style.display = '';
        ui.btnSend.textContent = 'Envoyer les ' + v.total + ' paiements';
        ui.btnSend.disabled = !ctx.canSend();
        say('ok', 'Tout est prêt. Rien n\'a encore été envoyé.');
      } else {
        ui.btnSend.style.display = 'none';
        say('warn', failed ? 'Corrigez les lignes en échec dans votre fichier, puis choisissez-le de nouveau. Un lot s\'envoie en entier ou pas du tout.' : 'Le solde ne couvre pas tout le lot. Rien ne sera envoyé.');
      }
    }

    function renderResult(d) {
      clear(ui.out);
      var head = d.alreadySubmitted ? 'Ce lot avait déjà été enregistré : aucun paiement n\'a été doublé.' : 'Lot enregistré.';
      var summary = el(doc, 'div', { style: 'padding:14px 20px;font-size:13px' }, [
        el(doc, 'div', { text: head, style: 'margin-bottom:6px' }),
        el(doc, 'div', { text: d.sent + ' envoyé(s), ' + d.failed + ' en échec' + (d.notSent ? ', ' + d.notSent + ' pas encore envoyé(s)' : '') + ' sur ' + d.total + '.', style: 'font-weight:600' })
      ]);
      var card = el(doc, 'div', { class: 'table-card', style: 'margin-top:16px' }, [
        el(doc, 'div', { class: 'table-header' }, [
          el(doc, 'div', { class: 'table-title', text: 'Résultat du lot' }),
          el(doc, 'button', { class: 'btn-sm', text: '⬇ CSV', type: 'button', onclick: function () { download(d); } })
        ]),
        summary,
        table(['#', 'Opérateur', 'Numéro', 'Montant', 'État'], (d.results || []).map(function (x) {
          var src = st.lines[x.index] || {};
          var bad = x.status === 'FAILED'; var wait = x.status === 'NOT_SENT';
          var state = el(doc, 'div');
          state.appendChild(pill(statusLabel(x.status), bad ? 'var(--danger, #b91c1c)' : wait ? 'var(--warning, #b45309)' : 'var(--success, #15803d)'));
          if (x.error) state.appendChild(el(doc, 'div', { text: x.error, style: 'color:var(--danger, #b91c1c)' }));
          if (x.note) state.appendChild(el(doc, 'div', { text: x.note, style: 'color:var(--text-muted)' }));
          return [x.index + 1, src.correspondent, src.msisdn, src.amount + ' ' + (src.currency || 'XAF'), { node: state }];
        }))
      ]);
      ui.out.appendChild(card);
      ui.btnCheck.disabled = true;
      if (d.complete) {
        ui.btnSend.style.display = 'none';
        say(d.failed ? 'warn' : 'ok', d.failed ? 'Lot traité : ' + d.failed + ' ligne(s) refusée(s), leur montant est libéré. Suivez les paiements dans « Transactions ».' : 'Lot envoyé. Suivez les paiements dans « Transactions ».');
      } else {
        ui.btnSend.style.display = '';
        ui.btnSend.textContent = 'Reprendre l\'envoi (' + d.notSent + ' restante(s))';
        ui.btnSend.disabled = !ctx.canSend();
        say('warn', d.message || 'Certaines lignes ne sont pas encore envoyées : reprenez l\'envoi, aucun paiement ne sera doublé.');
      }
      ui.btnNew.style.display = '';
    }

    function download(d) {
      var rows = [['Index', 'Telco', 'MSISDN', 'Amount', 'Currency', 'Status', 'Detail', 'PayoutId']];
      (d.results || []).forEach(function (x) {
        var s = st.lines[x.index] || {};
        rows.push([x.index + 1, s.correspondent, s.msisdn, s.amount, s.currency || 'XAF', x.status, x.error || x.note || '', x.payoutId]);
      });
      var csv = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
      var Blob_ = root.Blob; var URL_ = root.URL;
      if (!Blob_ || !URL_ || !URL_.createObjectURL) return;
      var a = doc.createElement('a');
      a.href = URL_.createObjectURL(new Blob_([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = 'resultat-lot-' + String(st.batchId || 'ndsg').slice(0, 24) + '.csv';
      doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
    }

    function template() {
      var csv = HEADER_LABELS.join(',') + '\r\n' + 'GAB,AIRTEL_GAB,XAF,24174709401,1000,Paiement exemple\r\n';
      var Blob_ = root.Blob; var URL_ = root.URL;
      if (!Blob_ || !URL_ || !URL_.createObjectURL) return;
      var a = doc.createElement('a');
      a.href = URL_.createObjectURL(new Blob_([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = 'modele-paiement-groupe.csv';
      doc.body.appendChild(a); a.click(); doc.body.removeChild(a);
    }

    // ─ Actions ─
    function onFile() {
      var f = ui.file.files && ui.file.files[0];
      st.validation = null; st.result = null; st.batchId = null; clear(ui.out); ui.btnSend.style.display = 'none'; ui.btnNew.style.display = 'none';
      if (!f) { st.lines = null; ui.btnCheck.disabled = true; say('', ''); return; }
      if (f.size > MAX_FILE_BYTES) { st.lines = null; ui.btnCheck.disabled = true; say('err', 'Fichier trop volumineux.'); return; }
      var reader = new root.FileReader();
      reader.onload = function () {
        var r = buildLines(reader.result);
        if (r.error) { st.lines = null; ui.btnCheck.disabled = true; say('err', r.error); return; }
        st.lines = r.lines; st.fileName = f.name; st.batchId = newBatchId();
        ui.btnCheck.disabled = false;
        say('', ''); ui.fileInfo.textContent = f.name + ' : ' + r.lines.length + ' ligne(s). Cliquez sur « Contrôler ».';
      };
      reader.onerror = function () { st.lines = null; ui.btnCheck.disabled = true; say('err', 'Impossible de lire le fichier.'); };
      reader.readAsText(f);
    }

    async function onCheck() {
      if (!st.lines || st.busy) return;
      st.busy = true; ui.btnCheck.disabled = true; ui.btnCheck.textContent = 'Contrôle…'; say('', '');
      try {
        var r = await post('/pay/payouts/batch/validate', { payouts: st.lines });
        if (r.status === 200 && r.body.success) { st.validation = r.body; renderValidation(r.body); }
        else say('err', errText(r, 'Contrôle impossible pour le moment.'));
      } catch (e) { say('err', 'Erreur réseau : rien n\'a été envoyé.'); }
      st.busy = false; ui.btnCheck.disabled = !st.lines; ui.btnCheck.textContent = 'Contrôler';
    }

    async function onSend() {
      if (!st.lines || st.busy || !ctx.canSend()) return;
      // Premier envoi : seulement après un contrôle réussi. Reprise : même lot, même identifiant.
      if (!st.result && !(st.validation && st.validation.ready)) return;
      st.busy = true; ui.btnSend.disabled = true; var label = ui.btnSend.textContent; ui.btnSend.textContent = 'Envoi en cours… ne fermez pas la page'; say('', '');
      try {
        var r = await post('/pay/payouts/batch', { batchId: st.batchId, payouts: st.lines });
        if (r.status === 200 && r.body.success) { st.result = r.body; renderResult(r.body); }
        else {
          // Refusé avant tout envoi (ligne, solde, droits) : on repart du contrôle
          if (!st.result) { st.validation = null; ui.btnSend.style.display = 'none'; }
          say('err', errText(r, 'Envoi impossible pour le moment. Vous pouvez recommencer : aucun paiement ne sera doublé.'));
          ui.btnSend.textContent = label;
        }
      } catch (e) {
        // Réponse perdue : le lot a peut-être été enregistré. Rejouer le même lot (même identifiant) est sans risque.
        say('warn', 'Connexion interrompue : le lot a peut-être été enregistré. Cliquez de nouveau sur le bouton : aucun paiement ne sera doublé.');
        ui.btnSend.textContent = label;
      }
      st.busy = false; ui.btnSend.disabled = !ctx.canSend();
    }

    // ─ Construction de la page ─
    clear(host);
    ui.file = el(doc, 'input', { type: 'file', accept: '.csv,text/csv', id: 'batch-file', onchange: onFile, style: 'font-size:13px' });
    ui.fileInfo = el(doc, 'div', { style: 'font-size:12px;color:var(--text-muted);margin-top:6px' });
    ui.btnCheck = el(doc, 'button', { class: 'btn-sm primary', type: 'button', id: 'batch-check', text: 'Contrôler', onclick: onCheck, disabled: 'disabled', style: 'padding:9px 16px;font-size:13px' });
    ui.btnSend = el(doc, 'button', { class: 'btn-sm primary', type: 'button', id: 'batch-send', text: 'Envoyer', onclick: onSend, style: 'padding:9px 16px;font-size:13px;display:none' });
    ui.btnNew = el(doc, 'button', { class: 'btn-sm', type: 'button', id: 'batch-new', text: 'Nouveau fichier', onclick: function () { reset(false); ui.fileInfo.textContent = ''; }, style: 'padding:9px 16px;font-size:13px;display:none' });
    ui.msg = el(doc, 'div', { id: 'batch-msg', style: 'display:none;font-size:13px;margin-top:12px' });
    ui.out = el(doc, 'div', { id: 'batch-out' });
    var intro = el(doc, 'div', { style: 'padding:16px 20px;font-size:13px;line-height:1.55' }, [
      el(doc, 'div', { text: 'Payez jusqu\'à ' + MAX_LINES + ' bénéficiaires en une fois, depuis un fichier CSV.' }),
      el(doc, 'div', { text: 'Colonnes : ' + HEADER_LABELS.join(', ') + '. Telco = code de l\'opérateur (ex. AIRTEL_GAB). MSISDN = numéro avec l\'indicatif pays, sans « + » (ex. 24174709401).', style: 'color:var(--text-muted);margin-top:4px' }),
      el(doc, 'div', { text: 'Le lot est envoyé en entier ou pas du tout : il doit tenir dans votre solde, frais compris.', style: 'color:var(--text-muted);margin-top:4px' }),
      el(doc, 'button', { class: 'btn-sm', type: 'button', id: 'batch-template', text: '⬇ Modèle CSV', onclick: template, style: 'margin-top:10px' })
    ]);
    var denied = ctx.canSend() ? null : el(doc, 'div', { id: 'batch-denied', text: 'Votre rôle permet de consulter cette page, mais pas d\'envoyer un paiement groupé.', style: 'padding:0 20px 12px;font-size:13px;color:var(--warning, #b45309)' });
    host.appendChild(el(doc, 'div', { class: 'table-card' }, [
      el(doc, 'div', { class: 'table-header' }, [el(doc, 'div', { class: 'table-title', text: 'Paiement groupé' })]),
      intro, denied,
      el(doc, 'div', { style: 'padding:0 20px 16px' }, [
        ui.file, ui.fileInfo,
        el(doc, 'div', { style: 'display:flex;gap:10px;margin-top:12px;flex-wrap:wrap' }, [ui.btnCheck, ui.btnSend, ui.btnNew]),
        ui.msg
      ])
    ]));
    host.appendChild(ui.out);
    return { reset: function () { reset(false); ui.fileInfo.textContent = ''; } };
  }

  var api = { mount: mount, parseCsv: parseCsv, buildLines: buildLines, newBatchId: newBatchId, csvCell: csvCell, MAX_LINES: MAX_LINES };
  root.NDSGBatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
