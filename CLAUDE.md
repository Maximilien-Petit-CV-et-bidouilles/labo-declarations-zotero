# Reprendre ce projet

Site du laboratoire LAREQUOI : déclaration, suivi et contrôle des publications, à partir d'une bibliothèque Zotero. HTML et JavaScript sans framework, fonctions Netlify (Node 22). **Lire `README.md` d'abord** : il décrit les pages, les fonctions et les choix techniques.

## Méthode de travail

1. Le responsable du site n'est pas développeur. Répondre en français, court, sans jargon ; il lit souvent sur téléphone.
2. Proposer, attendre son choix (« applique 1 et 3 »), puis coder. Pas d'amélioration annexe sans son accord.
3. Tester avec des données simulées seulement. Ne jamais appeler les vrais services depuis l'espace de travail, ni écrire dans Zotero.
4. Enregistrer (`git commit`) et résumer. **Ne publier que lorsqu'il écrit « pousse »** : `main` est le site en ligne.
5. Après publication, vérifier les tests GitHub (`gh run list --limit 1`) et la mise en ligne Netlify (projet `test-larequoi` : aucun message d'erreur, bon numéro de version), puis le dire.
6. Reconnaître ses erreurs simplement, et dire ce qui n'a pas pu être vérifié (vrais services, vrai téléphone, vrai lecteur d'écran).

## Règles à ne pas enfreindre

- **Dépôt public** : ni clé, ni mot de passe, ni vrai CV. Noms inventés dans les tests. Ne jamais demander une clé dans une discussion : il la saisit lui-même dans Netlify.
- **Pages légales** (confidentialité, mentions légales, accessibilité) : ses mots exacts, aucun ajout sans accord explicite.
- Le formulaire de déclaration et la page Import restent sans connexion.
- Une notice existante de Zotero n'est modifiée qu'après validation d'un administrateur.
- Textes à l'écran : espaces insécables et apostrophes typographiques françaises.

## Vérifier avant d'annoncer que c'est prêt

- `npm test`, puis `python3 tests/tout.py` (voir `tests/LISEZMOI.md`). Ajouter un test pour chaque défaut corrigé.
- Regarder la page modifiée à 1280, 375 et 320 pixels de large.

## Pièges déjà rencontrés

- Une fonction `.mjs` (tâche planifiée) doit importer `@netlify/blobs` directement, sinon Netlify ne l'embarque pas et la tâche échoue la nuit sans le montrer.
- theses.fr et idref.fr laissent sans réponse les serveurs de Netlify : c'est le navigateur du visiteur qui les interroge (`assets/theses-core.js`, `assets/idref-core.js`).
- Crossref : une recherche à la fois, une par seconde. OpenAlex sans clé : petit quota par jour et par adresse IP.
- Viser moins de 10 secondes pour une fonction Netlify, et moins de 30 pour une tâche planifiée (au-delà, elle peut être coupée).
- Le cache de Netlify n'est pas une sauvegarde : ce qui doit durer va dans Blobs.
- Lecture des CV (`assets/cv-parse.js`) : comparer le nombre de publications lues avant et après toute retouche.
