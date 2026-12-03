# FaceKredi — Plateforme Complète de Microfinance (Mobile, Web & Backend)

Plateforme de microfinance pilotée par reconnaissance faciale et agents IA.

## Architecture du dépôt
- `mobile/` : Application React Native / Expo (Android, iOS, Expo Snack et export Web Vercel).
- `backend/` : Serveur API Python 3 (`http.server` + SQLite + reconnaissance faciale + 3 agents IA).
- `frontend/` : Interface web légère connectée à l'API.

## Déploiement
1. **Backend (`backend/`)** : Déployer sur un hébergeur avec disque persistant (Render, Railway, Fly.io ou VPS) avec `python backend/server.py`.
2. **Application Mobile (`mobile/`)** :
   ```bash
   cd mobile
   npm install
   npx expo start
   ```
3. **Web sur Vercel** : Importer ce dépôt sur Vercel (déjà configuré via `vercel.json`) et ajouter `EXPO_PUBLIC_API_URL` dans les variables d'environnement.
