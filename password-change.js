/* password-change.js — écran « Choisissez un nouveau mot de passe » du dashboard marchand (français et anglais).
 *
 * Affiché par-dessus tout le dashboard quand le mot de passe est TEMPORAIRE (réinitialisé par l'administrateur NDSG) :
 * tant qu'il n'est pas changé, le serveur refuse toute autre action (403 PASSWORD_CHANGE_REQUIRED), donc cet écran
 * n'est pas qu'une façade. Le client saisit le mot de passe temporaire reçu, puis choisit le sien.
 *
 * Aucune donnée dans ce fichier : le contexte (adresse du serveur, jeton, langue, suite à donner) est fourni par la page.
 * Rien n'est écrit comme du HTML (textContent seulement) ; aucun mot de passe n'est gardé en mémoire ni dans le navigateur
 * (les champs sont vidés après chaque envoi). Les messages du serveur restent dans la langue du serveur.
 */
(function (root) {
  'use strict';

  var MIN_LENGTH = 8;

  var S = {
    fr: {
      title: 'Choisissez un nouveau mot de passe',
      intro: 'Votre mot de passe a été réinitialisé par NDSG. Saisissez le mot de passe temporaire que l\'on vous a communiqué, puis choisissez le vôtre : vous ne pourrez pas utiliser le tableau de bord avant.',
      current: 'Mot de passe temporaire', next: 'Nouveau mot de passe', confirm: 'Confirmer le nouveau mot de passe',
      hint: 'Au moins {min} caractères, différent du mot de passe temporaire.',
      submit: 'Enregistrer et continuer', saving: 'Enregistrement…', logout: 'Se déconnecter',
      eRequired: 'Tous les champs sont requis.', eMismatch: 'Les deux nouveaux mots de passe ne correspondent pas.',
      eShort: 'Le nouveau mot de passe doit contenir au moins {min} caractères.', eSame: 'Le nouveau mot de passe doit être différent du mot de passe temporaire.',
      eNet: 'Erreur réseau. Réessayez.', eGeneric: 'Le changement n\'a pas pu être enregistré. Réessayez.', e429: 'Trop de tentatives. Patientez une minute puis recommencez.',
      eNoToken: 'Le serveur n\'a pas confirmé le changement. Reconnectez-vous avec votre nouveau mot de passe.'
    },
    en: {
      title: 'Choose a new password',
      intro: 'Your password was reset by NDSG. Enter the temporary password you were given, then choose your own: you cannot use the dashboard before that.',
      current: 'Temporary password', next: 'New password', confirm: 'Confirm the new password',
      hint: 'At least {min} characters, different from the temporary password.',
      submit: 'Save and continue', saving: 'Saving…', logout: 'Log out',
      eRequired: 'All fields are required.', eMismatch: 'The two new passwords do not match.',
      eShort: 'The new password must be at least {min} characters long.', eSame: 'The new password must be different from the temporary password.',
      eNet: 'Network error. Please try again.', eGeneric: 'The change could not be saved. Please try again.', e429: 'Too many attempts. Wait a minute and try again.',
      eNoToken: 'The server did not confirm the change. Log in again with your new password.'
    }
  };

  function T(lang, key, vars) {
    var s = (S[lang] || S.fr)[key];
    if (s === undefined) s = S.fr[key];
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; });
  }

  function needsChange(user) { return !!user && user.mustChangePassword === true; }

  function el(doc, tag, props, children) {
    var e = doc.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'style') e.setAttribute('style', props[k]);
      else if (k === 'class') e.className = props[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), props[k]);
      else e.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }

  // ctx : { api, getToken(), apiFetch(url, opts), lang(), onDone(newToken), onLogout() }
  function mount(host, ctx) {
    var doc = host.ownerDocument;
    var st = { busy: false, msg: null };
    var ui = {}; var labels = [];
    var lang = function () { return ctx.lang && ctx.lang() === 'en' ? 'en' : 'fr'; };
    var t = function (key, vars) { return T(lang(), key, vars); };
    function lab(node, key, vars) { labels.push({ node: node, key: key, vars: vars }); node.textContent = t(key, vars); return node; }

    function field(id, key, autocomplete) {
      ui[id] = el(doc, 'input', { type: 'password', class: 'form-input', id: 'pwdf-' + id, autocomplete: autocomplete, placeholder: '••••••••', maxlength: '200' });
      return el(doc, 'div', { class: 'form-group' }, [lab(el(doc, 'label', { class: 'form-label', for: 'pwdf-' + id }), key), ui[id]]);
    }

    function paintMsg() {
      if (!st.msg) { ui.msg.style.display = 'none'; ui.msg.textContent = ''; return; }
      ui.msg.style.display = 'block';
      ui.msg.textContent = st.msg.raw !== undefined ? st.msg.raw : t(st.msg.key, st.msg.vars);
    }
    function setMsg(key, vars) { st.msg = { key: key, vars: vars }; paintMsg(); }
    function paintSubmit() { ui.btnSubmit.textContent = st.busy ? t('saving') : t('submit'); ui.btnSubmit.disabled = st.busy; }

    function clearFields() { ui.current.value = ''; ui.next.value = ''; ui.confirm.value = ''; }

    function onSubmit(ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      if (st.busy) return Promise.resolve();
      var cur = ui.current.value; var nw = ui.next.value; var cf = ui.confirm.value;
      if (!cur || !nw || !cf) { setMsg('eRequired'); return Promise.resolve(); }
      if (nw !== cf) { setMsg('eMismatch'); return Promise.resolve(); }
      if (nw.length < MIN_LENGTH) { setMsg('eShort', { min: MIN_LENGTH }); return Promise.resolve(); }
      if (nw === cur) { setMsg('eSame'); return Promise.resolve(); }
      st.busy = true; st.msg = null; paintMsg(); paintSubmit();
      var call = ctx.apiFetch || function (u, o) { return fetch(u, o); };
      return call(ctx.api + '/auth/password', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + ctx.getToken() },
        body: JSON.stringify({ currentPassword: cur, newPassword: nw })
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          st.busy = false; paintSubmit();
          if (res.status >= 200 && res.status < 300 && data && data.success) {
            clearFields();
            if (!data.token) { setMsg('eNoToken'); return; }
            hide(); st.msg = null; paintMsg();
            if (ctx.onDone) ctx.onDone(data.token);
            return;
          }
          if (res.status === 429) setMsg('e429');
          else if (data && typeof data.error === 'string' && data.error) { st.msg = { raw: data.error }; paintMsg(); }
          else setMsg('eGeneric');
        });
      }).catch(function () { st.busy = false; paintSubmit(); setMsg('eNet'); });
    }

    function show() { ui.overlay.style.display = 'flex'; doc.body.style.overflow = 'hidden'; if (ui.current) ui.current.focus(); }
    function hide() { ui.overlay.style.display = 'none'; doc.body.style.overflow = ''; }
    function visible() { return ui.overlay.style.display !== 'none'; }
    function refresh() { labels.forEach(function (l) { l.node.textContent = t(l.key, l.vars); }); paintSubmit(); paintMsg(); }

    while (host.firstChild) host.removeChild(host.firstChild);
    ui.msg = el(doc, 'div', { id: 'pwdf-msg', role: 'alert', style: 'display:none;font-size:13px;color:var(--danger);background:var(--danger-bg);padding:10px 12px;border-radius:8px;margin-top:12px' });
    ui.btnSubmit = el(doc, 'button', { class: 'btn-sm primary', type: 'submit', id: 'pwdf-submit', style: 'padding:10px 18px;font-size:13px' });
    ui.btnLogout = lab(el(doc, 'button', { class: 'btn-sm', type: 'button', id: 'pwdf-logout', onclick: function () { if (ctx.onLogout) ctx.onLogout(); }, style: 'padding:10px 18px;font-size:13px' }), 'logout');
    var form = el(doc, 'form', { id: 'pwdf-form', onsubmit: onSubmit, novalidate: 'novalidate' }, [
      field('current', 'current', 'current-password'), field('next', 'next', 'new-password'), field('confirm', 'confirm', 'new-password'),
      lab(el(doc, 'div', { style: 'font-size:12px;color:var(--text-muted);margin-bottom:14px' }), 'hint', { min: MIN_LENGTH }),
      el(doc, 'div', { style: 'display:flex;gap:10px;flex-wrap:wrap' }, [ui.btnSubmit, ui.btnLogout]),
      ui.msg
    ]);
    ui.overlay = el(doc, 'div', { id: 'pwdf-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pwdf-title', style: 'display:none;position:fixed;inset:0;z-index:10000;background:var(--cream);align-items:center;justify-content:center;padding:20px;overflow:auto' }, [
      el(doc, 'div', { class: 'api-key-card', style: 'width:100%;max-width:420px;background:#fff;border:1px solid var(--border);border-radius:14px;padding:28px' }, [
        lab(el(doc, 'div', { id: 'pwdf-title', style: 'font-family:var(--serif);font-size:22px;margin-bottom:10px' }), 'title'),
        lab(el(doc, 'div', { style: 'font-size:13px;line-height:1.55;color:var(--text-mid);margin-bottom:18px' }), 'intro'),
        form
      ])
    ]);
    host.appendChild(ui.overlay);
    paintSubmit();
    return { show: show, hide: hide, visible: visible, refresh: refresh };
  }

  var api = { mount: mount, needsChange: needsChange, MIN_LENGTH: MIN_LENGTH, texts: S };
  root.NDSGPwd = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
