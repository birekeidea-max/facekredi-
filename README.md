# FaceKredi — Microfinance, reconnaissance faciale et agents IA

Application Expo (web + mobile) connectée à une API Python, avec
authentification faciale configurable via Face++.

## Architecture du dépôt

- `App.js`, `index.js`, `app.json`, `package.json` : application Expo.
  `npx expo export -p web` produit le site statique dans `dist/`.
- `api/index.py` : point d'entrée serverless Vercel qui réutilise le backend
  Python existant. `vercel.json` réécrit `/api/<reste>` vers
  `/api?__p=<reste>` ; la fonction reconstitue le chemin d'origine.
- `backend/` : serveur Python (`http.server`), base SQLite, agents IA et
  adaptateur Face++.
- `vercel.json` : build Expo + sortie `dist` + fonction `/api/*`.

## Déploiement Vercel

Le projet est prêt à être importé sur Vercel :

1. Importer `birekeidea-max/facekredi-` sur Vercel.
2. Laisser les réglages de `vercel.json` :
   - Build Command : `npm install && npx expo export -p web`
   - Output Directory : `dist`
3. Déployer. Le site et l'API `/api/*` sont servis sur le même domaine.

### Variables d'environnement (optionnelles)

- `EXPO_PUBLIC_API_URL` : uniquement si l'API est hébergée sur un autre
  domaine. Par défaut, l'application web utilise `/api` sur son propre domaine.
- `FACE_PROVIDER`, `FACE_API_KEY`, `FACE_API_SECRET`, `FACE_API_THRESHOLD` :
  **côté serveur uniquement**, pour activer Face++ (voir plus bas).
- Ne jamais préfixer les secrets par `EXPO_PUBLIC_` : ils seraient exposés dans
  le bundle web.

### Base de données hébergée (Turso)

Vercel ne fournit pas de disque persistant : la base SQLite locale (`/tmp`)
serait réinitialisée à chaque redéploiement. Le projet utilise donc **Turso**
(base libSQL compatible SQLite) pour conserver en ligne les membres, les
scans faciaux, l'épargne et les prêts.

- L'intégration Vercel « Turso Cloud » crée automatiquement
  `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN` (Production + Preview).
- Quand ces variables sont présentes, `backend/app/db/turso.py` prend le relais
  et toutes les requêtes passent par l'API SQL-over-HTTP de Turso.
- Sans ces variables (développement local), l'application utilise le fichier
  SQLite habituel : aucun changement de comportement.
- Les jetons restent **côté serveur** et ne sont jamais exposés au frontend.

L'historique des identifications est stocké dans la table `face_events` et
affiché dans l'activité récente et le compteur « Scans faciaux ».

## Authentification faciale Face++

Dans les variables d'environnement du serveur (Vercel ou hébergeur) :

```bash
FACE_PROVIDER=auto
FACE_API_KEY=votre_api_key
FACE_API_SECRET=votre_api_secret
FACE_API_THRESHOLD=75
```

- `auto` active Face++ dès que les deux clés sont présentes, sinon le mode
  démonstration local est conservé.
- `facepp` force le mode réel et échoue explicitement si les clés manquent.
- `local` force la démonstration.
- Les captures sont envoyées au backend puis à Face++ en mode réel : prévoir
  l'information et le consentement des utilisateurs.

## Développement local

Backend :

```powershell
cd C:\FaceKredi
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

Application Expo :

```bash
npm install
npm run web
```

L'application mobile peut aussi être testée dans Expo Go / Snack avec le même
`App.js`. En développement, elle détecte automatiquement l'IP du PC pour
joindre le backend sur le port `8000`.

## Routes API principales

- `GET /api/health`
- `GET /api/dashboard`
- `GET /api/members`, `GET /api/members/{id}/history`
- `POST /api/members`
- `POST /api/face/enroll`, `POST /api/face/identify`
- `POST /api/transactions/deposit`
- `POST /api/loans/simulate`, `POST /api/loans/request`
- `POST /api/loans/{id}/approve`, `POST /api/loans/{id}/repay`

Aucun membre n'est créé automatiquement au démarrage.
