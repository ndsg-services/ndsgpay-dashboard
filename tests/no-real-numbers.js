// Test : aucun VRAI numéro de téléphone du dirigeant dans les pages, les scripts ni les tests, et le dossier tests/ n'est pas publié.
// Constat (test d'intrusion du 12/12) : l'auteur a repris, pour ses essais, les numéros donnés en EXEMPLE dans les pages publiques
// (champ de saisie de la page Canopé, de la caisse, documentation). Les exemples doivent être des numéros fictifs (24177000000, 062 00 00 00).
//  A. Le détecteur reconnaît le numéro sous toutes ses écritures (collé, espaces, points, tirets) et laisse passer les numéros fictifs
//  B. Aucun fichier du site (pages, scripts, tests, documents) ne contient ce numéro
//  C. Le dossier tests/ n'est pas publié : exclu du déploiement (.vercelignore) ET redirigé (vercel.json), les en-têtes de sécurité restent en place
// Les chiffres du numéro ne sont écrits NULLE PART dans ce fichier : le détecteur est assemblé chiffre par chiffre.
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const log = console.log.bind(console);
let total = 0; let ok = 0; const fails = [];
const check = (name, cond, detail) => { total++; if (cond) ok++; else fails.push(name + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); };

const SEP = '[ .\\-]?';
const REAL = new RegExp(('7' + '09' + '4' + '01').split('').join(SEP));   // la fin commune à ses deux numéros (Airtel et Moov)

// ── A. Le détecteur
const sample = (...parts) => parts.join('');
const MUST_MATCH = [
  sample('2417', '4709', '401'), sample('2416', '2709', '401'), sample('062', '709', '401'), sample('62', '709', '401'),
  sample('062 ', '70 ', '94 ', '01'), sample('+241 ', '62 ', '70 ', '94 ', '01'), sample('06.', '27.', '09.', '40.', '1'), sample('06-', '27-', '09-', '401'),
];
const MUST_PASS = ['24177000000', '24162000000', '062 00 00 00', '62 00 00 00', '+241 62 00 00 00', '24162123456', '2026-12-26T17:19:04.622Z', '1234567890123456'];
MUST_MATCH.forEach((s) => check(`reconnu : ${s.replace(/\d/g, '#')}`, REAL.test(s), s.replace(/\d/g, '#')));
MUST_PASS.forEach((s) => check(`laissé passer : ${s}`, !REAL.test(s), s));

// ── B. Les fichiers
const EXT = /\.(js|json|md|html|css|txt|svg|webmanifest)$/;
const SKIP = new Set(['node_modules', '.git', '.vercel']);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (SKIP.has(e.name) ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(ROOT).filter((f) => EXT.test(f) && !/package-lock\.json$/.test(f));
check('le balayage lit bien les pages et les tests (plus de 20 fichiers)', files.length > 20, files.length);
const hits = [];
for (const f of files) fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => { if (REAL.test(line)) hits.push(`${path.relative(ROOT, f)}:${i + 1}`); });
check('aucun fichier ne contient le numéro réel du dirigeant', hits.length === 0, hits.slice(0, 10));

// ── C. Le dossier tests/ n'est pas publié
const read = (p) => (fs.existsSync(path.join(ROOT, p)) ? fs.readFileSync(path.join(ROOT, p), 'utf8') : null);
const ignore = read('.vercelignore');
check('.vercelignore existe et exclut le dossier tests', ignore !== null && ignore.split('\n').map((l) => l.trim()).some((l) => /^\/?tests\/?$/.test(l)), ignore);
let cfg = null; try { cfg = JSON.parse(read('vercel.json')); } catch (e) { /* vérifié plus bas */ }
check('vercel.json est un JSON valide', !!cfg);
const redir = (cfg && cfg.redirects) || [];
check('vercel.json redirige /tests/… vers l\'accueil, avant tout fichier', redir.some((r) => r.source === '/tests/:path*' && r.destination === '/' && r.permanent === false), redir);
check('les en-têtes de sécurité sont toujours en place (nosniff, Referrer-Policy, Permissions-Policy, X-Frame-Options)',
  !!cfg && JSON.stringify(cfg.headers || []).includes('X-Content-Type-Options') && JSON.stringify(cfg.headers || []).includes('Referrer-Policy') && JSON.stringify(cfg.headers || []).includes('Permissions-Policy') && JSON.stringify(cfg.headers || []).includes('X-Frame-Options'));

log(`${ok} / ${total} vérifications réussies`);
if (ok !== total) fails.forEach((f) => log('  ✗ ' + f));
process.exit(ok === total ? 0 : 1);
