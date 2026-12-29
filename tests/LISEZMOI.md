# Vérifications du site

| Dossier | Contenu | Lancement |
|---|---|---|
| `tests/*.test.js` | Tests automatiques, lancés par GitHub à chaque envoi | `npm test` |
| `tests/fonctions/` | Vérifications complémentaires des fonctions serveur et des calculs | `python3 tests/tout.py fonctions` |
| `tests/navigateur/` | Parcours dans un vrai navigateur : clics, clavier, accessibilité (axe), mobile, pannes | `python3 tests/tout.py navigateur` |

`python3 tests/tout.py` lance tout (environ 7 minutes). `python3 tests/tout.py import` ne lance que les suites dont le nom contient « import ».

**Rien de réel n'est touché** : Zotero, HAL, OpenAlex, Crossref, Mir@bel, BnF, Sudoc et theses.fr sont simulés. Les CV, notices et personnes de `tests/navigateur/donnees/` sont inventés ; le dépôt est public, il doit le rester. Quelques suites emploient les noms de `chercheurs.js`, déjà publics, avec des publications fictives.

## Installation (une fois)

```
npm install
pip install playwright python-docx
playwright install chromium
```

axe-core s'installe tout seul dans le dossier temporaire. Les captures d'écran vont dans `labo-captures`, au même endroit (variable `SORTIE` pour en changer).

## Quelle suite pour quelle page ?

| Page | Suites |
|---|---|
| Import | `import_cv`, `import_cv_suite` (recherche en parallèle, colloques, « Mal lue ? », comparaison avec Zotero), `import_word`, `import_pdf`, `import_encodage`, `import_fichier_abime` (guillemet ou accolade qui manque), `import_attente` (salle d’attente, connexion expirée) |
| Corrections proposées | `corrections_proposees` |
| Suivi | `suivi_*` (dont `suivi_filtres` : compteurs, fenêtre X2HAL, copie d’attente), `revues_mirabel` |
| Thèses | `theses` |
| Presse | `presse` |
| Aide | `aide` |
| Périodes (évaluation, archives), 1 500 notices | `periode` |
| Admin | `admin*` (dont `admin_attente`, la salle d’attente, `admin_sources`, HAL + OpenAlex + IdRef, `admin_selection`, l’import groupé, `admin_presse`, la page Presse, et `admin_restaurer`, la récupération depuis une sauvegarde), `alerte_sauvegarde`, `liste_sauvegardes` |
| Contrôle, Collaborations, fiche chercheur, CV | `controle`, `collaborations*`, `homonymes`, `cv_page` |
| Communication (formulaire) | `conference_carbone` |
| Formulaires et salle d’attente | `formulaires_attente` |
| « Préremplir », rappel HAL, quitter une saisie, noms du Suivi, « Réessayer » (Contrôle, fiche) | `saisie_et_pannes` |
| Champs trop longs, page d’activation, directions d’ouvrage dans l’export X2HAL | `petits_defauts` |
| Lien personnel d’un chercheur | `lien_chercheur` |
| Notices HAL sur la fiche | `hal_chercheur` |
| « Puis-je déposer le texte intégral ? » sur la fiche | `depot_aide` |
| Menu (toutes les pages) | `menu` |
| Tout le site | `toutes_les_pages`, `accessibilite_generale` |
