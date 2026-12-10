# Mettre en production une application intégrant une IA

Guide générique, indépendant du fournisseur de modèle. Version éditable :
[doc Claude](https://claude.ai/artifact/TwCTRHFMKiPQYd1Uyrhp37). English version:
[ai-production-guide.en.md](ai-production-guide.en.md).

## Vue d'ensemble

Mettre une IA en production, c'est surtout construire tout ce qui entoure l'appel au modèle : format d'entrée et de sortie, prompt versionné, garde-fous, cache, résilience, observabilité et évaluations.

```mermaid
flowchart LR
    E1["1. Entrée<br/>normalisée et tronquée,<br/>champs utiles seulement"] --> E2["2. Garde-fous d'entrée<br/>taille, PII masquées,<br/>détection d'injection"]
    E2 --> E3["3. Cache de réponses<br/>clé : prompt@v + modèle<br/>+ tenant + entrée"]
    E3 -- miss --> E4["4. Prompt versionné<br/>système, exemples, RAG,<br/>puis entrée délimitée"]
    E4 --> E5["5. Appel au modèle<br/>modèle épinglé, timeout,<br/>retry, circuit breaker"]
    E5 --> E6["6. Validation du schéma<br/>JSON strict → DTO validé<br/>échec : retry puis fallback"]
    E6 --> E7["7. Contrôles métier<br/>valeurs plausibles, IDs<br/>existants, pas de PII"]
    E7 --> E8["8. Routage<br/>confiance basse ou<br/>needs_human → revue humaine"]
    E8 --> E9["9. Réponse<br/>mise en cache si valide,<br/>échappée à l'affichage"]
    E3 -. hit .-> E9
    style E5 stroke-width:3px
```

Une requête traverse neuf étapes ; un hit de cache saute directement à la réponse, et toute sortie non conforme est rejouée une fois, puis bascule sur un fallback ou une revue humaine. Chaque étape est tracée (version du prompt et du modèle, tokens, coût, latence) ; hors ligne, un jeu d'évaluation en CI bloque tout nouveau prompt sous le seuil.

## 1. Cadrage : cas d'usage, critères de succès, choix du modèle

Un appel LLM en production est une dépendance externe non déterministe : on le traite comme un service tiers peu fiable, pas comme une fonction pure.

- **Cas d'usage précis** : une tâche (classer, extraire, résumer, rédiger), une entrée, une sortie attendue. « Un assistant qui fait tout » ne se teste pas.
- **Critères de succès mesurables** avant d'écrire le prompt : taux d'exactitude cible sur un jeu de test, latence p95 acceptable, coût max par requête, taux de refus toléré.
- **Est-ce vraiment un besoin d'IA ?** Une regex, une règle métier ou un moteur de recherche classique est moins cher, plus rapide et déterministe. L'IA se justifie quand l'entrée est du langage libre ou que les règles sont impossibles à écrire.
- **Choix du modèle** : partir du plus petit modèle qui atteint le seuil sur le jeu d'évaluation. Un modèle plus gros ne se justifie que par une mesure.
- **Humain dans la boucle** : décider dès le départ quelles décisions l'IA prend seule, lesquelles elle propose, lesquelles restent humaines (montant, juridique, irréversible).

## 2. Format de données : entrées et sorties structurées

Le modèle ne doit jamais renvoyer du texte libre que le code parse à la regex : on lui impose un schéma JSON, et on valide ce schéma côté application.

**En entrée**

- Normaliser avant d'envoyer : encodage UTF-8, suppression du HTML inutile, troncature contrôlée (on coupe, on ne laisse pas l'API refuser).
- Délimiter clairement les données utilisateur dans le prompt (balises XML `<document>…</document>`, ou bloc dédié) pour les séparer des instructions.
- Ne transmettre que les champs utiles : moins de tokens, moins de fuite de données.

**En sortie**

- Utiliser le mode *structured output* / *tool use* du fournisseur avec un schéma JSON strict (types, enums, champs requis).
- Désérialiser vers un DTO typé, puis valider (en Symfony : Serializer + Validator sur un DTO `readonly` ; en TypeScript : un schéma Zod).
- Prévoir explicitement les cas « je ne sais pas » : un champ `confidence` ou une valeur d'enum `unknown`, plutôt que de forcer le modèle à inventer.
- Versionner le schéma de sortie : un changement de schéma = une nouvelle version de prompt.

```json
{
  "category": "billing | technical | other",
  "summary": "string, 280 caractères max",
  "confidence": "high | medium | low",
  "needs_human": true
}
```

Un JSON qui ne passe pas la validation = un échec, traité comme une erreur d'API (retry une fois, puis fallback).

## 3. Prompt : un artefact versionné, pas une chaîne en dur

Le prompt est du code : il vit dans le dépôt, il a une version, il passe en revue et il ne part pas en production sans avoir tourné sur le jeu d'évaluation.

**Structure recommandée**, de la partie la plus stable à la plus variable (c'est aussi l'ordre qui maximise le cache, voir section 5) :

1. **Instructions système** : rôle, tâche, contraintes, ton, ce que le modèle ne doit pas faire.
2. **Contexte stable** : règles métier, glossaire, définitions des catégories.
3. **Exemples** (few-shot) : 2 à 5 cas représentatifs, dont au moins un cas limite et un cas « je ne sais pas ».
4. **Contexte dynamique** : documents récupérés (RAG), historique de conversation.
5. **Entrée utilisateur**, délimitée par des balises.

**Gestion**

- Un fichier par prompt (template, YAML ou Markdown), avec un identifiant et une version (`ticket_triage@v3`).
- Variables injectées par un moteur de template qui échappe les délimiteurs : l'entrée utilisateur ne doit pas pouvoir fermer une balise du prompt.
- Chaque réponse loguée porte l'identifiant de version du prompt et du modèle : sans cela, impossible d'expliquer une régression.
- Épingler la version exacte du modèle (pas un alias « latest ») : un changement de modèle se teste comme un changement de prompt.
- Paramètres explicites : `temperature` basse (0 à 0.3) pour l'extraction et la classification, `max_tokens` borné.

## 4. Vérifications : garde-fous et évaluations

On vérifie à deux moments : à chaque requête (garde-fous, en ligne) et avant chaque changement de prompt ou de modèle (évaluations, hors ligne).

**Garde-fous en ligne, à chaque requête**

| Étape | Contrôle | En cas d'échec |
| --- | --- | --- |
| Avant l'appel | Taille de l'entrée, langue, contenu interdit, détection de tentative d'injection, masquage des données perso | Refus explicite à l'utilisateur |
| Après l'appel : format | JSON valide, conforme au schéma, DTO valide | 1 retry, puis fallback |
| Après l'appel : métier | Valeurs cohérentes (montant dans une plage, ID existant en base, catégorie connue) | Escalade humaine |
| Après l'appel : contenu | Pas de données perso ni de secret dans la réponse, pas de contenu toxique | Réponse bloquée, log |
| Confiance | `confidence` faible ou `needs_human` à true | File de revue humaine |

**Évaluations hors ligne, avant chaque déploiement**

- **Jeu d'évaluation** (*golden set*) : 50 à 200 cas réels anonymisés avec la réponse attendue, dont les cas limites et les échecs passés observés en production.
- **Notation** : comparaison exacte quand la sortie est structurée (catégorie, champ extrait) ; *LLM-as-a-judge* avec une grille écrite pour le texte libre, calé sur un échantillon noté à la main.
- **Seuil en CI** : la pipeline échoue si le score passe sous le seuil défini au cadrage, ou baisse par rapport à la version en production.
- **Tests unitaires** : le client LLM est mocké ; on teste le parsing, la validation, les retries et les fallbacks de manière déterministe. Les évals, elles, appellent le vrai modèle.
- **Tests de sécurité** : une série de prompts d'injection connus doit être rejetée ou neutralisée à chaque version.

## 5. Cache : trois niveaux, trois usages

Le cache est le levier le plus rentable sur le coût et la latence, à condition de ne jamais servir une réponse périmée ou celle d'un autre utilisateur.

| Niveau | Ce qui est réutilisé | Clé | Quand l'utiliser | Piège |
| --- | --- | --- | --- | --- |
| Prompt caching (fournisseur) | Le préfixe stable du prompt déjà traité par le modèle | Gérée par l'API sur le préfixe identique | Long prompt système, exemples, documents répétés | Une seule variable placée en tête (date, nom) casse tout le préfixe |
| Cache de réponses exact | La réponse complète | Hash de (version du prompt, modèle, paramètres, entrée normalisée) | Tâches déterministes sur des entrées qui se répètent (classification d'un même document) | Oublier la version du prompt dans la clé : on sert l'ancienne réponse après un déploiement |
| Cache sémantique | La réponse à une question proche | Embedding de l'entrée + seuil de similarité | FAQ, questions fréquentes reformulées | Faux positifs : deux questions proches qui appellent deux réponses différentes |

**Règles**

- Ordonner le prompt du plus stable au plus variable (section 3) pour que le prompt caching s'applique.
- Inclure dans la clé tout ce qui change la réponse : version du prompt, modèle, paramètres, et le périmètre de l'utilisateur (tenant, droits) dès que la réponse dépend de données privées.
- Ne mettre en cache que les réponses qui ont passé les garde-fous.
- TTL aligné sur la fraîcheur des données sources ; invalidation par événement quand la source change (document modifié → purge des entrées liées, via des tags de cache).
- Mesurer le taux de hit : un cache rarement touché ne vaut pas sa complexité.

## 6. Résilience, coûts et latence

L'API du modèle tombera, ralentira et renverra des erreurs 429 : l'application doit rester utilisable dans ces trois cas.

**Résilience**

- **Timeout** explicite sur chaque appel, adapté à la tâche (court en synchrone, long en asynchrone).
- **Retry** avec backoff exponentiel et jitter, uniquement sur les erreurs transitoires (429, 5xx, timeout), jamais sur un 400.
- **Circuit breaker** : après N échecs, on arrête d'appeler pendant un délai et on passe au fallback.
- **Fallback** défini par cas d'usage : modèle secondaire, réponse en cache, règle métier simple, ou dégradation explicite (« suggestion indisponible »).
- **Asynchrone** dès que l'utilisateur n'attend pas la réponse : file de messages, avec retry et file d'échec.
- **Idempotence** : un message rejoué ne doit pas créer deux fois la même action.

**Coûts**

- Estimer le coût par requête (tokens d'entrée + sortie × prix) et le multiplier par le volume attendu avant la mise en production.
- Plafonds : `max_tokens` par appel, quota par utilisateur ou tenant, budget mensuel avec alerte.
- Leviers : prompt caching, plus petit modèle suffisant, API batch pour les traitements différés, contexte RAG réduit aux passages pertinents.

**Latence**

- Streaming de la réponse pour les usages conversationnels : le temps jusqu'au premier token compte plus que le temps total.
- Appels indépendants en parallèle ; pré-calcul hors ligne de ce qui peut l'être (résumés, embeddings).

## 7. Sécurité et conformité

Tout texte qui entre dans le prompt (saisie utilisateur, document, page web, résultat d'outil) peut contenir des instructions : la sécurité repose sur ce que le modèle *peut faire*, pas sur ce qu'on lui demande de ne pas faire.

- **Prompt injection** : délimiter les données non fiables, ne jamais leur donner l'autorité des instructions système, et surtout limiter les conséquences. Le modèle ne décide pas seul d'une action irréversible.
- **Moindre privilège sur les outils** (tool use, agents) : chaque outil exposé vérifie lui-même les droits de l'utilisateur courant, le modèle n'est jamais une source d'autorisation.
- **Sortie non fiable** : la réponse du modèle est échappée avant affichage (XSS), jamais concaténée dans du SQL, une commande shell ou une URL.
- **Données personnelles** : minimiser ce qui est envoyé, pseudonymiser quand c'est possible, vérifier le contrat du fournisseur (rétention, usage pour l'entraînement, région d'hébergement), mettre à jour le registre RGPD et l'information des utilisateurs.
- **Secrets** : clé d'API dans un gestionnaire de secrets, une clé par environnement, rotation planifiée. Jamais dans le prompt ni dans les logs.
- **Logs** : les prompts et réponses logués contiennent des données utilisateur ; ils ont la même politique d'accès et de rétention que les données sources.
- **Cadre réglementaire** : identifier si le cas d'usage relève d'une catégorie à risque de l'AI Act européen et informer l'utilisateur qu'il interagit avec une IA quand c'est requis (non vérifié ici : à valider avec le juriste selon le cas d'usage).

## 8. Observabilité et déploiement progressif

Une IA se dégrade sans erreur 500 : la qualité baisse en silence. Il faut donc mesurer la qualité en production, pas seulement la disponibilité, et exposer chaque nouvelle version à une fraction du trafic d'abord.

**À tracer pour chaque appel**

- Version du prompt, modèle, paramètres, ID de corrélation de la requête métier.
- Tokens d'entrée, de sortie, tokens lus depuis le cache, coût calculé.
- Latence totale et temps jusqu'au premier token.
- Résultat des garde-fous : schéma valide ou non, retry, fallback, escalade humaine.

**Tableaux de bord et alertes**

- Taux d'erreur, de retry, de fallback ; latence p95 ; coût par jour et par tenant.
- Signaux de qualité : retours utilisateurs (pouce haut/bas), taux de correction manuelle des réponses, taux d'escalade.
- Échantillon de production relu régulièrement ; les erreurs trouvées rejoignent le jeu d'évaluation.

**Déploiement d'une nouvelle version (prompt ou modèle)**

Chaque version est derrière un *feature flag* qui permet de revenir à la précédente sans redéployer le code. Prérequis : évaluations en CI au-dessus du seuil.

```mermaid
flowchart LR
    P1["1. Shadow<br/>appel en parallèle,<br/>réponse non montrée"] -- "qualité ≥ prod<br/>sur le même trafic" --> P2["2. Canary<br/>petite part du trafic,<br/>comparée à la prod"]
    P2 -- "erreurs, latence, coût<br/>dans les seuils" --> P3["3. Montée<br/>trafic augmenté<br/>par paliers"]
    P3 -- "retours utilisateurs<br/>stables" --> P4["4. Généralisation<br/>100 % du trafic,<br/>ancienne version prête"]
    P4 -. "rollback : le flag rebascule" .-> P1
```

Une version ne gagne du trafic qu'en franchissant chaque porte ; à toute phase, le flag la retire sans redéploiement.

## 9. Checklist de mise en production

**Cadrage**

- [ ] Critères de succès chiffrés (qualité, latence p95, coût par requête)
- [ ] Décisions réservées à un humain listées
- [ ] Version exacte du modèle épinglée

**Données et prompt**

- [ ] Schéma JSON de sortie strict, désérialisé et validé dans un DTO
- [ ] Cas « je ne sais pas » prévu dans le schéma
- [ ] Prompt versionné dans le dépôt, entrée utilisateur délimitée et échappée

**Vérifications**

- [ ] Garde-fous avant et après l'appel en place
- [ ] Jeu d'évaluation et seuil bloquant en CI
- [ ] Tests unitaires avec client LLM mocké (parsing, retry, fallback)
- [ ] Série de tests d'injection

**Performance et coût**

- [ ] Prompt ordonné pour le prompt caching ; clé de cache de réponses incluant version, modèle et tenant
- [ ] Timeout, retry, circuit breaker, fallback testés en coupant l'API
- [ ] Quotas et alerte de budget configurés

**Sécurité et exploitation**

- [ ] Outils exposés au modèle soumis aux droits de l'utilisateur
- [ ] Sortie échappée avant affichage
- [ ] Clé d'API dans les secrets, absente des logs
- [ ] Registre RGPD et contrat fournisseur vérifiés
- [ ] Traces et tableaux de bord en place, feature flag de rollback testé
