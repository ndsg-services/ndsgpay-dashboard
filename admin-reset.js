/* admin-reset.js — section « Accès au dashboard » de la fiche marchand (admin NDSG) : réinitialiser le mot de passe d'un utilisateur.
 *
 * Pour chaque utilisateur du marchand (propriétaire, administrateur, lecteur) : un bouton « Réinitialiser le mot de passe ».
 * Après confirmation, le serveur crée un mot de passe temporaire ; il est affiché ICI, UNE seule fois, à transmettre au client
 * (qui devra en choisir un nouveau dès sa connexion). Il n'est écrit nulle part ailleurs : ni stockage du navigateur, ni journal.
 *
 * Aucune donnée dans ce fichier : le contexte (adresse du serveur, clé admin, confirmation) est fourni par la page.
 * Tout texte venant du serveur (noms, e-mails, erreurs, mot de passe) est écrit comme du texte (textContent), jamais comme du HTML.
 */
(function (root) {
  'use strict';

  var ROLES = { MERCHANT_OWNER: 'Propriétaire', MERCHANT: 'Propriétaire', MERCHANT_ADMIN: 'Administrateur', MERCHANT_VIEWER: 'Lecteur' };

  function el(doc, tag, props, children) {
    var e = doc.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'text') e.textContent = props[k];
      else if (k === 'style') e.setAttribute('style', props[k]);
      else if (k === 'class') e.className = props[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), props[k]);
      else e.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }

  var BTN = 'background:#fff;color:var(--text);border:1px solid var(--border-strong);border-radius:7px;padding:6px 12px;font-size:12px;font-weight:500;cursor:pointer;font-family:var(--sans)';

  // ctx : { api, getAdminKey(), confirm(message) -> boolean }
  function render(host, merchant, ctx) {
    var doc = host.ownerDocument;
    while (host.firstChild) host.removeChild(host.firstChild);
    var users = (merchant && merchant.users) || [];
    host.appendChild(el(doc, 'div', { style: 'font-size:12px;font-weight:500;color:var(--text);margin-bottom:10px', text: '👤 Accès au dashboard' }));
    if (!users.length) {
      host.appendChild(el(doc, 'div', { style: 'font-size:12px;color:var(--muted)', text: 'Aucun utilisateur.' }));
      return;
    }
    users.forEach(function (u) { host.appendChild(renderUser(doc, u, ctx)); });
  }

  function renderUser(doc, u, ctx) {
    var busy = false;
    var pending = el(doc, 'span', { class: 'reset-pending', style: 'font-size:10px;font-weight:500;background:#fdf5e6;color:#92600a;border-radius:10px;padding:2px 8px;margin-left:6px', text: 'mot de passe temporaire en attente' });
    pending.style.display = u.mustChangePassword === true ? 'inline-block' : 'none';
    var msg = el(doc, 'div', { class: 'reset-msg', role: 'alert', style: 'display:none;font-size:12px;color:var(--danger);margin-top:6px' });
    var result = el(doc, 'div', { class: 'reset-result', style: 'display:none;margin-top:8px;padding:12px;background:#fdf5e6;border:1px solid #e9d5a5;border-radius:8px' });
    var btn = el(doc, 'button', { type: 'button', class: 'reset-btn', style: BTN, text: 'Réinitialiser le mot de passe' });

    function showError(text) { msg.style.display = 'block'; msg.textContent = text; }
    function clearError() { msg.style.display = 'none'; msg.textContent = ''; }
    function hideResult() { result.style.display = 'none'; while (result.firstChild) result.removeChild(result.firstChild); }

    function showResult(password) {
      hideResult();
      var code = el(doc, 'div', { class: 'reset-password', style: 'font-family:var(--mono);font-size:18px;letter-spacing:.04em;margin:6px 0;user-select:all', text: password });
      var copy = el(doc, 'button', { type: 'button', class: 'reset-copy', style: BTN, text: 'Copier' });
      copy.addEventListener('click', function () {
        var done = function () { copy.textContent = 'Copié ✓'; };
        var fail = function () { try { var r = doc.createRange(); r.selectNodeContents(code); var s = doc.defaultView.getSelection(); s.removeAllRanges(); s.addRange(r); } catch (_) { /* rien */ } copy.textContent = 'Sélectionné : copiez-le (Ctrl+C)'; };
        var nav = doc.defaultView.navigator;
        if (nav && nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(password).then(done, fail); else fail();
      });
      var hide = el(doc, 'button', { type: 'button', class: 'reset-hide', style: BTN + ';margin-left:8px', text: 'Masquer' });
      hide.addEventListener('click', hideResult);
      [
        el(doc, 'div', { style: 'font-size:12px;font-weight:500;color:#92600a', text: 'Mot de passe temporaire pour ' + u.email }),
        code,
        el(doc, 'div', { style: 'font-size:11px;color:var(--muted);margin-bottom:8px', text: 'Affiché une seule fois : il ne sera plus visible après « Masquer » ou la fermeture de cette fiche. Transmettez-le au client par un canal sûr ; il devra le changer à sa première connexion.' }),
        copy, hide
      ].forEach(function (n) { result.appendChild(n); });
      result.style.display = 'block';
    }

    btn.addEventListener('click', function () {
      if (busy) return;
      if (!ctx.confirm('Réinitialiser le mot de passe de ' + u.email + ' ?\n\nUn mot de passe temporaire sera créé. L\'ancien mot de passe ne fonctionnera plus.')) return;
      busy = true; btn.disabled = true; btn.textContent = 'Réinitialisation…'; clearError(); hideResult();
      var finish = function () { busy = false; btn.disabled = false; btn.textContent = 'Réinitialiser le mot de passe'; };
      fetch(ctx.api + '/admin/users/' + encodeURIComponent(u.id) + '/reset-password', { method: 'POST', headers: { 'x-admin-key': ctx.getAdminKey() } })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            finish();
            if (res.ok && data && data.success && typeof data.temporaryPassword === 'string') {
              u.mustChangePassword = true; pending.style.display = 'inline-block';
              showResult(data.temporaryPassword);
            } else {
              showError((data && typeof data.error === 'string' && data.error) || 'La réinitialisation a échoué.');
            }
          });
        })
        .catch(function () { finish(); showError('Erreur de connexion : rien n\'a été changé. Réessayez.'); });
    });

    var name = u.name ? u.name : u.email;
    return el(doc, 'div', { class: 'reset-user', style: 'padding:10px 0;border-top:1px solid var(--border)' }, [
      el(doc, 'div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap' }, [
        el(doc, 'div', { style: 'min-width:0' }, [
          el(doc, 'strong', { style: 'font-size:13px', text: name }),
          el(doc, 'span', { class: 'reset-role', style: 'font-size:10px;background:#f1f5f9;color:#475569;border-radius:10px;padding:2px 8px;margin-left:6px', text: ROLES[u.role] || 'Utilisateur' }),
          pending,
          el(doc, 'div', { style: 'font-size:11px;color:var(--muted)', text: u.email })
        ]),
        btn
      ]),
      msg, result
    ]);
  }

  var api = { render: render, ROLES: ROLES };
  root.NDSGAdminReset = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
