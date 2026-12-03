"""API FaceKredi exécutée comme fonction serverless Vercel.

Le backend Python d'origine (http.server + SQLite) est réutilisé tel quel.
Vercel ne fournit pas de disque persistant : la base est donc stockée dans
/tmp, ce qui suffit pour une démonstration mais pas pour de la production.
Pour des données durables, héberger le backend sur un serveur avec disque
persistant (Render, Railway, Fly.io, VPS) et pointer l'application dessus.
"""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'backend'))

# Seul /tmp est inscriptible dans une fonction Vercel.
os.environ.setdefault('DB_PATH', '/tmp/facekredi.db')

from app.db.sqlite import init_db  # noqa: E402
from server import Handler as handler  # noqa: E402

init_db()
