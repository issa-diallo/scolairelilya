# Mon cap international

Guide interactif d’orientation vers les études de droit international, en français.

**Site public :** https://issa-diallo.github.io/scolairelilya/

## Sur le site

- Comparaison de quatre lycées regroupés par lieu de vie : « Chez ta mère » (Galilée et Notre-Dame-de-la-Compassion) et « Chez ton père » (Ferney / Saint-Genis et Jeanne-d’Arc Gex/Cessy). Chaque fiche présente les avantages pour préparer le droit, les inconvénients et points à vérifier, puis un conseil concret de préparation à la licence.
- Estimations de cours particuliers de langues en visio : prix par heure, budgets sur 4 et 30 semaines, totaux pour deux ou trois langues et frais de plateforme explicités.
- Résultats collectifs du bac 2025, frais annuels datés, admissions et sources officielles. Les compétences à préparer sont expliquées : rédaction, analyse, argumentation, langues et autonomie.
- Parcours universitaire selon les niveaux linguistiques et propositions d’admission.
- Fiches des plans A, B, C et D et option Paris-Saclay. Le plan C3 détaille l’UCLy Annecy : licence seule, DU Common Law et DU franco-suisse ; le guide comporte les conditions et les branches correspondantes.
- Comparaison des cursus et des frais annuels datés, tarifs des lycées privés, calendrier, checklist locale et impression PDF.

Les offres et capacités de référence 2026 doivent être actualisées avant les candidatures. Les deux établissements à Annecy sont distingués : USMB publique (double licence Droit–LEA) et UCLy privée (licence nationale de droit, avec ou sans DU). Pour Jeanne-d’Arc, l’entrée en première 2027 est annoncée à partir de mars 2027, selon les places ; New Horizons et l’accompagnement réellement accessibles restent à confirmer. Les frais sont datés selon les documents sources, pas présentés comme des tarifs 2029. Aucun lycée ou parent n’est désigné d’avance comme la meilleure option.

## Comparaison des lycées

La rubrique est ouverte par défaut. Les avantages sont reliés aux compétences utiles en licence de droit, en distinguant l’offre publiée des aides individuelles à confirmer. Les résultats d’un établissement ne sont pas un classement des professeurs et ne prédisent pas l’admission d’une élève. Les coûts, langues, conditions d’accès et temps de trajet restent des critères de décision.

La conclusion relie le choix du lycée et du lieu de vie aux prérequis des licences : accompagnement réel, langues et temps de travail. Elle explique les autres candidatures possibles si le niveau demandé n’est pas atteint, sans garantir une admission ni classer les parents. Les cours privés sont présentés comme une aide possible après évaluation, pas comme une obligation.

Les fourchettes de cours en visio sont des estimations de décembre 2026 à partir d’annonces Superprof (anglais et espagnol 20–35 €/h ; chinois 25–40 €/h), hors abonnement et autres frais, sans aide fiscale déduite. La base annuelle est explicitement de 30 semaines. Les 39 €/mois du Pass Élève et le tarif Acadomia de 47 €/h en première/terminale sont mentionnés avec leurs sources ; les tarifs 2027–2028 restent à confirmer.

La fiche Jeanne-d’Arc comporte une explication visible de New Horizons : option interne d’ouverture anglophone en complément du cursus français, distinction avec la section anglophone, mention du test IELTS et modalités à confirmer. Aucun nombre d’heures actuel, niveau d’entrée ou résultat linguistique n’est inventé.

Le module de conversation IA a été retiré du site public, avec son interface, son script, ses styles et l’adresse du relais. La page n’appelle plus ce service et ne demande plus de code familial. Le grand titre « Ton avenir dans le droit commence ici » a également été supprimé.

Les anciens fichiers `coach.js`, `coach.css`, `coach-shell.html` et `worker/` restent dans le dépôt à titre historique ; ils ne sont ni chargés ni publiés par le site. Leur présence ne signifie pas que la conversation est encore accessible depuis la page.

## Publication

La publication GitHub Pages utilise **GitHub Actions**, via `.github/workflows/pages.yml`. Un commit sur `main` déclenche le déploiement. Dans **Settings → Pages**, conserver **GitHub Actions** comme source.

Le workflow publie uniquement `index.html` et `.nojekyll`. Le site est un fichier HTML autonome ; les onglets, l’organigramme et la checklist fonctionnent sans service de conversation.

## Données

Le site public ne contient ni nom d’élève ni coordonnées familiales. À la demande de la famille, les options de lycée sont regroupées sous « Chez ta mère » et « Chez ton père ». La progression de la checklist reste dans le navigateur. Les lecteurs YouTube se chargent après un clic. Le site ne propose plus d’échange de messages avec une IA.

## Vérification

Vérifier la syntaxe des deux scripts intégrés, les liens d’ancrage, les onglets universitaires et les branches du guide. Les tests de l’ancien serveur dans `worker/` concernent uniquement ce code conservé dans le dépôt ; ils ne sont pas nécessaires au fonctionnement du site actuel.
