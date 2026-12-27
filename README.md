# LAREQUOI — Déclaration et suivi des publications

Site statique (HTML/JS) hébergé sur Netlify, avec des fonctions serveur (Node 22, dossier `netlify/functions`) qui lisent et écrivent dans une bibliothèque Zotero. La branche `main` est la production : chaque `git push` déclenche un déploiement.

## Pages

| Page | Rôle | Accès |
|---|---|---|
| `index.html` | Accueil : intention du site, fonctionnalités par profil, fonctionnement, questions fréquentes | libre |
| `publication.html` | Déclarer une publication (livre, chapitre, article) | libre |
| `conference.html` | Déclarer une communication (champs X2HAL) | libre |
| `import.html` | Import par lot CSV / BibTeX / identifiants HAL | libre |
| `cv.html` | Générer un CV d'un chercheur | libre |
| `suivi.html`, `chercheur.html` | Suivi HAL et Communication, fiche par chercheur | libre (données publiques) |
| `collaborations.html` | Réseau des collaborations | libre |
| `controle.html` | Contrôle qualité avant dépôt HAL | libre |
| `admin.html` | Marquer les demandes « traitées », sauvegarde | connexion (Netlify Identity) |
| `admin-hal.html` | Publications des chercheurs (HAL, ou OpenAlex via l'ORCID) absentes de Zotero (proposition, jamais d'écriture automatique) ; mémoire des « écartées » dans Netlify Blobs | connexion (Netlify Identity) |
| `admin-chercheurs.html` | Gestion de la liste des chercheurs : ajout, modification des identifiants (IdRef, ORCID, IdHAL, HAL, Google Scholar, Cairn), anciens noms, archivage des départs, historique des versions et restauration, export JSON | connexion (Netlify Identity), compte autorisé par `ADMIN_EMAILS` |
| `admin-journal.html` | Journal des actions du back-office (qui a traité, écarté, sauvegardé quoi et quand), export CSV ; stocké dans Netlify Blobs, conservation illimitée | connexion (Netlify Identity) |
| `mentions-legales.html`, `confidentialite.html`, `accessibilite.html` | Pages légales (brouillons à valider) | libre |

## Variables d'environnement (Netlify)

| Variable | Rôle |
|---|---|
| `ZOTERO_API_KEY`, `ZOTERO_LIBRARY_TYPE`, `ZOTERO_LIBRARY_ID` | accès à la bibliothèque Zotero |
| `HAL_COLLECTION` | collection HAL du laboratoire |
| `OPF_API_KEY` | clé Open Policy Finder (ex-Sherpa) |
| `ADMIN_EMAILS` | **obligatoire** : adresses autorisées sur le back-office (séparées par des virgules). Sans elle, le back-office est fermé à tout le monde |
| `OPENALEX_MAILTO` | optionnelle : adresse de contact transmise à OpenAlex (accès « poli »). Sans elle, la requête est envoyée sans adresse |

Ne jamais enregistrer ces valeurs dans le dépôt.

## Points d'attention

- Le back-office repose sur Netlify Identity : vérifier « Invite only » (Project configuration → Identity → Registration preferences). Le module `netlify-identity-widget` est déprécié par Netlify ; une migration vers `@netlify/identity` est à prévoir.
- Le champ Extra de Zotero contient le bloc `[DLAB]…[/DLAB]` (demandes, axes, dates de traitement) et la ligne `Declarant:` (nom du déclarant, choisi dans la liste ou saisi librement ; aucune adresse e-mail n'est enregistrée ; non exposé par la page Suivi).
- Les écritures Zotero utilisent `If-Unmodified-Since-Version` : un conflit renvoie une erreur 409 et la page recharge la liste.
- En-têtes de sécurité : voir `_headers`. La politique CSP est en mode « report-only » : vérifier la console du navigateur (page Admin, connexion) avant de passer à `Content-Security-Policy`.
- La page Admin permet de télécharger une sauvegarde JSON de toute la bibliothèque. À faire régulièrement.

## Organisation du code

- `assets/site.css`, `assets/site.js` : style et comportements communs (bandeau, menu, pied de page).
- `assets/fonts*`, `assets/vendor/` : polices et bibliothèques hébergées localement (aucune requête vers un CDN).
- `netlify/functions/lib/` : garde-fous (`guard.js`), authentification (`auth.js`).


## Sauvegarde automatique

`netlify/functions/backup-auto.mjs` est une tâche planifiée Netlify (tous les jours à 02 h 30 UTC, déploiement de production uniquement). Elle copie toute la bibliothèque Zotero dans Netlify Blobs (magasin `backups`, fichier compressé `zotero-AAAA-MM-JJ.json.gz`), garde les 30 plus récentes et écrit une ligne dans le journal des actions (action « backup », réussie ou en échec). Les administrateurs téléchargent les fichiers depuis le back-office (liste « Sauvegardes automatiques »).

## Estimation carbone du déplacement (formulaire Conférence)

Le formulaire propose, à titre indicatif et facultatif, un ordre de grandeur des émissions du déplacement. Le calcul se fait dans le navigateur (`assets/carbon-core.js`), sans appel externe : distance à vol d'oiseau entre Guyancourt et la ville de la manifestation (coordonnées dans `assets/carbon-villes.json`, extrait de GeoNames, licence CC BY 4.0, villes de 30 000 habitants et plus, 10 000 pour la France ; ville inconnue = capitale du pays, signalée), aller-retour, fois un facteur d'émission par passager-kilomètre, avec les choix de GES 1point5 : avion = distance + 95 km ; train, voiture et autocar = distance majorée de 20 % (hypothèse de ce site). Si le mode est « Je ne sais pas encore », une fourchette est affichée entre les modes plausibles.

- **Facteurs** (`FACTORS` dans `assets/carbon-core.js`, g CO2e par passager.km) : avion avec traînées 258 (distance + 95 km jusqu'à 1 000 km), 187 (jusqu'à 3 500 km), 152 (au-delà) ; train 18 (France, moins de 200 km), 3 (France, TGV, 200 km et plus), 16 (trajet mixte France / étranger) ; voiture 233 par véhicule, un véhicule par voyageur ; autocar 33. Sources : « Récapitulatif des choix effectués concernant les facteurs d'émission » de GES 1point5 (juin 2021) pour le train et la règle des 95 km ; Base Empreinte de l'ADEME telle que reprise par Labos 1point5 pour l'avion (avec traînées) et la voiture. GES 1point5 ne précise pas de majoration de distance pour la route ni la voie ferrée : les 20 % sont une hypothèse de ce site. **À revérifier une fois par an.**
- **Enregistrement** : lignes `carbon_mode`, `carbon_km`, `carbon_persons`, `carbon_kg` (et `carbon_kg_max`, `carbon_approx`) dans le bloc `[DLAB]` du champ Extra, validées côté serveur (`sanitizeExtra` : entiers bornés, modes connus). Le lieu de départ n'est pas stocké.
- **Régénérer le fichier de villes** : `npm i all-the-cities countries-list` dans un dossier temporaire, puis un script qui garde les villes de 30 000 habitants ou plus (clé : nom normalisé sans accents, latitude, longitude à 2 décimales) et la capitale de chaque pays.

Tests : `npm test`.


## Liste des chercheurs (gestion depuis le back-office)

- **Fonctionnement** : les pages continuent de charger `/chercheurs.js` (même variable globale `CHERCHEURS`). Une règle de `_redirects` (`/chercheurs.js  /.netlify/functions/chercheurs-js  200!`, le `!` forçant la règle au-dessus du fichier statique) sert la liste enregistrée depuis `admin-chercheurs.html`, avec un cache d'environ 60 s. Un enregistrement est donc visible sur le site en quelques minutes au plus.
- **Stockage** : Netlify Blobs, magasin `chercheurs`, une clé par version (`v/<horodatage>-<id>`), les 30 dernières versions sont conservées. Chaque enregistrement, initialisation ou restauration est écrit dans le journal (action « Liste des chercheurs »). Deux administrateurs ne peuvent pas s'écraser : si la liste a changé entre-temps, l'enregistrement est refusé (conflit) et la page invite à recharger.
- **Liste de secours** : le fichier statique `chercheurs.js` du dépôt et `netlify/functions/lib/chercheurs-seed.json` servent de point de départ (« Initialiser à partir de la liste actuelle ») et de repli si le stockage est indisponible. Après des changements importants, exportez la liste en JSON depuis la page et reportez-la dans ces deux fichiers pour que le repli reste à jour.
- **Fiche** : nom complet, IdRef, ORCID (clé de contrôle vérifiée), IdHAL, page HAL (hal.science), Google Scholar (scholar.google.*), Cairn (cairn.info), statut actif ou archivé avec année de départ, jusqu'à 5 anciens noms (`variantes`). Seuls des liens `https` vers ces domaines sont acceptés.
- **Membres archivés** : ils restent reconnus comme membres du laboratoire dans les calculs (Collaborations, Contrôle, fiche chercheur, CV, Suivi : jamais comptés « externes »), mais n'apparaissent plus dans les menus de saisie (publication, conférence, import) ni dans les recherches HAL / OpenAlex. Les anciens noms servent à reconnaître les signatures d'avant un changement de nom ; une signature qui désigne deux personnes reste attribuée à personne et signalée.
- **Droits** : réservé aux comptes de `ADMIN_EMAILS`. La liste elle-même est publique (comme l'était `chercheurs.js`).
