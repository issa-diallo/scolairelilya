# Activer la conversation Mistral

Le site public reste sur GitHub Pages. Un petit **Cloudflare Worker** reçoit les messages, vérifie le code familial, puis appelle Mistral avec une clé gardée côté serveur. Aucune base de données n’est nécessaire pour conserver la clé.

**Activation initiale vérifiée le 5 décembre 2026 :** le Worker est déployé à `https://scolairelilya-coach.issa-djehon.workers.dev`, avec les réglages de `wrangler.jsonc`. Son adresse est reliée au site et les deux secrets sont enregistrés dans Cloudflare. Le contrôle `/health` répond `{"configured":true}`. Une courte conversation réelle sur une situation fictive, sa relance et le bilan ont été vérifiés depuis GitHub Pages lors de cette activation.

## Installation actuelle depuis le tableau de bord

Le Worker a été créé et déployé directement dans Cloudflare, sans liaison automatique à GitHub. Le résultat de `npm run build`, `dist/worker.mjs`, a été collé dans le fichier `worker.js` de l’éditeur Cloudflare en mode module ES. Les paramètres suivants ont été enregistrés :

- Variables : `ALLOWED_ORIGIN=https://issa-diallo.github.io` et `MISTRAL_MODEL=mistral-small-latest`.
- Binding Rate limiter : `RATE_LIMITER`, namespace `7042026`, limite `8` par période de `60` secondes.
- Observability : désactivée. Date de compatibilité : `2026-12-05`.

Pour une mise à jour du serveur, reconstruire le bundle, sélectionner la version **Latest** dans **Edit code**, remplacer le contenu de `worker.js`, puis déployer. Un commit GitHub ne met actuellement à jour que le site GitHub Pages. Les étapes ci-dessous décrivent aussi l’option future de déploiement depuis GitHub.

## 1. Déployer le relais depuis Cloudflare

Dans Cloudflare, ouvrir **Workers & Pages**, créer un **Worker** à partir d’un dépôt GitHub et sélectionner `issa-diallo/scolairelilya`.

| Réglage | Valeur |
| --- | --- |
| Nom du Worker | `scolairelilya-coach` |
| Branche de production | `main` |
| Dossier racine / Root directory | `worker` |
| Commande de build | `npm run build` |
| Commande de déploiement | `npx wrangler deploy` |

Lancer le déploiement. Le fichier `wrangler.jsonc` configure l’API, le modèle et la limitation des appels. Le nom choisi dans Cloudflare doit correspondre à celui du fichier de configuration.

Source : [configuration officielle Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

## 2. Renseigner les deux secrets

Ouvrir le Worker, puis **Settings → Runtime variables and secrets → Add variable**. Pour chaque ligne, renseigner **Key**, **Value** et cocher **Secret**. Sélectionner l’environnement **Production**, puis **Add variables and deploy**. Ne pas utiliser les variables de build.

| Nom exact | Contenu à saisir dans Cloudflare uniquement |
| --- | --- |
| `MISTRAL_API_KEY` | La clé du compte Mistral |
| `FAMILY_ACCESS_CODE` | Un code familial long et aléatoire, de 16 à 128 caractères, sans accents ni espace au début ou à la fin |

Enregistrer et déployer. Transmettre uniquement le **code familial** aux personnes autorisées à utiliser l’assistant. Ce code protège l’usage ; la clé Mistral ne doit jamais être fournie à l’élève ni saisie dans GitHub Pages.

Le code familial doit être difficile à deviner : éviter noms, dates de naissance et mots courts. Un gestionnaire de mots de passe peut en générer un de 24 caractères ou plus.

Ne mettre aucun secret dans `index.html`, `wrangler.jsonc`, un commit GitHub, une capture d’écran ou le chat. Les variables de build et les secrets d’exécution sont différents : la clé Mistral appartient aux **secrets d’exécution du Worker**.

Source : [ajouter un secret Cloudflare](https://developers.cloudflare.com/workers/configuration/secrets/).

## 3. Relier le site public

Cloudflare affiche l’adresse HTTPS du Worker. Son chemin `/health` doit afficher `{"configured":true}` ; cela vérifie la présence de la configuration, pas la validité de la clé chez Mistral.

Dans `index.html`, renseigner l’adresse publique à cet emplacement :

```html
<meta name="coach-api-base" content="https://scolairelilya-coach.issa-djehon.workers.dev">
```

La valeur doit être **l’origine HTTPS du Worker, sans chemin**, telle qu’affichée par Cloudflare. Ne jamais mettre une clé ou le code familial dans cette balise. Cette URL n’est pas secrète.

Le commit déclenche le déploiement GitHub Pages. La section **Mon lycée** affichera alors le champ du code familial. Le premier message permettra de vérifier la connexion réelle à Mistral.

## Variante en ligne de commande

Depuis un clone du dépôt, avec Node.js 20 ou plus :

```bash
cd worker
npm install
npm test
npx wrangler login
npm run deploy
npx wrangler secret put MISTRAL_API_KEY
npx wrangler secret put FAMILY_ACCESS_CODE
```

Les commandes `secret put` demandent les valeurs de manière interactive. Ne pas ajouter les valeurs dans la commande ou dans l’historique du terminal. `npm run build` produit `dist/worker.mjs`, qui contient le code et le prompt mais aucun secret.

## Comportement de l’assistant

Le prompt est dans [coach-prompt.mjs](./coach-prompt.mjs). L’objectif est de **comprendre le niveau actuel, les difficultés et l’aide disponible pour proposer un plan de progression et comparer les lycées en vue de la fac**. La première question confirme le lycée actuel : « Tu es toujours au lycée Galilée, à Cergy-Saint-Christophe ? » Après une simple confirmation, l’assistant demande : « En anglais, qu’est-ce qui te met le plus en difficulté aujourd’hui ? » Il ne choisit aucune université par défaut et ne commence pas par les prérequis d’Assas–ISIT. Une formation figurant dans le site ou dans une ancienne réponse du coach ne vaut pas choix exprimé par l’élève.

Les questions portent sur ce que l’élève sait faire seule : anglais, espagnol, français écrit, argumentation et méthode, selon les besoins. Une seule question est posée à la fois, adaptée à la réponse précédente. Une note, une application utilisée ou quelques phrases ne deviennent pas un niveau CECR certifié ; une évaluation rapportée par l’élève reste identifiée comme telle. Le coach peut proposer un exercice écrit court, mais n’en déduit ni maîtrise de l’oral ni certification. Il examine ensuite qui explique, corrige et vérifie l’autonomie réelle. Si aucun soutien ciblé n’est identifié à Galilée, il propose de le vérifier auprès du lycée et aide à organiser un complément familial, associatif ou auprès d’un professeur. Il ne prétend pas qu’aucune aide n’existe. Si l’élève choisit elle-même un cursus, ses critères propres servent à préparer la progression ; ils ne remplacent pas ce diagnostic.

Le serveur demande un **point de préparation au troisième message utilisateur, puis tous les trois messages**, dans l’appel Mistral déjà prévu. Le bouton « Mon point maintenant » en demande un à tout moment après une première réponse. Ce point utilise l’action `checkpoint` et la phase `choix` ; il reste visible dans une carte, et la conversation continue. Il contient :

- **Tes acquis** : capacités connues ou éléments à évaluer.
- **À travailler** : difficulté précise ou point à vérifier, et son utilité pour la suite.
- **Ton aide** : aide réelle, prévue, à chercher ou encore inconnue.
- **Cette semaine** : une action réaliste et vérifiable.
- **Ton lycée** : ce qui peut être organisé sur place ou ce qu’une autre option doit apporter.

Ces indications évaluent la préparation déclarée, pas la probabilité d’admission Parcoursup. Un point inconnu déclenche une vérification, sans empêcher de travailler une difficulté déjà identifiée. Dès que la difficulté et l’aide actuelle sont assez précises, le coach compare une ou deux options pertinentes et explique sous quelles conditions l’une pourrait mieux répondre au besoin. Il compare aussi ce qu’on pourrait organiser sur place. Notre-Dame, Jeanne-d’Arc Gex/Cessy, Ferney et Saint-Genis restent des options possibles, sans avantage familial supposé. Les parcours universitaires sont examinés ensuite selon les envies et la progression à préparer ; aucune fac n’est nécessaire pour produire ce bilan.

Le bouton « Mon bilan complet » demande la synthèse finale imprimable. Une demande explicite de synthèse par cette action prend priorité sur un point automatique. Le contrat JSON envoyé au modèle garde les trois champs `message`, `suggestedReplies`, `phase`. Pour un point intermédiaire, le serveur impose `phase="choix"`, conserve le plafond de conversation de 1500 caractères et ajoute lui-même `checkpoint:true` à la réponse destinée au navigateur. Les demandes de point ne créent pas un appel supplémentaire ; la reprise technique reste limitée à deux tentatives. Le panneau est vidé à l’effacement et à la fermeture de la page, comme le reste de l’échange.

Les mêmes critères s’appliquent à chaque lieu de vie et à chaque personne qui aide. Aucune préférence pour un parent ou un lycée n’est imposée. L’assistant distingue aide confirmée, aide envisagée et information inconnue ; une aide inconnue ne compte pas comme absente. Il tient compte de l’envie de l’élève, des trajets et des conditions d’admission, sans prédire un échec ni une admission en licence.

Cette version utilise les repères du projet, **sans recherche Internet en direct**. Elle ne doit pas inventer des conditions d’admission ou prétendre avoir consulté une source. Les fiches sourcées du site restent disponibles pour les vérifications.

### Jeanne-d’Arc Gex/Cessy et UCLy Annecy

Les connaissances du prompt ont été complétées avec les sources officielles consultées le **5 décembre 2026**. Le contrat JSON, la limite de longueur des réponses et le point intermédiaire tous les trois messages restent inchangés.

**Jeanne-d’Arc** est identifié comme le lycée privé sous contrat situé à **Cessy**, et non à l’adresse du collège de Gex. Le coach connaît les spécialités HGGSP/SES/HLP, l’anglais et l’espagnol, l’absence de chinois dans l’offre annoncée, ainsi que la distinction entre **New Horizons** et le parcours anglophone pour élèves déjà très à l’aise. Il ne garantit ni l’entrée directe en Première dans cette option, ni un nombre d’heures non publié, ni B2 à son issue. Les dispositifs de suivi prévus par le règlement ne sont pas présentés comme une aide individuelle hebdomadaire pour tous. Les inscriptions en Première de septembre 2027 sont annoncées à partir de mars 2027 avec places limitées ; les résultats collectifs 2025 ne deviennent pas une promesse individuelle ou une comparaison de qualité des professeurs.

**UCLy Annecy** est distinguée de la double licence publique **USMB Droit–LEA anglais–espagnol**. Le coach utilise le cursus choisi par l’élève et ses critères propres, sans maintenir Assas–ISIT comme cible imposée :

| Parcours UCLy | Repères publiés à vérifier pour 2029 |
| --- | --- |
| Licence nationale de droit seule, en convention avec l’USMB | 3 ans ; 35 places en 2026. Le seuil B2 et la moyenne d’anglais du DU Common Law ne sont pas appliqués à cette licence seule. |
| Licence + DU Common Law | 15 places en 2026 ; anglais B2 **et** moyenne d’anglais ≥ 15/20 sur les trimestres de Première et les deux premiers trimestres de Terminale. Complément de droit anglais et américain enseigné en anglais pendant les trois ans de licence. |
| Licence + DU international et transfrontalier franco-suisse | 15 places en 2026 ; dossier, motivation, capacité à suivre les cours supplémentaires. Aucun seuil d’anglais B2 explicite identifié dans les conditions consultées. Choix proposé pour un intérêt France–Suisse, sans en faire le repli automatique du DU Common Law. |

Un DU est un diplôme universitaire complémentaire, pas une deuxième licence nationale ou une licence suisse. Aucun prérequis de chinois n’a été identifié pour ces formations. L’anglais est la LV1 et aucune LV2 n’est annoncée ; espagnol et chinois se poursuivent séparément. La poursuite en master se fait sur candidature, avec les conditions de la formation visée ; le DU n’est ni obligatoire pour tous les masters ni une garantie d’admission. L’établissement étant privé payant, le budget doit être confirmé avec un devis actualisé comprenant les éventuels frais du DU.

### Repères budgétaires du coach

Le coach présente des **prix annuels datés**, en séparant scolarité, options ou DU, CVEC dans le supérieur, cantine et dépenses de vie. Il ne demande pas les revenus personnels, ne confond pas mensualité et prix annuel et ne promet pas les tarifs 2029. Les sommes inconnues sont renvoyées vers les fiches budget du site ou un devis de l’établissement.

| Établissement | Année du tarif | Repère annuel et suppléments |
| --- | --- | --- |
| Jeanne-d’Arc, lycée général | 2026–2027 | Scolarité 474 à 2 275 € ; cantine DP4 496 à 1 275 € ; New Horizons en Première/Terminale +145 €. Les éventuels frais d’examen linguistique restent en plus. |
| Notre-Dame-de-la-Compassion à Pontoise, lycée | 2026–2027 | Scolarité 1 654 € ; restauration à la consommation avec carte prépayée. Le forfait de restauration du collège n’est pas appliqué au lycée. |
| UCLy Annecy | **2025–2026**, montant repris par les fiches Parcoursup 2026 | Licence 3 507 à 10 500 € ; supplément DU Common Law ou franco-suisse +780 €. La CVEC et les dépenses de vie sont séparées. Des suppléments DU différents figurent sur d’autres pages UCLy : demander un devis actualisé. |
| Licence publique, dont Nanterre Common Law et les licences du plan D | 2026–2027, barème standard hors cas particuliers | Droits 178 € + CVEC 105 € = **283 €/an**. |
| Double licence publique USMB Annecy ou Grenoble JTA/DAPI | 2026–2027, barème standard hors cas particuliers | Droits 178 € + second droit 118 € + CVEC 105 € = **401 €/an**. Le coût de l’année préparatoire de chinois à Grenoble reste à confirmer. |
| Paris-Saclay, droit + DU langues et civilisations | 2026–2027, repère facultaire à confirmer pour l’option exacte | 178 € + 265 € + 200 € = 643 €, plus CVEC 105 €, soit **748 €/an**. |
| Assas–ISIT, licence | Tarif ISIT publié en 2026 ; CVEC 2026–2027 | ISIT **7 100 €/an** + CVEC 105 €. L’inclusion ou non des droits Assas doit être confirmée ; ne pas présenter un total définitif. |
| Master public | 2026–2027, barème standard hors cas particuliers | Droits 255 € + CVEC 105 € = **360 €/an**. |
| Assas–ISIT, master | 2026–2027 | ISIT 9 800 € + droits Assas 255 € + CVEC 105 € = **10 160 €/an**. |

Les frais de logement, de repas, de transport et de matériel ne sont pas inclus dans ces sommes universitaires. Les exonérations publiques dépendent de la situation ; le coach n’en collecte pas les justificatifs. Le statut de boursier ne rend pas automatiquement l’ISIT gratuit. Aucun de ces repères n’est un devis pour une entrée en licence en 2029 ou en master en 2032.

Sources tarifaires Jeanne-d’Arc : [barème 2026–2027](https://www.jda-gex.org/app/uploads/2026/03/tarifs-jda-2026-2027.pdf), [conditions générales 2026–2027](https://www.jda-gex.org/app/uploads/2026/09/conditions-generales-2026-2027.pdf). [Tarifs Notre-Dame 2026–2027](https://www.ndcompassion.fr/etablissement/tarifications/tarif-2024-2025) : le chemin de la page conserve un ancien millésime, mais le document lié porte bien les tarifs 2026–2027. Les fiches Parcoursup UCLy sont liées ci-dessous.

Sources universitaires : [droits nationaux et CVEC](https://www.service-public.gouv.fr/particuliers/actualites/A17481), [tarifs de la faculté Jean-Monnet de Paris-Saclay](https://www.jm.universite-paris-saclay.fr/admission/tarifs), [licence Droit et études multilingues ISIT](https://www.isit-paris.fr/specialite/licence-droit-et-etudes-multilingues/), [master Assas–ISIT](https://www.assas-universite.fr/fr/master-droit-compare-parcours-droit-etudes-multilingues).

Sources : [spécialités Jeanne-d’Arc](https://www.jda-gex.org/unites-pedagogiques/lycee-polyvalent/projet-pedagogique-educatif/lycee-general/notre-offre-de-formation/), [langues et New Horizons](https://www.jda-gex.org/unites-pedagogiques/lycee-polyvalent/international/ouverture-sur-linternational/), [admissions Jeanne-d’Arc](https://www.jda-gex.org/inscriptions/inscription-lycee-general-lycee-professionnel-3pm/pour-le-lycee-professionnel-et-les-3pm/), [règlement 2026–2027](https://www.jda-gex.org/app/uploads/2026/08/lycee-ri-2026-2027.pdf), [résultats officiels](https://www.plus.transformation.gouv.fr/0010878z-lycee-jeanne-darc), [licence UCLy Annecy](https://dossier.parcoursup.fr/Candidats/public/fiches/afficherFicheFormation?g_ta_cod=32418), [licence + Common Law](https://dossier.parcoursup.fr/Candidats/public/fiches/afficherFicheFormation?g_ta_cod=32419), [conditions du DU Common Law](https://www.ucly.fr/formations/les-formations-de-lucly/toutes-nos-formations/du-common-law/), [licence + DU franco-suisse](https://dossier.parcoursup.fr/Candidats/public/fiches/afficherFicheFormation?g_ta_cod=35926).

## Fiabilité des réponses

Un message principal complet et valide est conservé même si les suggestions de boutons sont mal formées : les suggestions vides, trop longues ou contenant du HTML sont écartées, les doublons sont retirés et trois suggestions au maximum sont affichées. Le message principal n’est jamais tronqué pour le faire passer dans les limites. Il reste contrôlé, avec la phase attendue et l’absence de HTML.

Le relais effectue **deux appels Mistral au maximum par envoi** : un premier appel, puis une seule reprise en cas de réponse incomplète ou invalide, d’erreur réseau, de délai dépassé ou de réponse HTTP 5xx du fournisseur. La reprise conserve la même conversation et demande une réponse plus concise. Les erreurs d’authentification, de paramètres et de quota fournisseur ne sont pas réessayées. Le contrôle d’accès et les deux contrôles de quota entrant sont exécutés avant tout appel et ne sont pas contournés par la reprise.

| Limite | Conversation | Bilan |
| --- | --- | --- |
| Tokens maximum au premier appel | 1 400 | 2 600 |
| Tokens maximum lors de l’unique reprise | 1 600 | 2 800 |
| Durée maximale par tentative, lecture du corps comprise | 25 secondes | 25 secondes |
| Plafond global des tentatives | 55 secondes | 55 secondes |

Ces plafonds de tokens limitent la génération ; le prompt demande des réponses nettement plus courtes. Une reprise peut entraîner un deuxième appel facturé. Le frontend conserve le texte saisi et laisse jusqu’à 65 secondes au relais ; il ne relance pas automatiquement la demande.

Les erreurs retournées sont des codes et textes fixes, sans contenu de conversation, corps de réponse fournisseur, clé ou raisonnement interne :

| Code | HTTP | Signification |
| --- | --- | --- |
| `invalid_reply` | 502 | Réponse encore invalide après l’unique reprise |
| `provider_unavailable` | 502 | Erreur réseau, fournisseur indisponible ou demande technique refusée |
| `provider_auth` | 503 | Connexion Mistral refusée (401 ou 403), sans reprise |
| `provider_rate_limited` | 503 | Limite Mistral atteinte, sans reprise, avec `Retry-After: 60` |
| `timeout` | 504 | Délai des tentatives dépassé |
| `not_configured` | 503 | Configuration du relais incomplète |

Le quota d’accès du site conserve son code distinct `rate_limited` (HTTP 429). Aucune journalisation applicative du contenu n’est ajoutée. Le schéma JSON reste strict sur les champs et types ; les limites de longueur sont explicites dans le prompt et contrôlées côté serveur, sans dépendre de mots-clés JSON Schema dont la prise en charge n’a pas été vérifiée.

## Protections prévues

- Clé Mistral en secret serveur, jamais dans le navigateur ou le dépôt.
- Code familial requis pour chaque appel ; comparaison sur empreintes de longueur fixe.
- Origine du navigateur limitée à `https://issa-diallo.github.io`. Le contrôle d’origine complète le code familial ; il ne le remplace pas.
- Modèle, URL Mistral, prompt et plafond de réponse fixés côté serveur. Le visiteur ne peut pas les choisir dans la requête.
- Limite de 8 requêtes par minute par clé de quota (tentatives par IP et usage familial), appliquée via le binding Cloudflare. En l’absence du binding, les appels payants sont bloqués.
- Corps limité à 32 Kio, au maximum 40 messages, 1 500 caractères par message et 20 000 caractères de contexte. Le client prépare un bilan avant ces limites.
- Réponses courtes, tokens limités, deux tentatives au maximum dans un délai global, et aucun suivi de redirection vers un autre fournisseur.
- Format de réponse imposé à Mistral par un schéma JSON strict, puis validé côté serveur. Les réponses en texte simple ou en blocs de texte sont prises en charge ; les blocs de raisonnement ne sont pas affichés.
- Pas de journalisation applicative des messages, pas de stockage de conversation dans une base de données ou dans le stockage local du navigateur. Les messages sont conservés dans l’onglet pour la durée de l’échange.

**Limite de coût :** le quota natif Cloudflare est approximatif et propre à chaque zone. Il ne constitue pas un plafond financier global. Un code familial divulgué doit être changé, et la consommation doit être suivie dans le compte Mistral. Le tarif dépend du modèle et du volume ; aucune gratuité n’est promise.

Source : [limites de débit Cloudflare](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

## Données et mineurs

Les messages passent par le relais et sont transmis à Mistral. Les paragraphes d’information sur cette transmission et la confidentialité ont été retirés de l’interface à la demande de l’utilisateur ; ils ne sont pas réintroduits par cette mise à jour. Les personnes autorisées utilisent un code familial ; le site ne publie pas leurs réponses. Le prompt demande de ne pas collecter de noms complets, coordonnées ou détails intimes inutiles.

Le bouton « Effacer et quitter » efface l’échange de l’onglet. Il ne supprime pas d’éventuelles données conservées par les fournisseurs. Vérifier les réglages de confidentialité et de réutilisation des données du compte Mistral avant l’usage familial. Ne pas promettre « zéro conservation » sans activation effective du dispositif correspondant chez Mistral.

Références : [confidentialité Mistral](https://legal.mistral.ai/terms/privacy-policy/), [Zero Data Retention](https://docs.mistral.ai/admin/monitor-comply/zero-data-retention), [usage par les mineurs](https://help.mistral.ai/en/articles/347631-can-children-use-mistral-products-and-services).

## Vérification

`npm test` utilise un fournisseur Mistral simulé : authentification, origine, quotas, tailles, rôles, sorties, erreurs et délais sont vérifiés sans clé ni dépense. Les cas de reprise couvrent les sorties tronquées, les erreurs réseau et 5xx, les suggestions facultatives, un `fetch` ignorant l’abandon, un corps de réponse bloqué, une annulation de flux bloquée, le délai global et une réponse qui arrive après son expiration. Un test HTTP local vérifie aussi qu’une redirection n’est pas suivie et que l’en-tête d’authentification n’atteint pas sa destination. La qualité réelle des relances et le bon fonctionnement du modèle se vérifient ensuite avec une courte conversation fictive après publication du Worker.

Le relais utilise `redirect: 'manual'` et refuse toute réponse HTTP hors 2xx. Le mode `redirect: 'error'` n’est pas pris en charge sans drapeau supplémentaire à la date de compatibilité `2026-12-05` : il provoquait un `TypeError` avant l’envoi à Mistral. Source : [gestion des redirections dans Workers](https://developers.cloudflare.com/workers/runtime-apis/request/).

Le contrat de sortie utilise `response_format.type = 'json_schema'`, avec les champs `message`, `suggestedReplies` et `phase`. Pour un bilan, seule la phase `synthese` est acceptée. Source : [sorties structurées Mistral](https://docs.mistral.ai/inference/conversations/structured-output/custom).

Les appels réels utilisent [l’API Chat Completions officielle](https://docs.mistral.ai/api/endpoint/chat). Le modèle par défaut est `mistral-small-latest`, configurable uniquement côté serveur dans `wrangler.jsonc`.
