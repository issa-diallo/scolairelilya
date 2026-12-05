# Mon cap international

Guide interactif d’orientation vers les études de droit international, en français.

**Site public :** https://issa-diallo.github.io/scolairelilya/

## Sur le site

- Conversation d’orientation avec Mistral : une question à la fois, relances concrètes, compréhension et méthode de travail, aides disponibles et bilan à discuter en famille.
- Fiches des lycées Galilée, Notre-Dame-de-la-Compassion et Ferney / Saint-Genis, avec sources et questions à poser.
- Parcours universitaire selon les niveaux linguistiques et propositions d’admission.
- Fiches des plans A, B, C et D et option Paris-Saclay.
- Comparaison, calendrier, checklist locale et impression PDF.

Les offres et capacités de référence 2026 doivent être actualisées avant les candidatures. Aucun lycée ou parent n’est désigné d’avance comme la meilleure option.

## Activer Mistral

Le frontend reste un fichier HTML autonome sur GitHub Pages. L’IA passe par un **Cloudflare Worker protégé**. La clé Mistral se renseigne dans les secrets du Worker, jamais dans le dépôt ou le navigateur.

**[Lire les étapes d’activation](worker/README.md)** : déployer le Worker, ajouter la clé Mistral et un code familial, puis renseigner l’URL publique du relais dans la balise `coach-api-base` de `index.html`.

Tant que cette URL n’est pas renseignée, l’interface affiche honnêtement que la conversation est en préparation et n’envoie aucun message à Mistral.

Le prompt est dans [worker/coach-prompt.mjs](worker/coach-prompt.mjs). Le relais vérifie l’accès, les quotas, les tailles et les réponses. Les messages sont affichés comme du texte, sans exécuter de HTML.

## Publication

La publication GitHub Pages utilise **GitHub Actions**, via `.github/workflows/pages.yml`. Un commit sur `main` déclenche le déploiement. Dans **Settings → Pages**, conserver **GitHub Actions** comme source.

Le workflow publie uniquement `index.html` et `.nojekyll`. Le code serveur du dossier `worker` se déploie séparément sur Cloudflare. Ses secrets ne passent pas par la compilation GitHub Pages.

## Données

Le site public ne contient ni nom d’élève ni renseignements sur sa famille. La checklist classique reste dans le navigateur. La nouvelle conversation IA est conservée uniquement dans l’onglet par cette application et transmise à Mistral à chaque demande ; les conditions de conservation du fournisseur s’appliquent. L’interface explique cette différence avant l’échange.

Le bouton « Effacer et quitter » efface la conversation de l’onglet. Le bilan ne devient un fichier partagé que si l’utilisatrice choisit de l’imprimer ou de le transmettre.

## Tests

```bash
node --test worker/worker.test.mjs
node worker/build.mjs
```

Ces tests utilisent un fournisseur simulé. Le premier essai réel de Mistral nécessite une clé valide et le relais activé.
