# LAREQUOI — Déclaration et suivi des publications

Application web du laboratoire LAREQUOI (UVSQ / Université Paris-Saclay) pour **déclarer, suivre et valoriser** les publications et communications de ses membres. Les notices vivent dans une bibliothèque **Zotero** ; le site les lit, les complète et prépare leur dépôt dans **HAL**.

- Site statique (HTML / JavaScript sans framework ni étape de build) hébergé sur **Netlify**, avec des **fonctions serveur** (Node 22) dans `netlify/functions`.
- Aucune base de données : Zotero pour les notices, **Netlify Blobs** pour quelques données propres au site (liste des chercheurs, journal, sauvegardes, publications écartées).
- La branche `main` est la production : chaque `git push` sur `main` déclenche un déploiement (il n'y a pas de `netlify.toml`, le dossier publié est la racine du dépôt).

## Sommaire

1. [Ce que fait le site](#ce-que-fait-le-site)
2. [Pages](#pages)
3. [Architecture](#architecture)
4. [Données](#données)
5. [Installation et configuration](#installation-et-configuration)
6. [Développement et tests](#développement-et-tests)
7. [Fonctionnalités détaillées](#fonctionnalités-détaillées)
8. [Sécurité et vie privée](#sécurité-et-vie-privée)
9. [Exploitation et maintenance](#exploitation-et-maintenance)
10. [Crédits et licences](#crédits-et-licences)

## Ce que fait le site

| Pour qui | Quoi |
|---|---|
| Les chercheurs (sans connexion) | Déclarer une publication ou une communication, importer un lot de notices (CV collé, CSV, BibTeX, identifiants HAL), générer leur CV, consulter leur fiche et le suivi HAL / Communication, vérifier la qualité des notices avant dépôt, explorer les collaborations (internes et externes) |
| L'administration du laboratoire (connexion) | Marquer les demandes HAL / Communication comme traitées, repérer les publications absentes de Zotero, gérer la liste des chercheurs, compléter les champs manquants des notices, consulter le journal des actions, télécharger les sauvegardes |

Le formulaire de déclaration reste **volontairement libre d'accès** (pas de compte à créer) ; des garde-fous limitent les abus (voir [Sécurité](#sécurité-et-vie-privée)).

## Pages

| Page | Rôle | Accès |
|---|---|---|
| `index.html` | Accueil : intention du site et accès aux fonctionnalités | libre |
| `publication.html` | Déclarer une publication (livre, chapitre, article), avec DOI Crossref, détection de doublons, aide au dépôt (politique de l'éditeur) | libre |
| `conference.html` | Déclarer une communication (champs X2HAL), estimation carbone du déplacement | libre |
| `import.html` | Import par lot : liste de publications collée d'un CV, CSV, BibTeX, identifiants HAL | libre |
| `cv.html` | Générer le CV d'un chercheur, en français ou en anglais : publications classées par type, thèses dirigées (theses.fr), nom écrit d'une seule façon, traductions regroupées, style du laboratoire ou APA, textes gardés par personne dans le navigateur ; PDF et Word | libre |
| `suivi.html`, `chercheur.html` | Suivi HAL et Communication, classement FNEGE, carte des communications, fiche par chercheur | libre (données publiques) |
| `collaborations.html` | Réseau des collaborations internes et liste des collaborateurs externes | libre |
| `theses.html` | Thèses dirigées par les membres du laboratoire ou rattachées au LAREQUOI (theses.fr), filtres, chiffres, export CSV | libre (données publiques) |
| `presse.html` | Chercheurs par sujet, pour les journalistes : thèmes recopiés des fiches officielles (`assets/presse-core.js`, relevé du 28/12/2026), six formats acceptés par défaut (politique du laboratoire). Les changements faits dans `admin-presse.html` s'y ajoutent, contact presse unique. Non référencée par les moteurs de recherche | libre |
| `aide.html` | Aide pour les chercheurs : quatre pas à pas et questions fréquentes. Pas d’onglet dans le menu : liens sur l’accueil, dans les formulaires (vers le pas à pas voulu) et au bas de chaque page. À relire quand un formulaire change | libre |
| `actualites.html` | Posts LinkedIn du laboratoire choisis dans l’Admin ; chacun n’est chargé depuis LinkedIn qu’après un clic. Ils apparaissent aussi en bloc sur la page Presse, trois par page. Lien sur l’accueil et dans le plan du site | libre |
| `plan.html` | Plan du site : la liste de toutes les pages, lien au bas de chaque page (second moyen de naviguer demandé par le RGAA). À compléter quand une page est ajoutée | libre |
| `controle.html` | Contrôle qualité des notices avant dépôt HAL | libre |
| `admin.html` | Marquer les demandes « traitées », sauvegardes | connexion |
| `admin-hal.html` | Publications des chercheurs (HAL, ou OpenAlex via l'ORCID) absentes de Zotero : propositions, jamais d'écriture automatique | connexion |
| `admin-chercheurs.html` | Gestion de la liste des chercheurs | connexion |
| `admin-presse.html` | Page Presse : thèmes, formats refusés, retrait d'une personne | connexion |
| `admin-linkedin.html` | Ajouter (lien + titre) ou retirer les posts de la page Actualités | connexion |
| `admin-corrections.html` | Corrections proposées : compléter ISSN, langue, DOI, volume, numéro, pages, prénoms abrégés, et les communications (lieu, réponses HAL), avec validation et annulation | connexion |
| `admin-attente.html` | Envois à valider (salle d’attente) : accepter, corriger, refuser, et interrupteur | connexion |
| `admin-restaurer.html` | Comparer une sauvegarde à Zotero (supprimées, modifiées, ajoutées), récupérer les notices supprimées, remettre d'anciennes valeurs (avec annulation) | connexion |
| `admin-journal.html` | Journal des actions du back-office, export CSV | connexion |
| `mentions-legales.html`, `confidentialite.html`, `accessibilite.html` | Pages légales ; la page Confidentialité reste à faire valider par le DPO | libre |
| `auth.html`, `404.html` | Activation d'un compte invité (Netlify Identity), page d'erreur | libre |

« Connexion » = compte Netlify Identity (sur invitation) **dont l'adresse figure dans `ADMIN_EMAILS`** ; la règle est la même pour toutes les pages et fonctions d'administration. Les pages d'administration sont servies en `no-store` et `noindex` (voir `_headers`).

## Architecture

```
navigateur ──► pages HTML + assets/*.js        (calculs purs côté client : collaborations, DDRS, axes, carbone…)
     │
     ├──────► Crossref, OpenAlex               (préremplissage par DOI : appel direct depuis le navigateur)
     │
     └──────► /.netlify/functions/*            (Node 22, CommonJS ; tâches *-auto en ESM)
                  ├─► Zotero API   (lecture / écriture des notices)
                  ├─► HAL, OpenAlex, Open Policy Finder, Mir@bel (lecture)
                  └─► Netlify Blobs (journal, sauvegardes, chercheurs, publications écartées, budget d'écriture)
```

### Dossiers et fichiers

| Chemin | Contenu |
|---|---|
| `*.html` | Les pages (style et script propres à chaque page, plus les fichiers communs ci-dessous) |
| `assets/site.css`, `assets/page.css`, `assets/site.js` | Style et comportements communs (bandeau, menu, pied de page) |
| `assets/connexion.js` | Fenêtre de connexion Netlify Identity : en français, utilisable au clavier |
| `assets/auteurs.js` | Longues listes d’auteurs (Suivi, Admin) : bouton « +N auteurs » |
| `assets/fonts/`, `assets/fonts.css`, `assets/vendor/` | Polices, Chart.js, docx et PDF.js hébergés localement : aucun CDN sur les pages publiques (le back-office charge le module de connexion depuis `identity.netlify.com`) |
| `assets/*-core.js` | Logique pure, testable hors navigateur : `collab-core` (reconnaissance des signatures, collaborations, externes), `reseau-core` (disposition du schéma des collaborations), `ddrs-core` (thème DDRS), `axes-core` (axes de recherche), `carbon-core` (estimation carbone), `fnege-core` (classement FNEGE), `revues-core` (écritures d'une même revue, rapprochement avec Mir@bel ; partagé avec la fonction `revues-mirabel`), `hal-todo-core`, `carte-core` (pays des communications, d’après le lieu saisi) |
| `assets/chart-alt.js` | Alternative textuelle des graphiques (nom accessible et tableau des valeurs) |
| `assets/app.js`, `conference.js`, `import.js`, `cv.js`, `import-parse.js`, `cv-parse.js` | Scripts des formulaires et pages |
| `assets/carbon-villes.json`, `assets/fnege.json`, `assets/monde.json` | Données (villes GeoNames, classement FNEGE, fond de la carte des communications d’après Natural Earth, domaine public) |
| `chercheurs.js` | Liste de secours des chercheurs (remplacée à l'exécution, voir plus bas) |
| `assets/saisie.js` | Formulaires Publication et Conférence : le navigateur demande confirmation avant de quitter une saisie commencée (sans effet sur iPhone, où Safari ignore cette demande) |
| `hal-status.js`, `controle-qualite.js`, `depot-aide.js`, `hal-bibtex.js` | Modules partagés : statut HAL des notices, contrôle qualité, aide au dépôt, export BibTeX pour X2HAL (règles : doc.hal.science/x2hal ; domaine `shs` par défaut ; X2HAL n'a pas de champ d'affiliation, elle se choisit à l'écran ; une direction d'ouvrage part avec ses directeurs comme auteurs, seule forme possible, et la fenêtre d'export demande de leur donner ensuite le rôle « Éditeur scientifique ») |
| `assets/limites.js` | Longueurs acceptées pour chaque champ d'une notice, communes aux formulaires, à l'import et au serveur : au-delà, un message, jamais de coupure |
| `netlify/functions/` | Fonctions serveur (tableau ci-dessous) |
| `netlify/functions/lib/` | Bibliothèques communes : `guard.js` (anti-abus, réponses JSON, origine), `auth.js` (authentification, `ADMIN_EMAILS`), `journal.js`, `blobstore.js`, `backup-health.js` (état de la sauvegarde), `budget.js` (budget d'écriture), `zotero-item.js` (construction des notices, `sanitizeExtra`), `zotero-create.js` (création sans doublon : clé fixée d'avance), `zotero-all.js` (lecture paginée, durée limitée), `dlab.js` (bloc `[DLAB]`), `tex.js` (lignes `tex.…`), `chercheurs.js` + `chercheurs-seed.json` |
| `tests/` | Tests automatisés (`npm test`) et parcours complets dans un navigateur (`python3 tests/tout.py`) : voir `tests/LISEZMOI.md` |
| `CLAUDE.md` | Méthode de travail et pièges connus, pour reprendre le projet dans une nouvelle discussion |
| `_headers`, `_redirects`, `robots.txt` | En-têtes de sécurité et de cache, redirections, robots |

### Fonctions serveur

| Fonction | Accès | Rôle |
|---|---|---|
| `zotero-create-item` | libre, garde-fous | Crée une notice (publication ou communication) : directe pour un administrateur connecté, en salle d’attente pour les autres si elle est allumée |
| `zotero-import-items` | libre, garde-fous | Import par lot (20 notices au plus) : direct pour un administrateur connecté, en salle d’attente pour les autres si elle est allumée |
| `check-doublon` | libre | Cherche des notices ressemblantes avant création, dans Zotero et dans la salle d’attente |
| `public-suivi` | libre | Notices en JSON pour Suivi, Collaborations, CV, Contrôle (sans exposer la clé Zotero) |
| `revues-mirabel` | libre | Revues d'après l'API Mir@bel (éditeur, ISSN, accès), gardées 7 jours |
| `hal-check`, `hal-notices` | libre | Lecture de l'API publique de HAL (déjà déposé ? aperçu pour l'import) |
| `sherpa-check` | libre | Politique de l'éditeur (Open Policy Finder) |
| `lectures` | libre | Lignes de CV mal lues, signalées depuis la page Import |
| `admin-lectures` | connexion | Lecture et effacement de ces lignes (bas de la page Journal) |
| `livres` | libre | Livres d'un CV : catalogues de la BnF et du Sudoc (SRU), 8 par demande |
| `suggestions` | libre | Compléments proposés par la page Import pour des notices existantes ; gardés dans Blobs (`suggestions`), jamais écrits dans Zotero |
| `theses` | libre | Thèses du laboratoire d'après theses.fr (par IdRef des directeurs, et par rattachement au LAREQUOI), dernière bonne liste gardée dans Blobs (`theses`). Si elle manque ou date, le navigateur du visiteur interroge theses.fr directement : leurs serveurs répondent mal à ceux de Netlify |
| `chercheurs-js` | libre | Sert `/chercheurs.js` (voir `_redirects`) |
| `admin-items`, `admin-update-status` | connexion | Liste des demandes, marquage « traité » |
| `admin-hal-author`, `admin-openalex-author`, `admin-hal-ignored` | connexion | Publications à examiner (HAL, OpenAlex ; IdRef est interrogé par le navigateur) et mémoire des écartées (une à une, ou 25 par envoi). La sélection cochée passe à la page Import par le navigateur (`larequoi.selection`), jamais par l'adresse |
| `admin-chercheurs` | connexion | Gestion de la liste des chercheurs |
| `presse` | libre | Réglages de la page Presse ; en panne, la page n'affiche pas la liste plutôt que d'ignorer un refus |
| `admin-presse` | connexion | Modification d'une fiche de la page Presse (Blobs `presse`, un enregistrement par personne) |
| `linkedin`, `admin-linkedin` | libre, connexion | Liste des posts choisis (Blobs `linkedin`, un enregistrement par post) |
| `admin-corrections` | connexion | Remplit des champs vides (et complète les prénoms abrégés), 20 notices au plus par envoi, et annule un lot |
| `admin-attente` | connexion | Salle d’attente : liste, acceptation (10 notices au plus par demande, ajoutées à Zotero), refus, remise en attente, envoi d’essai, interrupteur |
| `attente-etat` | libre | La salle d’attente est-elle allumée ? (annonce aux visiteurs) |
| `admin-journal`, `admin-backup` | connexion | Journal ; sauvegarde complète téléchargeable |
| `admin-restore` | connexion | Bibliothèque actuelle (corbeille comprise) pour la comparaison ; récupération de notices supprimées ; remise d'anciennes valeurs et annulation |
| `backup-auto.mjs` | planifiée | Sauvegarde quotidienne |
| `theses-auto.mjs` | planifiée | Renouvelle chaque nuit la liste des thèses (theses.fr), cinq essais entre 3 h et 7 h UTC |

## Données

### Zotero

Types de notices gérés : `journalArticle`, `book`, `bookSection`, `conferencePaper`. Les écritures utilisent `If-Unmodified-Since-Version` : un conflit renvoie une erreur 409 et la page recharge la liste.

Le champ **Extra** de Zotero porte, en plus du texte libre :

- une ligne `Declarant:` (nom du déclarant, choisi dans la liste ou saisi librement ; **aucune adresse e-mail n'est enregistrée** ; non exposée par la page Suivi) ;
- un bloc `[DLAB]…[/DLAB]` géré par `lib/dlab.js` : demandes (`hal_create`, `comms_publish`), traitement (`hal_done`, `comms_done`, dates), `hal_id`, `comms_link`, `axes`, `ddrs`, et les lignes `carbon_*` pour les communications. Le serveur ne touche qu'aux lignes concernées et conserve le reste tel quel ; `sanitizeExtra` valide ce qui arrive du navigateur.

**Deux périodes dans une seule base** (`assets/periode-core.js`, année limite `START` = 2024) : « Évaluation » (depuis 2024, notices sans date comprises) et « Archives » (avant). C'est l'année de publication qui décide, rien n'est écrit dans Zotero. Le Suivi montre tout ; Contrôle et Corrections s'ouvrent sur « Évaluation ». Pour une archive, le contrôle ne signale que titre, auteurs, type et doublons, et une absence de HAL est constatée (`abs`) sans dépôt demandé ni export X2HAL. Collecte : `admin-hal.html`, période « Archives », notices de la collection HAL du laboratoire cochées d'avance, 200 par envoi.

### Netlify Blobs

| Magasin | Contenu | Conservation |
|---|---|---|
| `journal` | Journal des actions du back-office | illimitée |
| `restaurations` | Remises en état depuis une sauvegarde : valeurs avant et après, pour l'annulation | sans limite |
| `backups` | Sauvegardes automatiques `zotero-AAAA-MM-JJ.json.gz` | 30 dernières, plus les 5 dernières bonnes copies et la plus fournie |
| `chercheurs` | Versions de la liste des chercheurs | 30 dernières |
| `presse` | Réglages de la page Presse, un enregistrement par chercheur (`f/<fiche>`) | illimitée |
| `corrections` | Lots de corrections faites depuis `admin-corrections.html` (valeurs posées, résultat, annulation) | tous |
| `attente` | Notices envoyées sans connexion, en attente d’un administrateur (une par enregistrement, avec le nom du déclarant) | jusqu’à la décision ; notices refusées : 30 jours |
| `write-budget` | Compteurs horaires d'écriture (anti-abus, aucune donnée personnelle) | illimitée (pas de purge) |
| `hal-ignored` | Publications écartées, avec l'adresse de l'administrateur, la date et le motif : mémoire de la page « Publications à examiner » (clé `i/<identifiant>`) | illimitée |

Dans ce mode de fonctions, une écriture peut mettre jusqu'à environ une minute à être visible en lecture. Chaque donnée est donc un enregistrement distinct : on ne lit jamais « puis réécrit » un fichier partagé.

## Installation et configuration

### Variables d'environnement (Netlify)

| Variable | Rôle |
|---|---|
| `ZOTERO_API_KEY`, `ZOTERO_LIBRARY_TYPE`, `ZOTERO_LIBRARY_ID` | accès à la bibliothèque Zotero |
| `HAL_COLLECTION` | collection HAL du laboratoire |
| `OPF_API_KEY` | clé Open Policy Finder (ex-Sherpa Romeo) ; l'ancien nom `SHERPA_API_KEY` est accepté |
| `ADMIN_EMAILS` | **obligatoire** : adresses autorisées sur le back-office, séparées par des virgules. Sans elle, le back-office est fermé à tout le monde |
| `OPF_API_URL` | facultative : autre adresse de l'API Open Policy Finder (tests) |
| `OPENALEX_API_KEY` | facultative : clé OpenAlex (quota plus large) pour la recherche par ORCID de l'Admin ; si elle est absente ou refusée, la recherche se fait sans clé |
| `OPENALEX_MAILTO` | facultative : adresse de contact transmise à OpenAlex (accès « poli ») |

`URL` et `DEPLOY_PRIME_URL`, lues par `lib/auth.js`, sont fournies par Netlify.

**Ne jamais enregistrer ces valeurs dans le dépôt.**

### Mise en place sur Netlify

1. Relier le dépôt GitHub à un projet Netlify (branche de production `main`, aucune commande de build, dossier publié = racine).
2. Renseigner les variables ci-dessus.
3. Activer **Netlify Identity** et vérifier « Invite only » (Project configuration → Identity → Registration preferences) ; inviter les administrateurs.
4. Garder la bibliothèque Zotero en **privée** : seules les fonctions y accèdent, avec la clé serveur.
5. Ouvrir `admin-chercheurs.html`, se connecter et cliquer sur « Initialiser à partir de la liste actuelle ».

## Développement et tests

```bash
npm install     # une seule dépendance : @netlify/blobs
npm test        # node --test tests/*.test.js
```

Les tests couvrent les fonctions pures et les fonctions serveur avec des données simulées (Blobs et authentification simulés) : jamais de requête vers le vrai Zotero, HAL, OpenAlex ou Crossref. Fichiers : `garde-fous`, `dlab` / `dlab-lecteur`, `sauvegarde`, `chercheurs`, `variantes`, `homonymes`, `externes`, `ddrs`, `carbone`, `entetes`, `lot1` (champ Extra, reprise sur erreur Zotero, identité administrateur), `saisies` (longueurs, dates, import, alerte de sauvegarde), `pannes` (service muet : ni fausse réponse gardée, ni message technique montré au public), `revues` (Mir@bel, traductions probables ; extraits réels de l'API dans `tests/donnees`), `corrections` et `corrections-crossref` (champs vides seulement, conflits, annulation, concordance des DOI), `cv` (présentations courantes des références), `docx` et `pdf` (lecture des fichiers), `attente` (salle d’attente), `theses` (réponses de theses.fr, noms des doctorants et jurys remplacés), `grande-bibliotheque` (3 000 notices, lecture par morceaux, durée limitée), `exactitude` (titres HAL en plusieurs langues, fusions, fichiers abîmés, rang FNEGE), `syntaxe` (scripts, liens internes, listes de secours).

GitHub lance ces tests à chaque envoi (`.github/workflows/tests.yml`). Un échec est signalé sur GitHub mais **n'empêche pas** Netlify de publier : lancer `npm test` avant de pousser reste nécessaire.

Pour essayer le site en local, servir le dossier avec n'importe quel serveur statique ; les fonctions demandent l'environnement Netlify (CLI Netlify, `netlify dev`) et des variables d'environnement. En pratique, tester avec des données simulées et ne vérifier avec les vrais services qu'après déploiement.

**Pratique de travail conseillée** : prépare, teste, commit en local, puis `git push` vers `main` seulement quand on est prêt à publier ; après le push, vérifier dans Netlify que le déploiement est « Published » et sans message d'erreur.

## Fonctionnalités détaillées

### Reconnaissance des signatures (`assets/collab-core.js`)

Un seul algorithme pour tout le site. Une signature Zotero est comparée à **tous** les chercheurs : nom de famille complet (éventuellement composé) et prénom (complet = sûr, initiale = faible). Une signature qui pourrait désigner deux personnes (par exemple « K. Said ») n'est attribuée à personne et est signalée sur la page Collaborations. Les anciens noms (`variantes`) d'un chercheur lui sont rattachés. Les initiales collées en majuscules (« JP Martin ») et les lettres ł, ø, ß, æ, œ, đ sont reconnues.

Deux notices de même titre comptent pour un seul travail si leurs années se suivent (3 ans d'écart au plus) ; au-delà, elles sont comptées séparément.

### Publications à examiner (`admin-hal.html`)

HAL (identifiant du chercheur), OpenAlex (ORCID) et IdRef sont interrogés ensemble, puis réunis en une seule liste.

- **IdRef** (`assets/idref-core.js`) signale HAL, Cairn, le Sudoc, Érudit, OpenEdition et Persée. Il ne répond pas aux serveurs de Netlify : c'est le navigateur de l'administrateur qui l'interroge, un appel par seconde. Les références sont des phrases, lues selon la base ; pour HAL, la notice est relue dans HAL (`admin-hal-author?ids=`). Seuls comptent les rôles d'auteur, d'éditeur scientifique et de directeur de publication. Thèses, The Conversation et catalogues étrangers sont laissés de côté.
- **Fusion** (`HalTodo.merge`) : même identifiant HAL, même DOI, ou même titre (dans l'une des langues de la notice HAL) avec même type et un an d'écart au plus. Si un titre n'est que le début de l'autre, il faut aussi un auteur commun et pas deux revues différentes. Deux communications de même titre restent distinctes.
- **Déjà dans Zotero ?** (`classify`) : un même titre avec un autre type ou plus d'un an d'écart est classé « À vérifier », pas « déjà dans Zotero » (article tiré d'une communication).
- **Écartées** : une publication écartée le reste, quelle que soit la source qui la ramène.

### Collaborations

Réseau interne (qui publie avec qui) et liste des **collaborateurs externes** (auteurs hors laboratoire, à partir de 2 publications communes, seuil réglable, export CSV neutralisé contre l'injection de formules). Les anciens membres, archivés dans la liste des chercheurs, ne sont jamais comptés comme externes.

**Schéma** : réseau « façon Obsidian » (`assets/reseau-core.js`, disposition calculée dans la page, sans bibliothèque ni hasard). Membres en rouge, auteurs extérieurs (au moins 2 publications communes, 120 au plus) en gris, masquables. Zoom (boutons, deux doigts, Ctrl et molette), déplacement à la souris, détail à côté du schéma. La période « Depuis 2024 » suit la même règle que le Suivi (notices sans date comprises).

**Vitesse** : l'attente vient de Zotero (2 à 5 s), pas du calcul. Pour cette page seulement (`?fields=collab`), Netlify garde la réponse 24 h, la sert aussitôt et la renouvelle en arrière-plan ; la date des données est affichée. Les données sont demandées dès l'ouverture, avant la liste des chercheurs. `public-suivi` lit les deux premières pages de Zotero en même temps.

### Suivi

- **Chargement** : données et vérification HAL demandées dès l'ouverture. À une première visite, une copie datée gardée par Netlify (`?copie=1`) est montrée en attendant ; aux suivantes, celle du navigateur. Les données demandées à Zotero la remplacent toujours ; si rien n'a changé, rien n'est recalculé.
- **Compteurs** : chaque rangée (demandes, HAL, FNEGE) suit tous les filtres sauf le sien.
- **Demandes** : colonnes, compteurs et filtre sont masqués tant qu'aucune publication n'a de demande HAL ou Communication ; ils restent dans l'export CSV.
- **Titre** : lien vers le DOI, sinon vers la notice HAL sûre. Le lien Zotero est dans l'export CSV.

### Notices HAL d’un chercheur (fiche)

`hal-check` (`mode=author`) cherche par idHAL ; à défaut, ou si l’idHAL ne donne rien, par ORCID et IdRef, puis par nom complet et anciens noms (une initiale ne suffit pas). Trouvée par le nom seul, une notice n’est retenue par `chercheur.html` que si elle est dans la collection LAREQUOI, déjà dans Zotero à ce nom, ou cosignée par un membre du laboratoire ; les autres sont montrées à part (« peut-être un homonyme ») et ne sont pas comptées. Les articles, livres et chapitres absents de Zotero s’importent d’un lien (`import.html?hal=…&nom=…`, 20 au plus). Les champs HAL `authORCIDIdExt_s` et `authIdRefIdExt_s` n’ont pas été vérifiés sur la documentation : s’ils ne répondent pas, le nom prend le relais.

### Fichier CSV ou BibTeX (page Import)

Un guillemet (CSV) ou une accolade (BibTeX) qui manque fait avaler les notices suivantes. `assets/import-parse.js` les compte : la page affiche le nombre de notices non lues, et l'entrée fautive n'est pas importable. Plusieurs auteurs lus comme un seul, faute de point-virgule ou de « and », sont signalés à vérifier.

### Coller un CV (page Import)

`assets/cv-parse.js` découpe le texte dans le navigateur : une ligne est une publication si elle commence par des auteurs, suivis d'une année et d'un titre ; le reste (menus, mandats, prix, thèses) est écarté et montré. Chaque publication est ensuite cherchée dans HAL (`hal-check`), puis dans Crossref (une requête par seconde). Seules celles qui sont reconnues, ou relues par la personne, sont cochées ; le texte du CV garde la priorité, la notice trouvée ne remplit que les champs vides et les prénoms abrégés. L'aperçu, les doublons et l'envoi sont ceux de l'import habituel. Chaque notice garde le même repère d'un essai à l'autre : « Réessayer les échecs » ne crée pas de doublon, même si la réponse de Zotero s'est perdue. Les rubriques du CV (« Chapitres », « Communications »…) aident à trouver le type ; les liens DOI ou HAL cachés dans un collage Word ou web sont ajoutés au texte. La relecture en cours est gardée 30 jours dans le navigateur (`larequoi.import.cv`), jamais sur le serveur.

Un CV Word (.docx) peut être chargé ou glissé sur la page : `assets/docx-read.js` le lit dans le navigateur, sans bibliothèque et sans envoi (liens, titres de rubrique, tableaux à colonne « année », suivi des modifications ignoré).

Un CV PDF est lu de la même façon par `assets/pdf-read.js`, avec PDF.js (`assets/vendor/`, chargé seulement pour un PDF, environ 450 Ko). Un PDF n’étant que du texte posé sur une page, les colonnes, lignes et paragraphes sont reconstitués d’après leur position, et les en-têtes et numéros de page retirés. C’est moins sûr que Word : la page invite à comparer le nombre de publications avec le CV. Un document numérisé (images) est refusé.

Quand HAL et Crossref ne trouvent rien, les articles et chapitres sont cherchés dans OpenAlex (sans clé : petit quota par jour et par adresse IP) et les livres dans les catalogues de la BnF et du Sudoc. Une notice presque identique est proposée : « Est-ce celle-ci ? ». Un article n’est jamais proposé pour un livre (les comptes rendus portent souvent le même titre) ; une autre édition l’est, avec son année, sans reprendre son ISBN ni son DOI. Pour une publication déjà dans Zotero, les champs vides que le CV sait remplir partent dans « Corrections proposées » : rien n'est écrit avant la validation d'un administrateur. Le bilan compte les publications déjà présentes, ajoutées ou absentes de HAL, prépare un fichier BibTeX pour X2HAL, et liste ce que Zotero contient au nom du chercheur mais pas son CV. Les renseignements d'un colloque (ville, pays, dates, public, comité, actes) sont repris d'une communication à l'autre. « Mal lue ? » envoie la ligne et sa correction (magasin `lectures`, 200 lignes au plus), à lire en bas de la page Journal.

### Corrections proposées

Les propositions sont calculées dans le navigateur (`assets/revues-core.js` pour les ISSN, `controle-qualite.js` pour la langue, `assets/corrections-core.js` pour les prénoms et Crossref). Crossref est interrogé depuis le navigateur, sur demande, une requête par seconde au plus (limite du service) ; un DOI n'est proposé que si le titre, l'année et le premier auteur concordent. Le lieu et les réponses HAL des communications se saisissent à la main (lignes `tex.x-…` du champ Extra). Le serveur revérifie tout : champs et valeurs autorisés, champ encore vide dans Zotero, version de la notice, sauvegarde de la nuit complète. Le lot est enregistré avant l'écriture. Seule valeur remplacée : un prénom abrégé. L'annulation ne touche un champ que s'il contient encore la valeur posée. L'outil ne supprime et ne fusionne jamais de notice.

### Salle d’attente

Elle s’applique à la page Import et aux formulaires Publication et Conférence, quand l’interrupteur de `admin-attente.html` est allumé. `netlify/functions/lib/attente.js` garde chaque notice telle qu’elle partirait dans Zotero. À l’acceptation, une clé Zotero fixée d'avance pour chaque notice (`lib/zotero-create.js`) empêche de la créer deux fois, même si le stockage montre encore une notice déjà traitée. Dans l’Admin, les doublons (`assets/attente-core.js`) sont signalés et jamais cochés d’avance ; les formulaires et l’import préviennent aussi quand une notice semblable attend déjà, sans donner le nom du déclarant. L’envoi d’essai n’est jamais écrit dans Zotero.

Le serveur seul décide (`gate` dans `lib/attente.js`) : jeton d’administrateur valable → Zotero ; jeton refusé → erreur, et la page demande quoi faire ; pas de jeton → salle d’attente si elle est allumée, Zotero sinon. Interrupteur illisible : salle d’attente. Dans le navigateur, `assets/session.js` reconnaît une connexion faite dans l’Admin et ne charge le module Netlify Identity que dans ce cas : un visiteur n’appelle aucun service de connexion.

### Liste des chercheurs (gestion depuis le back-office)

- **Fonctionnement** : les pages chargent `/chercheurs.js` (variable globale `CHERCHEURS`). Une règle de `_redirects` (`/chercheurs.js  /.netlify/functions/chercheurs-js  200!`, le `!` forçant la règle au-dessus du fichier statique) sert la liste enregistrée depuis `admin-chercheurs.html`, avec un cache d'environ 60 s.
- **Stockage** : magasin Blobs `chercheurs`, une clé par version (`v/<horodatage>-<id>`), 30 versions conservées, toutes affichées et restaurables depuis la page. Chaque enregistrement, initialisation ou restauration est écrit dans le journal. Si une version plus récente existe, l'enregistrement est refusé (conflit). Limite : deux enregistrements à moins d'une minute d'écart peuvent échapper à ce contrôle ; la version remplacée reste dans l'historique.
- **Année d'arrivée** : facultative, saisie fiche par fiche ou collée en liste (`assets/arrivee-core.js`). Réservée aux administrateurs : ni `/chercheurs.js`, ni l'export JSON, ni le dépôt public ne la contiennent. Elle sert d'indice (jamais d'exclusion) sur `admin-hal.html` (« avant l'arrivée », « année d'arrivée ») et à la liste des notices Zotero hors période, en lecture seule, sur `admin-chercheurs.html`.
- **Liste de secours** : `chercheurs.js` (racine) et `netlify/functions/lib/chercheurs-seed.json` servent de point de départ et de repli si le stockage est indisponible. Après des changements importants, exporter la liste en JSON depuis la page et reporter le contenu dans ces deux fichiers.
- **Fiche** : nom complet, IdRef, ORCID (clé de contrôle vérifiée), IdHAL, page HAL, Google Scholar, Cairn, actif / archivé avec année de départ, jusqu'à 5 anciens noms. Seuls des liens `https` vers les domaines attendus sont acceptés.
- **Lien personnel** : « Copier le lien » donne l’adresse de la fiche du chercheur (`chercheur.html?nom=…`), dont les boutons ouvrent les formulaires et l’import avec son nom déjà choisi (`?nom=…`, lu par `assets/session.js`). Le nom reste modifiable et n’est pas retenu par le navigateur. Ce lien n’est pas secret et ne prouve pas l’identité : la salle d’attente protège Zotero.
- **Membres archivés** : toujours reconnus comme membres dans les calculs, mais absents des menus de saisie (publication, conférence, import) et des recherches HAL / OpenAlex ; signalés « (ancien membre) » dans CV et fiche chercheur.

### Estimation carbone du déplacement (formulaire Conférence)

Estimation indicative et facultative, calculée dans le navigateur (`assets/carbon-core.js`), sans appel externe : distance à vol d'oiseau entre Guyancourt et la ville de la manifestation (`assets/carbon-villes.json`, extrait de GeoNames, villes de 30 000 habitants et plus, 10 000 pour la France ; ville inconnue = capitale du pays, signalée), aller-retour, fois un facteur d'émission par passager-kilomètre. Le mode « Je ne sais pas encore » donne une fourchette. Train, voiture et autocar ne sont pas calculés vers une destination hors voie terrestre.

- **Facteurs** (`FACTORS`, g CO2e par passager.km) : avion avec traînées 258 (distance + 95 km, jusqu'à 1 000 km), 187 (jusqu'à 3 500 km), 152 (au-delà) ; train 18 (France, moins de 200 km), 3 (France, 200 km et plus), 16 (trajet mixte France / étranger) ; voiture 233 par véhicule, un véhicule par voyageur ; autocar 33. Sources : « Récapitulatif des choix effectués concernant les facteurs d'émission » de GES 1point5 (juin 2021) et Base Empreinte de l'ADEME telle que reprise par Labos 1point5. La majoration de 20 % de la distance pour la route et le rail est une hypothèse de ce site. **À revérifier une fois par an.**
- **Enregistrement** : lignes `carbon_*` dans le bloc `[DLAB]` (validées par `sanitizeExtra`). Le lieu de départ n'est pas stocké.
- **Régénérer le fichier de villes** : `npm i all-the-cities countries-list` dans un dossier temporaire, puis un script qui garde les villes de 30 000 habitants ou plus (clé : nom normalisé sans accents, latitude et longitude à 2 décimales) et la capitale de chaque pays.

### Revues et Mir@bel

[Mir@bel](https://reseau-mirabel.info/) décrit surtout les revues francophones. Le site l'interroge en lecture seule, sans clé, par la fonction `revues-mirabel` (jamais depuis le navigateur du visiteur).

- **Suivi, « Revues et éditeurs »** : tableau des revues des articles affichés, chargé à la première ouverture. L'accès libre est estimé d'après l'année de parution.
- **Contrôle** : ISSN absent (avec une proposition), erroné ou appartenant à une autre revue ; revue arrêtée avant la parution de l'article.
- L'ISSN fait foi, le nom sert à vérifier avec souplesse (`sameName`). Une revue absente de Mir@bel n'est pas une anomalie. Si Mir@bel ne répond pas, les pages gardent leurs autres informations.

Contrôle signale aussi les **traductions probables** : mêmes auteurs, même revue, même année, titres dans au moins deux langues (français, anglais, espagnol). Le CV réunit ces versions sur une ligne, sauf si leurs DOI diffèrent sans que les pages soient les mêmes.

### Sauvegarde automatique

`netlify/functions/backup-auto.mjs` est une tâche planifiée (tous les jours à 02 h 30 UTC, déploiement de production uniquement). Elle copie toute la bibliothèque Zotero dans Blobs (fichier compressé), garde les 30 plus récentes (et toujours les 5 dernières bonnes copies et la plus fournie, `lib/backup-health.js`) et écrit une ligne dans le journal (réussie ou en échec). Les administrateurs téléchargent les fichiers depuis `admin.html` ; un export manuel complet, compressé de la même façon, y est aussi disponible (4,5 Mo compressés au plus). La lecture de Zotero est retentée jusqu'à 3 fois en cas d'erreur passagère. La durée totale de lecture est limitée (`budget`, 22 s ici) pour que l'échec soit écrit avant la coupure à 30 s. L'Admin affiche une alerte si la sauvegarde de la nuit manque, est incomplète ou contient bien moins de notices que d'habitude (plus de 10 % ; au bout de 7 nuits, le nouveau nombre devient la référence). Les sauvegardes sont dans le même compte Netlify que le site : en télécharger une de temps en temps.

**Restaurer** (`admin-restaurer.html`, règles dans `assets/restore-core.js` et `admin-restore.js`) : la comparaison se fait dans le navigateur, sans rien écrire. La bibliothèque est lue par morceaux de 400 notices (une réponse Netlify est limitée à 6 Mo) ; si elle change pendant la lecture, tout est relu (`RestoreCore.readAll`). Une notice à la corbeille en est sortie telle quelle ; une notice supprimée définitivement est recréée sous la même clé (version 0, donc jamais en double). Aucune notice n'est supprimée. Une notice modifiée peut retrouver ses anciennes valeurs, champ par champ, si personne ne l'a touchée depuis la comparaison (même version) ; les valeurs remplacées sont gardées dans Blobs (`restaurations`) et l'annulation ne touche que les champs restés tels quels. Les fichiers joints (PDF, captures) et le nom des collections ne sont pas dans les sauvegardes.

### Thème DDRS et axes de recherche

Le repérage du thème « développement durable et responsabilité sociétale » (`assets/ddrs-core.js`) et des axes (`assets/axes-core.js`) est une **suggestion** : chaque mot repéré est affiché, avec l'endroit où il l'a été, pour que la personne juge. Les dictionnaires s'éditent en tête de ces fichiers, où les règles sont détaillées.

- **Ce qui est lu** : titre, mots-clés, résumé, titre d'ouvrage, nom de la revue ou du colloque. Le résumé est lu par le serveur (`lib/themes.js`, commun au Suivi et à l'Admin), qui n'envoie au navigateur que les mots repérés (champ `mots`) : environ 1 Ko de plus pour 134 notices.
- **DDRS** : un mot sûr du titre suffit ; un mot ambigu (« environnement », « inclusion »…) doit être confirmé par un autre indice ; le résumé seul ne suffit qu'avec deux mots, dont un précis.
- **Axes** : chaque axe reçoit des points ; le premier est proposé à partir de 6 points, un autre seulement s'il atteint la moitié du score du premier.

## Sécurité et vie privée

- **Authentification** : Netlify Identity (invitation uniquement) ; les fonctions d'administration vérifient le jeton, et `ADMIN_EMAILS` est obligatoire (le service est fermé sans elle). Le module `netlify-identity-widget` est déprécié par Netlify : une migration vers `@netlify/identity` est à prévoir.
- **Formulaires libres** : champ piège (honeypot), jeton, vérification de l'en-tête `Origin`, limitation du débit et plafond d'écriture par heure (approximatif en cas d'envois simultanés ; un administrateur connecté n'y est pas soumis).
- **En-têtes** (`_headers`) : HSTS, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, et une CSP appliquée (`object-src`, `base-uri`, `form-action`, `frame-ancestors`). La CSP complète (`default-src 'self'`…) est encore en mode **Report-Only** parce que les pages utilisent des scripts et styles intégrés (`'unsafe-inline'`) ; la rendre stricte est un chantier à part.
- **Entrées** : tout ce qui est inséré dans une requête vers HAL, OpenAlex, Crossref ou Zotero est validé par un format strict ; les exports CSV neutralisent les formules.
- **Données personnelles** : le site ne stocke aucune adresse e-mail dans Zotero ; le journal conserve l'adresse de l'administrateur qui a agi. Le détail figure dans `confidentialite.html` ; finalité, base légale et durées de conservation restent à définir avec le DPO.
- **Accessibilité** : pages vérifiées avec axe-core en bureau et en mobile, sans débordement à 320 px ; pas encore d'audit RGAA ni de test avec un lecteur d'écran. Mettre à jour la date et les limites dans `accessibilite.html` après tout changement notable.

## Exploitation et maintenance

À faire régulièrement :

- **Chaque année** : revérifier les facteurs d'émission carbone ; mettre à jour `assets/fnege.json` si le classement évolue ; relire les pages légales.
- **Après des changements importants de la liste des chercheurs** : réexporter le JSON et mettre à jour `chercheurs.js` et `chercheurs-seed.json`.
- **Changement de personnel** : donner à une deuxième personne l'accès au dépôt GitHub et au projet Netlify ; mettre à jour `ADMIN_EMAILS` et les invitations Identity.
- **Surveillance** : le journal des actions affiche chaque nuit une ligne « sauvegarde » ; son absence ou un échec signale un problème (l'Admin l'affiche aussi en alerte). Les journaux de fonctions sont consultables dans Netlify.

Points connus, mis de côté volontairement : limiteur de débit réparti entre instances, factorisation du CSS / JS entre pages, retrait de `'unsafe-inline'` dans la CSP, sortie de Netlify Identity. À prévoir aussi : séparation entre test et production, protection renforcée de l'écriture sans connexion.

## Crédits et licences

- Coordonnées des villes : [GeoNames](https://www.geonames.org/), licence CC BY 4.0.
- Facteurs d'émission : GES 1point5, Labos 1point5, ADEME (Base Empreinte).
- Données bibliographiques : API Zotero, HAL, OpenAlex, Crossref, Open Policy Finder (Jisc).
- Thèses : [theses.fr](https://theses.fr/) (Abes), Licence Ouverte 2.0.
- Revues : [Mir@bel](https://reseau-mirabel.info/), Licence Ouverte.
- Bibliothèques hébergées dans `assets/vendor/` : Chart.js 4.4.1, docx 8.5.0, PDF.js 5.4.624 (Mozilla, licence Apache 2.0) ; polices Source Sans 3 et Playfair Display (licence OFL).
- Icônes du menu (`assets/menu-icons.svg`) : [Phosphor Icons](https://phosphoricons.com/), licence MIT.
- Logo : LAREQUOI — Research Center of ISM-IAE, Graduate School of Management, UVSQ.

Tests : `npm test`.
