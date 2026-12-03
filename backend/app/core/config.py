import os
from pathlib import Path

def load_env(path='.env'):
    p = Path(path)
    if not p.exists():
        return
    for line in p.read_text(encoding='utf-8').splitlines():
        line=line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        k,v=line.split('=',1)
        os.environ.setdefault(k.strip(), v.strip())

load_env()

BASE_DIR = Path(__file__).resolve().parents[2]
HOST = os.getenv('HOST','0.0.0.0')
PORT = int(os.getenv('PORT','8000'))
DB_PATH = os.getenv('DB_PATH','data/facekredi.db')
if not os.path.isabs(DB_PATH):
    DB_PATH = str(BASE_DIR / DB_PATH)
OPENAI_API_KEY = os.getenv('OPENAI_API_KEY','').strip()
OPENAI_MODEL = os.getenv('OPENAI_MODEL','gpt-4.1-mini')
OPENAI_BASE_URL = os.getenv('OPENAI_BASE_URL','https://api.openai.com/v1').rstrip('/')
FACE_MATCH_THRESHOLD = float(os.getenv('FACE_MATCH_THRESHOLD','0.82'))
FACE_AMBIGUITY_MARGIN = float(os.getenv('FACE_AMBIGUITY_MARGIN','0.03'))
APP_ENV = os.getenv('APP_ENV','demo')

# Authentification faciale réelle.
# provider: auto (Face++ si les clés existent, sinon local),
# local (démo) ou facepp (Face++ / Megvii obligatoire).
FACE_PROVIDER = os.getenv('FACE_PROVIDER','auto').strip().lower()
FACE_API_KEY = os.getenv('FACE_API_KEY','').strip()
FACE_API_SECRET = os.getenv('FACE_API_SECRET','').strip()
if FACE_PROVIDER in ('', 'auto'):
    FACE_PROVIDER = 'facepp' if (FACE_API_KEY and FACE_API_SECRET) else 'local'
FACE_API_BASE_URL = os.getenv(
    'FACE_API_BASE_URL',
    'https://api-us.faceplusplus.com/facepp/v3',
).rstrip('/')
FACE_API_TIMEOUT = int(os.getenv('FACE_API_TIMEOUT','20'))
FACE_API_THRESHOLD = float(os.getenv('FACE_API_THRESHOLD','75'))
FACE_API_FACESET_OUTER_ID = os.getenv('FACE_API_FACESET_OUTER_ID','facekredi_members').strip()

# Base de données hébergée (Turso / libSQL).
# Renseignée automatiquement par l'intégration Vercel. Quand ces deux
# variables existent, toutes les données (membres, scans faciaux, prêts,
# épargne) sont persistées dans le cloud au lieu du fichier SQLite local.
TURSO_DATABASE_URL = os.getenv('TURSO_DATABASE_URL','').strip()
TURSO_AUTH_TOKEN = os.getenv('TURSO_AUTH_TOKEN','').strip()
