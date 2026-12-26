// tests/headers.js — en-têtes de sécurité du dashboard (vercel.json). Aucune dépendance : lit le fichier et simule la
// correspondance des règles (« source ») comme le fait Vercel, page par page.
//  A. TOUTES les pages .html reçoivent nosniff, Referrer-Policy et Permissions-Policy
//  B. Les pages connectées (app, admin, pos, invite) reçoivent en plus X-Frame-Options: SAMEORIGIN
//  C. canope.html (page de paiement publique, qui peut être affichée dans le site vitrine) n'est PAS bloquée par X-Frame-Options
//  D. Le fichier est du JSON valide, sans autre réglage (pas de redirection ni de réécriture qui changerait les adresses)
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
let ok = 0, total = 0; const fails = [];
const check = (name, cond, detail) => { total++; if (cond) ok++; else fails.push(name + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); };
let cfg; try { cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')); } catch (e) { check('vercel.json valide', false, e.message); cfg = { headers: [] }; }
const headersFor = (url) => {
  const out = {};
  for (const rule of cfg.headers || []) {
    const re = new RegExp('^' + rule.source.replace(/\.(?!\*)/g, '\\.') + '$');
    if (re.test(url)) for (const h of rule.headers) out[h.key.toLowerCase()] = h.value;
  }
  return out;
};
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
check('au moins une page trouvée', pages.length >= 5, pages);
for (const p of pages) {
  const h = headersFor('/' + p);
  check(`${p} : nosniff`, h['x-content-type-options'] === 'nosniff', h['x-content-type-options']);
  check(`${p} : Referrer-Policy`, h['referrer-policy'] === 'strict-origin-when-cross-origin', h['referrer-policy']);
  check(`${p} : Permissions-Policy coupe caméra, micro, localisation`, /camera=\(\)/.test(h['permissions-policy'] || '') && /microphone=\(\)/.test(h['permissions-policy'] || '') && /geolocation=\(\)/.test(h['permissions-policy'] || ''), h['permissions-policy']);
}
for (const p of ['index.html', 'app.html', 'admin.html', 'pos.html', 'invite.html']) check(`${p} : X-Frame-Options SAMEORIGIN`, headersFor('/' + p)['x-frame-options'] === 'SAMEORIGIN', headersFor('/' + p)['x-frame-options']);
// La page de connexion est servie à l'adresse « / » (sans nom de fichier) : c'est celle que le visiteur ouvre en premier
{ const h = headersFor('/');
  check('« / » (page de connexion) : nosniff, Referrer-Policy, Permissions-Policy', h['x-content-type-options'] === 'nosniff' && h['referrer-policy'] === 'strict-origin-when-cross-origin' && /camera=\(\)/.test(h['permissions-policy'] || ''), h);
  check('« / » (page de connexion) : X-Frame-Options SAMEORIGIN', h['x-frame-options'] === 'SAMEORIGIN', h['x-frame-options']); }
check('canope.html : pas de X-Frame-Options', !('x-frame-options' in headersFor('/canope.html')), headersFor('/canope.html')['x-frame-options']);
check('les scripts (.js) reçoivent nosniff', headersFor('/password-change.js')['x-content-type-options'] === 'nosniff');
check('vercel.json ne contient que « redirects » (seulement /tests → accueil) et « headers »', Object.keys(cfg).sort().join(',') === 'headers,redirects' && cfg.redirects.length === 1 && cfg.redirects[0].source === '/tests/:path*' && cfg.redirects[0].destination === '/', Object.keys(cfg));
console.log(`${fails.length ? '✗' : '✓'} ${ok} / ${total} vérifications réussies`);
fails.forEach((f) => console.log('   ✗', f));
process.exit(ok === total ? 0 : 1);
