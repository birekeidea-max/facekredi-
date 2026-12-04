# FaceKredi

Plateforme de microfinance pilotée par reconnaissance faciale et agents IA.

## Tester l'application

- **URL Expo Go (Snack)** : https://snack.expo.dev/@birekeidea/facekredi-mobile
  Ouvrez ce lien sur votre téléphone, puis appuyez sur **Open in Expo Go** (ou
  scannez le QR code affiché dans Snack avec l'application Expo Go).
- **Application web (versions mobile et desktop)** : https://facekredi-sable.vercel.app

> Le projet Snack est l'URL Expo Go à utiliser pour tester la solution mobile.
> La version web est déployée sur la même API et permet une vérification
> immédiate sans installation.

## Stack
- **Backend**: Python 3 stdlib (http.server, sqlite3, urllib) + SQLite
- **Frontend web**: HTML/CSS/JS vanilla, servi par le backend
- **Application mobile**: React Native / Expo (Snack), connectée à la même API
- **Face**: capture caméra, mode local simulé par défaut ou authentification réelle Face++ via `FACE_PROVIDER=facepp` et les clés serveur
- **Agents IA**: 3 agents spécialisés reliés aux données réelles; mode déterministe local par défaut, mode LLM optionnel via `OPENAI_API_KEY`

## Structure
```text
C:\FaceKredi
├── backend/
│   ├── app/
│   │   ├── agents/          # agents IA
│   │   ├── core/            # config, utilitaires
│   │   ├── db/              # sqlite, schéma
│   │   ├── routes/          # handlers API
│   │   └── services/        # métier, face, auth
│   ├── data/                # base SQLite créée au runtime
│   └── server.py            # point d'entrée
├── frontend/
│   ├── assets/
│   ├── css/
│   ├── js/
│   └── index.html
├── snack/
│   ├── App.js               # application Expo / React Native
│   ├── README.md            # configuration de l'API mobile
│   └── .env.example
├── scripts/
│   ├── start.ps1
│   └── stop.ps1
├── .env.example
├── .gitignore
└── README.md
```

## Lancer
### Prérequis
- Python 3.10+ (testé avec Python 3.14)
- Navigateur avec caméra (Chrome recommandé)
- Pour le mobile : Expo Go ou l'aperçu Snack

### Démarrage web
```powershell
cd C:\FaceKredi
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```
Ouvre http://127.0.0.1:8000

### Arrêt
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stop.ps1
```

## Configuration
Copier `.env.example` vers `.env`:
- `OPENAI_API_KEY=` optionnel. Si vide, agents en mode déterministe explicable.
- `OPENAI_MODEL=gpt-4.1-mini` ou modèle compatible.
- `HOST=0.0.0.0` pour accepter les connexions du réseau local (téléphone Expo Go) ; `127.0.0.1` pour un accès local uniquement.
- `PORT=8000`
- `DB_PATH=data/facekredi.db` par défaut (résolu depuis `backend/`, soit `backend/data/facekredi.db`).

### Authentification faciale réelle (Face++)
Pour remplacer la démonstration par une vraie authentification faciale :

```bash
# auto active Face++ dès que les deux clés sont présentes.
FACE_PROVIDER=auto
FACE_API_KEY=votre_api_key
FACE_API_SECRET=votre_api_secret
FACE_API_BASE_URL=https://api-us.faceplusplus.com/facepp/v3
FACE_API_THRESHOLD=75
```

- `FACE_API_KEY` et `FACE_API_SECRET` sont **strictement côté serveur**.
- Ne jamais les mettre dans `EXPO_PUBLIC_*`, dans le frontend ou dans un dépôt public.
- `FACE_PROVIDER=auto` (par défaut) utilise Face++ si les deux clés existent, sinon le mode démonstration.
- `FACE_PROVIDER=facepp` force le mode réel : si les clés manquent, les routes faciales renvoient une erreur explicite.
- `FACE_PROVIDER=local` force la démonstration même si des clés sont présentes.
- `FACE_API_THRESHOLD` est un score de confiance Face++ sur 100 (75 par défaut).
- En mode Face++, l’image capturée est transmise à Face++ pour l’enrôlement ou la recherche. Informez les utilisateurs et recueillez leur consentement.
- L’enrôlement crée automatiquement l’ensemble facial Face++ et associe chaque visage au membre.

Dans `snack/App.js`, la caméra envoie désormais l’image au backend. Le backend choisit automatiquement Face++ si `FACE_PROVIDER=facepp`, sinon il conserve le mode démonstration.

## API principales
- GET /api/health
- GET /api/dashboard
- GET /api/members
- POST /api/members
- DELETE /api/members/{id}
- POST /api/face/enroll
- POST /api/face/identify
- POST /api/transactions/deposit
- POST /api/loans/simulate
- POST /api/loans/request
- POST /api/loans/{id}/approve
- POST /api/loans/{id}/repay
- GET /api/members/{id}/history

## Application mobile
Le code Expo est dans `snack/App.js`. Il utilise le backend comme source de
vérité pour les membres, le tableau de bord, le Face ID, les dépôts, les
simulations, les demandes de prêt, les décisions et les remboursements.

Définir l'URL publique du backend avant le déploiement :

```bash
EXPO_PUBLIC_API_URL=https://facekredi-sable.vercel.app
```

- En local : `EXPO_PUBLIC_API_URL=http://<IP-DU-PC>:8000`
- L'URL ne doit pas finir par `/api` : l'application ajoute elle-même `/api/...`.
- L'adresse API reste côté configuration : elle n'est plus exposée dans l'interface.
- La demande de prêt accepte un montant, un délai, un pourcentage et un total
  à rembourser saisis manuellement ; le total est utilisé tel quel pour le
  remboursement.
- Un membre peut créer lui-même son profil (« Je m'inscris ») avec sa Face ID.
- L'opérateur peut supprimer un membre depuis sa fiche : les données associées
  (épargne, prêts, remboursements, transactions, gabarits faciaux) sont
  supprimées en cascade après confirmation.

Projet Snack : https://snack.expo.dev/@birekeidea/facekredi-mobile

Voir `snack/README.md` pour le détail des routes utilisées.

## Déploiement et Vercel

Le site web et l'API sont déployés ensemble sur Vercel :

- `api/index.py` expose le backend Python comme fonction serverless ;
- `vercel.json` réécrit `/api/:path*` vers cette fonction ;
- le frontend Expo est exporté statiquement et appelle l'API sur la même origine.

Comme Vercel n'a pas de disque persistant, les données sont conservées dans une
base **Turso** (libSQL, compatible SQLite), créée via l'intégration Vercel
« Turso Cloud ». L'intégration injecte automatiquement, côté serveur :

```bash
TURSO_DATABASE_URL=libsql://...
TURSO_AUTH_TOKEN=...
```

Quand ces variables sont absentes (développement local), l'application continue
d'utiliser le fichier SQLite local. Les jetons restent côté serveur et ne sont
jamais exposés au frontend.

- `FACE_API_KEY` et `FACE_API_SECRET` vont dans les variables d'environnement
  du **backend**, jamais dans celles du frontend Vercel ;
- ne jamais préfixer ces secrets par `EXPO_PUBLIC_` ou `VITE_`.

## Notes démo
- Aucun membre n'est créé automatiquement au démarrage. Le bouton
  **Profils démo** crée explicitement des profils via l'API uniquement si la
  base est vide.
- Les données faciales sont des descripteurs numériques simplifiés pour la
  démonstration ; pour la production, utiliser un SDK biométrique certifié.
- La validation finale de crédit reste humaine.
