# Test de la page de démo Canopé (`canope.html`)

Charge le VRAI fichier dans JSDOM, avec un faux serveur : saisie du numéro de série, affichage du boîtier, données
hostiles affichées comme du texte, durée / opérateur / numéro, contenu de la demande de paiement (jamais de montant),
attente et résultats (succès, échec, délai dépassé, coupures réseau), reprise après rechargement, espace Canopé.

```
mkdir /tmp/jsdom && cd /tmp/jsdom && npm i jsdom        # une fois, hors du dépôt
cd <ce dépôt>
NODE_PATH=/tmp/jsdom/node_modules node tests/canope-ui.js
```
Sous Windows (cmd) : `set NODE_PATH=C:\temp\jsdom\node_modules` puis `node tests\canope-ui.js`.

Ce test ne remplace pas un essai sur un vrai téléphone avec un vrai paiement.

---

# Test de la caisse (`pos.html`)

`tests/pos-ui.js` charge le VRAI fichier dans JSDOM, avec un faux serveur : clé et permissions (onglet Payout), choix du pays,
de l'opérateur et de la devise à partir de la liste du serveur, liste de secours, dernier choix mémorisé, présélection de
l'opérateur au Gabon, numéro envoyé pour chaque pays (indicatif, zéro national), montants, limites et centimes (USD),
contenu des requêtes, suivi du paiement, historique totalisé par devise, données hostiles affichées comme du texte.

```
NODE_PATH=/tmp/jsdom/node_modules node tests/pos-ui.js
```
Les champs envoyés par le serveur (`GET /api/pos/operators`) sont décrits dans `ndsgpay-backend/src/lib/pos-operators.js` ;
chaque dépôt contrôle ces champs de son côté (« contrat avec la caisse » / « contrat avec le serveur »).

---

# Test du QR code et du panneau « Caisses POS » (`app.html`)

`tests/qr-ui.js` charge le VRAI `app.html` dans JSDOM : le QR d'activation d'une caisse est dessiné **dans la page**
(bibliothèque copiée dans `vendor/`), puis **relu avec un décodeur** : il doit redonner exactement le lien d'activation. Le test
vérifie aussi qu'aucune requête ne part vers un autre site (le lien contient la clé secrète), la fidélité du dessin case par case,
la zone blanche, les cas d'échec (rôle sans droit, clé inactive, réseau coupé, bibliothèque absente) et que les textes venus du
serveur ne sont jamais injectés comme du HTML.

```
cd /tmp/jsdom && npm i jsdom jsqr                       # une fois, hors du dépôt
NODE_PATH=/tmp/jsdom/node_modules node tests/qr-ui.js
```
Sans `jsqr`, seul le contrôle de relecture du QR est ignoré. La provenance de la bibliothèque est dans `vendor/README.md`.

---

# Test du formulaire de retrait et des correspondants disponibles (`app.html`)

`tests/retrait-ui.js` charge le VRAI `app.html` dans JSDOM avec un faux serveur : liste des opérateurs avec payout venue du serveur
(RD Congo en CDF et en USD), regroupée par pays, liste de secours, devise / limites / centimes / indicatif / solde qui suivent
l'opérateur choisi, « Tout retirer » dans la bonne devise, numéro normalisé (indicatif, zéro national), contenu de l'envoi,
messages de refus, et le tableau « Correspondants disponibles » (Clés API) rempli depuis le serveur, avec repli sur le tableau écrit
dans la page. Les textes venus du serveur ne sont jamais injectés comme du HTML.

```
NODE_PATH=/tmp/jsdom/node_modules node tests/retrait-ui.js
```

---

## Page admin : soldes marchands

`tests/admin-ui.js` charge le VRAI `admin.html` dans JSDOM avec une fausse réponse de `/admin/merchants/balances` :
une ligne par opérateur et par devise (« AIRTEL_COD · USD », jamais la clé technique `AIRTEL_COD|USD`), centimes conservés pour l'USD,
montants entiers pour les autres devises, solde négatif en rouge. Lancer l'ancienne page (`ADMIN_HTML=<ancien fichier>`) doit échouer.

```
NODE_PATH=/tmp/jsdom/node_modules node tests/admin-ui.js
```

---

# Test des schémas synoptiques (`docs.html`, `admin.html`, `synoptique.js`)

`tests/schema-ui.js` charge les VRAIS fichiers dans JSDOM : schéma public de `docs.html` (11 blocs, 9 flèches, sans pawaPay ni
détail technique, géométrie propre, cliquable), robustesse de `synoptique.js` (données hostiles affichées comme du texte),
onglet « Schéma » de `admin.html` (chargé depuis `GET /api/admin/schema` avec la clé admin, une seule fois, refus 401/403/500/réseau,
effacé à la déconnexion) et absence de tout texte du schéma interne dans un fichier public.

```
NODE_PATH=/tmp/jsdom/node_modules node tests/schema-ui.js
```
Le contenu du schéma interne vit dans `ndsgpay-backend/src/lib/schema-internal.js` (jamais dans ce dépôt).

---

# Test de la page « Paiement groupé » (`batch-ui.js`)

Charge le VRAI `app.html` et le VRAI `batch-payout.js` dans JSDOM, avec un faux serveur : lecture du CSV (virgule, point-virgule,
guillemets, BOM, colonnes, 100 lignes), contrôle sans envoi, lignes prêtes / en échec, solde, envoi avec identifiant de lot,
reprise d'un lot incomplet, double clic, coupure réseau, refus du serveur, droits (le Lecteur contrôle mais n'envoie rien), données hostiles
affichées comme du texte, aucune mention du prestataire, documentation, anglais (page, menu, messages, changement de langue en direct).

```
NODE_PATH=/tmp/jsdom/node_modules node tests/batch-ui.js
```
Le contrat avec le serveur (`POST /api/pay/payouts/batch` et `/validate`) est décrit dans `ndsgpay-backend/src/controllers/payout-batch.controller.js`.

---

# Test de la réinitialisation du mot de passe (`app.html`, `password-change.js`, `admin-reset.js`, `admin.html`)

`tests/reset-ui.js` charge le VRAI `app.html` dans JSDOM, avec un faux serveur : l'écran « Choisissez un nouveau mot de passe »
(affiché seulement quand le mot de passe est temporaire, rien d'autre ne se charge avant), contrôles avant envoi, envoi et
nouveau jeton, refus du serveur / panne réseau / double validation, reprise après un refus `403 PASSWORD_CHANGE_REQUIRED`,
déconnexion, français / anglais en direct. Côté admin : la section « Accès au dashboard » de la fiche marchand (un bouton par
utilisateur, confirmation, mot de passe affiché une seule fois, copie, masquage, erreurs) et son câblage dans `admin.html`.
Sécurité : textes hostiles affichés comme du texte, aucun mot de passe gardé dans le navigateur.

```
NODE_PATH=/tmp/jsdom/node_modules node tests/reset-ui.js
```
Le serveur correspondant est `ndsgpay-backend/tests/reset-suite.js`. Un seul mutant survit et il est équivalent : retirer la
garde « envoi en cours » de `admin-reset.js` ne change rien, le bouton étant déjà grisé pendant l'appel.

## En-têtes de sécurité (`vercel.json`)

`tests/headers.js` lit `vercel.json` et simule la correspondance des règles page par page : toutes les pages (et les scripts)
reçoivent `nosniff`, `Referrer-Policy` et `Permissions-Policy` (caméra, micro, localisation coupés) ; `app`, `admin`, `pos` et
`invite` reçoivent en plus `X-Frame-Options: SAMEORIGIN` (ainsi que `index.html` et l'adresse « / », la page de connexion) ; `canope.html` (page de paiement publique, possiblement affichée dans
le site vitrine) n'est pas bloquée ; aucun autre réglage dans le fichier. Sept mutants tués.
```
node tests/headers.js
```
La `Content-Security-Policy` n'est pas posée : les pages contiennent du script écrit dans le HTML, il faut un chantier à part.

## Textes piégés dans la page admin (`xss-admin.js`)

L'inscription d'un marchand est publique : un nom de société, un e-mail, un nom de banque… peuvent contenir du code. Ce test charge le
vrai `admin.html` et envoie des données piégées (`<img src=x onerror=…>`) à chaque liste (marchands, fiche marchand, virements,
transactions, journal d'audit, soldes, wallets, webhooks, messages d'erreur). Il vérifie que le texte s'affiche tel quel, qu'aucun élément
piégé n'est créé et que le code ne s'exécute pas. Neuf mutants tués (un `esc()` retiré à la fois, plus `esc()` neutralisé).
```
NODE_PATH=/tmp/jsdom/node_modules node tests/xss-admin.js
```
Règle de la page : tout texte venant de l'API passe par `esc()` avant d'entrer dans du HTML.

## Textes piégés dans la page marchand (`xss-app.js`)

Un employé à droits limités (caissier, Lecteur), une personne invitée ou un appel d'API peut placer du code dans un nom, un e-mail, un numéro
de payeur, une banque ou une devise ; le propriétaire ouvre ensuite sa page. Ce test charge le vrai `app.html` et lui envoie des données
piégées : équipe, invitations, transactions (accueil et liste), historique d'une caisse, virements, relevé, soldes, cartes de l'accueil et
des analyses, panneau retrait. Il vérifie que le texte s'affiche tel quel, qu'aucun élément piégé n'est créé, que le code ne s'exécute pas,
et qu'un texte ne peut pas « sortir » d'un `onclick="f('…')"` (la valeur y est passée en JSON). 44 vérifications ; 17 mutants tués (un `esc()`
retiré à la fois, dont les 7 emplacements de la devise). Pour tester une autre version du fichier : `APP_HTML=/chemin/app.html`.
```
NODE_PATH=/tmp/jsdom/node_modules node tests/xss-app.js
```

## Textes piégés dans les pages publiques (`xss-public.js`)

`invite.html` (lien d'invitation : nom du commerce, rôle, e-mail venus du serveur) et `status.html` (message d'erreur réseau) sont ouvertes
sans connexion. Le test vérifie qu'un texte piégé s'affiche comme texte, qu'un vrai message reste identique (noms et rôle en gras) et que le
jeton du lien est encodé dans la requête. Variables : `INVITE_HTML`, `STATUS_HTML`.
```
NODE_PATH=/tmp/jsdom/node_modules node tests/xss-public.js
```

## Exports CSV et formules Excel (`csv-formules.js`)

Un nom de banque comme `=HYPERLINK("http://…")` ou `+cmd|…` est exécuté comme formule quand l'équipe ouvre l'export dans Excel ou Google
Sheets. Les deux pages ont une fonction `csvCell` : un texte qui commence par `=`, `@`, tabulation, retour chariot, ou par `+` / `-` sans être
un vrai nombre ou numéro, reçoit une apostrophe ; les montants négatifs et les numéros `+241…` restent intacts. Le test vérifie la fonction,
CHAQUE export réel (8) avec des données piégées, et qu'aucun constructeur CSV n'oublie `csvCell`. 44 vérifications ; 14 mutants tués.
Variables : `APP_HTML`, `ADMIN_HTML`.
```
NODE_PATH=/tmp/jsdom/node_modules node tests/csv-formules.js
```

---

# Test de l'écran admin « Transactions » (`admin.html`)

`tests/transactions-ui.js` charge le VRAI fichier dans JSDOM, avec un faux serveur : colonnes dans l'ordre (Date, Marchand, Type,
Montant, Statut, Opérateur, Numéro, ID), date et heure sur deux lignes, montant vert (+) pour un dépôt et rouge (−) pour un
payout, ID court dont le clic copie l'ID complet (presse-papiers, repli, refus), données hostiles affichées comme du texte,
recherche, filtre marchand et export CSV inchangés ; pagination : 50 lignes par page, compteur « 1 à 50 sur 375 » au-dessus et au-dessous,
Précédent / Suivant, retour page 1 à chaque filtre ou chargement, page hors bornes ramenée, avertissement quand la limite de 500
par type est atteinte, export CSV de toutes les lignes.
Erreur d'une transaction : le statut seul dans le tableau ; au survol (ou au clavier, ou au toucher) une bulle montre le code ET le message
complet, avec un bouton « Copier » (« CODE — message ») ; la bulle reste ouverte quand la souris y entre, se ferme à Échap, au clic ailleurs,
au défilement et à chaque nouveau rendu, s'ouvre au-dessus près du bas de l'écran, affiche tout en TEXTE (erreurs hostiles).

```
NODE_PATH=/tmp/jsdom/node_modules node tests/transactions-ui.js
```

---

# Test « aucun vrai numéro, dossier tests non publié »

`tests/no-real-numbers.js` : le test d'intrusion du 12/12 a repris, pour ses essais, les numéros donnés en EXEMPLE dans les pages
publiques (champ de saisie de la page Canopé et de la caisse, documentation). Les exemples doivent donc être des numéros fictifs
(`24177000000`, `062 00 00 00`). Le test reconnaît le numéro réel du dirigeant sous toutes ses écritures (collé, espaces, points, tirets),
vérifie qu'aucune page, aucun script, aucun test ni aucun document ne le contient, et que le dossier `tests/` n'est pas publié sur le site :
exclu du déploiement (`.vercelignore`) ET redirigé vers l'accueil (`vercel.json`), les en-têtes de sécurité restant en place.
Les chiffres du numéro ne sont écrits nulle part dans le fichier de test : le détecteur est assemblé chiffre par chiffre.

```
node tests/no-real-numbers.js
```
