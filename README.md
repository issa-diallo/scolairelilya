# Mon cap international

Guide interactif d’orientation vers les études de droit international, en français.

**Site public :** https://issa-diallo.github.io/scolairelilya/

## Sur le site

- Conversation d’orientation avec Mistral : niveau actuel et difficultés d’abord, aide concrète et plan de progression, puis comparaison des lycées pour préparer l’entrée en fac. Une question à la fois, sans imposer de formation au départ.
- Fiches des lycées Galilée, Notre-Dame-de-la-Compassion, Ferney / Saint-Genis et Jeanne-d’Arc Gex/Cessy, avec sources, accompagnement concret et questions à poser.
- Parcours universitaire selon les niveaux linguistiques et propositions d’admission.
- Fiches des plans A, B, C et D et option Paris-Saclay. Le plan C3 détaille l’UCLy Annecy : licence seule, DU Common Law et DU franco-suisse ; le guide comporte les conditions et les branches correspondantes.
- Comparaison des cursus et des frais annuels datés, tarifs des lycées privés, calendrier, checklist locale et impression PDF.

Les offres et capacités de référence 2026 doivent être actualisées avant les candidatures. Les deux établissements à Annecy sont distingués : USMB publique (double licence Droit–LEA) et UCLy privée (licence nationale de droit, avec ou sans DU). Pour Jeanne-d’Arc, l’entrée en première 2027 est annoncée à partir de mars 2027, selon les places ; New Horizons et l’accompagnement réellement accessibles restent à confirmer. Les frais sont datés selon les documents sources, pas présentés comme des tarifs 2029. Aucun lycée ou parent n’est désigné d’avance comme la meilleure option.

## Conversation Mistral

Le frontend reste un fichier HTML autonome sur GitHub Pages. L’IA passe par un **Cloudflare Worker protégé**. La clé Mistral se renseigne dans les secrets du Worker, jamais dans le dépôt ou le navigateur.

**Activée le 5 décembre 2026.** Le Worker est déployé à `https://scolairelilya-coach.issa-djehon.workers.dev` et son adresse est renseignée dans `index.html`. Les secrets `MISTRAL_API_KEY` et `FAMILY_ACCESS_CODE` sont enregistrés dans Cloudflare. Une conversation réelle sur un exemple fictif, sa relance et son bilan ont été vérifiés depuis le site public.

Le coach commence par le lycée actuel, puis cherche ce que l’élève comprend et arrive à refaire seule en français et en langues, et qui l’aide lorsqu’elle bloque. Les notes sont des repères, pas une certification de niveau linguistique. Les points intermédiaires relient les besoins connus à une aide et une action concrètes ; le choix de lycée est ensuite comparé selon les apports réellement accessibles. Aucun cursus, notamment Assas–ISIT, n’est choisi à sa place.

Dans **Mon lycée**, saisir le code familial, puis commencer la conversation. La clé API Mistral ne doit jamais être saisie sur le site. **[Configuration et maintenance](worker/README.md)**.

Sans configuration complète, le serveur refuse les conversations. `/health` indique la présence des réglages nécessaires ; il ne valide pas la clé auprès de Mistral. Le serveur a été installé directement dans Cloudflare : un changement de code serveur sur GitHub doit être redéployé séparément.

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

Ces tests utilisent un fournisseur simulé et des serveurs HTTP locaux pour vérifier le refus des redirections. Ils ne consomment aucun crédit Mistral. Une courte conversation réelle complète cette vérification après un changement du modèle ou du contrat de réponse.
