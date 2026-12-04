"""API FaceKredi exposée comme fonction serverless Vercel.

Le backend Python d'origine (`http.server`) est réutilisé tel quel. Vercel ne
fournit pas de disque persistant : en production, la base Turso hébergée
(`TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`, injectées par l'intégration Vercel)
est utilisée. Le fichier `/tmp` ne sert que de repli quand ces variables sont
absentes.

Routage : `vercel.json` réécrit `/api/<reste>` vers
`/api/index?__p=<reste>`. Cette fonction reconstitue ensuite le chemin
d'origine avant de le confier au handler du backend.
"""

import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

# Seul /tmp est inscriptible dans une fonction Vercel.
os.environ.setdefault("DB_PATH", "/tmp/facekredi.db")

from app.db.sqlite import init_db  # noqa: E402
from server import Handler  # noqa: E402

init_db()


class handler(Handler):
    """Handler du backend, avec restauration du chemin d'origine."""

    def _restore_path(self):
        parsed = urlparse(self.path)
        params = parse_qs(parsed.query, keep_blank_values=True)
        sub_path = (params.pop("__p", [""]) or [""])[0]
        sub_path = sub_path.strip("/")
        path = "/api" + ("/" + sub_path if sub_path else "")
        query = urlencode(params, doseq=True)
        self.path = path + ("?" + query if query else "")

    def do_OPTIONS(self):
        self._restore_path()
        return super().do_OPTIONS()

    def do_GET(self):
        self._restore_path()
        return super().do_GET()

    def do_POST(self):
        self._restore_path()
        return super().do_POST()

    def do_DELETE(self):
        self._restore_path()
        return super().do_DELETE()
