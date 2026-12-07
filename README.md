# MiniJira

Application de gestion de tickets inspirée de Jira, développée pour pratiquer
un workflow d'équipe (issues, branches, pull requests, CI, code review).

## Fonctionnalités

- **Tickets** : titre, description, priorité, personne assignée et statut ; création, modification
  et suppression depuis une popup.
- **Board Kanban** (À faire, En cours, Terminé) : glisser une carte change son statut. Une vue
  **Liste** montre aussi tous les tickets.
- **Projets** : chaque ticket appartient à un projet et a une clé comme `PERSO-12`. Filtre par
  projet sur le board et la liste, gestion des projets, déplacement d'un ticket vers un autre projet.
- **Commentaires** : écrire, modifier et supprimer des commentaires sur un ticket, le plus récent
  en haut.
- **Design « fiches sur le bureau »** : les tickets sont des fiches bristol posées sur un bureau,
  la liste, la popup et les formulaires sont des feuilles de papier, la priorité se repère à sa
  couleur (Haute orange, Moyenne jaune, Basse en contour).
- **Thème clair ou sombre** : le bouton **Options** (engrenage, en haut à droite) permet de choisir
  Automatique (suit le réglage de Windows), Clair ou Sombre. Le choix est retenu par le navigateur.
- **Sauvegarde automatique** dès que des tickets changent, et **restauration** en une commande.
- Tout tourne sur votre ordinateur, sans compte : une seule commande Docker suffit.

## Lancer MiniJira

Seul prérequis : [Docker](https://docs.docker.com/get-docker/) avec Docker Compose (Docker Desktop sous Windows et macOS).

Depuis la racine du dépôt :

```bash
docker compose up -d --build   # construire et démarrer la base, l'API et l'interface
```

Puis ouvrez **http://localhost**. La commande rend la main une fois les images construites ;
`docker compose ps` doit afficher les trois services `healthy` au bout de quelques secondes.

- **Arrêter** : `docker compose stop` (ou `docker compose down` pour supprimer aussi les conteneurs).
  Les tickets sont conservés dans un volume Docker.
- **Redémarrage automatique** : tant que vous ne l'avez pas arrêté, MiniJira se relance tout seul au
  démarrage de Docker Desktop, par exemple après un redémarrage de l'ordinateur.
- **Mettre à jour** : faites d'abord une sauvegarde (`docker compose run --rm backup`), puis
  `git pull` et `docker compose up -d --build`. Les migrations de la base sont appliquées au
  démarrage.
- **Changer de port** si le port 80 est déjà utilisé : créez un fichier `.env` à la racine du dépôt
  contenant `MINIJIRA_PORT=8080`, relancez `docker compose up -d`, puis ouvrez http://localhost:8080.
- **Sauvegarder les tickets** : `docker compose run --rm backup` (voir
  [Sauvegarder et restaurer](#sauvegarder-et-restaurer-les-tickets)).
- **Supprimer toutes les données** : `docker compose down -v`. ⚠️ Cette commande efface **tous les
  tickets**, sans retour possible : faites d'abord une sauvegarde.

L'API reste accessible directement sur http://localhost:8000, avec sa documentation interactive sur
http://localhost:8000/docs.

MiniJira est **réservé à cet ordinateur** : il n'a pas de comptes, donc ses ports (application,
API, base de données) n'acceptent que les connexions locales. Un téléphone ou un autre appareil
du réseau ne peut pas l'ouvrir.

## Sauvegarder et restaurer les tickets

Depuis la racine du dépôt, dans PowerShell comme dans Git Bash (rien à installer) :

```bash
docker compose run --rm backup                     # sauvegarder
docker compose run --rm restore                    # lister les sauvegardes
docker compose run --rm restore backups/<fichier>  # restaurer une sauvegarde
```

- **Sauvegarder** copie toute la base (projets, tickets et commentaires) dans un fichier daté, par
  exemple `backups/minijira-2026-11-25-143000.dump`. Le
  dossier `backups/` est sur votre ordinateur, ignoré par Git : il survit à `docker compose down -v`.
  Si la sauvegarde échoue, un message l'indique et aucun fichier `.dump` n'est créé.
- **Restaurer** remplace tous les tickets actuels par ceux du fichier choisi. Dans l'ordre :
  1. le fichier est vérifié : un fichier invalide est refusé, sans rien modifier ;
  2. la commande demande de taper `oui` pour confirmer ;
  3. l'état actuel est sauvegardé (`…-avant-restauration.dump`), pour pouvoir revenir en arrière ;
  4. le fichier est restauré en tout ou rien : en cas d'erreur, la base reste comme avant ;
  5. les migrations manquantes sont appliquées, si la sauvegarde date d'une version plus ancienne.

Ces commandes démarrent la base si besoin. Pensez à sauvegarder avant une mise à jour ou une
manipulation risquée.

### Sauvegarde automatique

Tant que MiniJira tourne, le service `autobackup` sauvegarde la base tout seul, sans rien lancer :

- au démarrage, puis **dès que des données ont changé** (vérification toutes les 5 minutes) : au
  pire, les 5 dernières minutes de travail ne sont pas encore dans un fichier ;
- une dernière fois à l'arrêt (`docker compose stop` ou `down`), si des changements restent à
  sauvegarder ;
- si rien n'a changé, aucun fichier n'est créé.

Les fichiers se terminent par `-auto.dump` (par exemple `backups/minijira-2026-12-07-143000-auto.dump`)
et se restaurent comme les autres. Pour ne pas remplir le disque, MiniJira garde toutes les
sauvegardes automatiques des dernières 24 heures, puis la dernière de chaque jour pendant 14 jours,
et toujours la plus récente. Les sauvegardes lancées à la main et les `…-avant-restauration.dump`
ne sont jamais supprimées.

Éteindre l'ordinateur ne fait pas perdre de tickets : ils sont écrits sur le disque dès
l'enregistrement. Les sauvegardes servent en cas de fausse manœuvre, de mise à jour ratée ou de
`docker compose down -v`.

Pour voir ce que fait la sauvegarde automatique (fichiers créés, erreurs) :
`docker compose logs autobackup`.

## Stack
- Backend : FastAPI, PostgreSQL, SQLAlchemy, Alembic
- Frontend : React, TypeScript, Vite, servi par nginx dans Docker
- Outillage : Docker Compose, pytest, ruff, Vitest, oxlint, GitHub Actions

Les sections suivantes servent à développer MiniJira.

## Lancer le backend

Deux façons de lancer le backend, au choix :
- **avec Docker** : la base et l'API tournent dans des conteneurs, il n'y a rien d'autre à installer ;
- **avec uv** : seule la base tourne dans Docker, l'API tourne sur la machine avec rechargement automatique
  à chaque modification du code. Pratique pour développer le backend.

Prérequis : [Docker](https://docs.docker.com/get-docker/) avec Docker Compose dans les deux cas,
et [uv](https://docs.astral.sh/uv/getting-started/installation/) pour la deuxième façon (il installe aussi Python 3.12 si besoin).

Dans les deux cas, pour vérifier que l'app répond, ouvrez http://127.0.0.1:8000/health :
la réponse attendue est `{"status":"ok"}`.

### Avec Docker

Depuis la racine du dépôt :

```bash
docker compose up -d --build backend   # construire l'image du backend, puis démarrer la base et l'API
docker compose ps                      # db et backend doivent être "healthy"
docker compose logs backend            # voir les logs de l'API (migrations, requêtes)
```

Les migrations sont appliquées automatiquement au démarrage de l'API. Après une modification du code du
backend, relancez `docker compose up -d --build backend` pour reconstruire l'image.

### Avec uv

**1. Démarrer la base seule**, depuis la racine du dépôt :

```bash
docker compose up -d db        # démarrer uniquement PostgreSQL 17
```

Si le conteneur `backend` tourne déjà, arrêtez-le pour libérer le port 8000 : `docker compose stop backend`.

**2. Configurer, migrer et lancer l'app :**

```bash
cd backend
cp .env.example .env                   # créer la config locale (DATABASE_URL, TEST_DATABASE_URL)
uv sync                                # installer les dépendances
uv run alembic upgrade head            # appliquer les migrations sur la base de dev
uv run uvicorn app.main:app --reload   # lancer l'app sur http://127.0.0.1:8000
```

### La base de données

Le conteneur `db` contient deux bases : `minijira` pour le développement et `minijira_test` pour les tests.
Les données sont conservées dans un volume Docker entre deux redémarrages.

```bash
docker compose down      # arrêter les conteneurs (les données sont conservées)
docker compose down -v   # ⚠️ arrêter les conteneurs et effacer TOUS les tickets
```

> La base `minijira_test` est créée par `docker/postgres/init/01-create-test-db.sql`, qui ne s'exécute
> qu'au premier démarrage, quand le volume est vide. Si elle manque, créez-la sans toucher aux tickets :
> `docker compose exec db createdb -U minijira minijira_test`.

### Tests et lint

Les tests utilisent la base `minijira_test`, jamais `minijira`. Comme ils vident leur base, ils
refusent de démarrer si le nom de la base ne se termine pas par `_test` : ils le vérifient dans
`TEST_DATABASE_URL`, puis demandent à PostgreSQL quelle base est réellement ouverte, avant de
créer ou de supprimer quoi que ce soit.

**Avec Docker** (rien à installer), depuis la racine du dépôt :

```bash
docker compose run --rm backend-tests                   # lancer les tests (démarre la base si besoin)
docker compose run --rm backend-tests ruff check .      # lancer le lint
docker compose run --rm backend-tests pytest -k create  # lancer une partie des tests
```

Le dossier `backend/` est partagé avec le conteneur : une modification du code ou des tests est prise
en compte directement. Après un changement de dépendances (`pyproject.toml`, `uv.lock`), reconstruisez
l'image avec `docker compose --profile test build backend-tests`.

**Avec uv**, depuis `backend/`, PostgreSQL démarré :

```bash
uv run pytest                          # lancer les tests
uv run ruff check .                    # lancer le lint
```

Les tests de sauvegarde ont besoin de `pg_dump`, `pg_restore` et `psql` en version 17, présents dans
l'image Docker de test. Sans eux, ignorez-les avec `uv run pytest -m "not pg_tools"`.

### Créer une migration

Après avoir ajouté ou modifié un modèle SQLAlchemy :

```bash
uv run alembic revision --autogenerate -m "description du changement"
uv run alembic upgrade head
```

Relisez toujours le fichier généré dans `backend/migrations/versions/` avant de l'appliquer.

## Lancer le frontend

Prérequis : [Node.js](https://nodejs.org/) 22 (version indiquée dans `frontend/.nvmrc`), avec npm.

```bash
cd frontend
npm install                            # installer les dépendances
npm run dev                            # lancer le front sur http://localhost:5173
```

Le front appelle l'API sous le préfixe `/api`. En développement, Vite relaie ces appels vers le backend
(`http://127.0.0.1:8000`) en retirant le préfixe : `/api/health` arrive sur `/health`.
Le backend doit donc être lancé à côté. Pour vérifier, ouvrez http://localhost:5173/api/health :
la réponse attendue est `{"status":"ok"}`.

### Tests, lint et build

```bash
npm test                               # lancer les tests (Vitest)
npm run lint                           # lancer le lint (oxlint, échoue aussi sur les avertissements)
npm run build                          # vérifier les types TypeScript et construire le front dans dist/
```

## Statut
✅ Sprints 1 à 6 terminés : tickets, board Kanban, projets, commentaires, puis nouveau design
« fiches sur le bureau » et choix du thème clair / sombre. Prochain sprint à définir.