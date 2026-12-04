import sqlite3, json, os
from pathlib import Path
from ..core.config import DB_PATH
from ..core.utils import now_iso
from . import turso

SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  national_id TEXT,
  business TEXT,
  city TEXT,
  risk_profile TEXT DEFAULT 'normal',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS face_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  descriptor TEXT NOT NULL,
  quality REAL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY(member_id) REFERENCES members(id)
);
CREATE TABLE IF NOT EXISTS savings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  type TEXT NOT NULL, -- deposit/withdrawal
  note TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(member_id) REFERENCES members(id)
);
CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  duration_months INTEGER NOT NULL,
  interest_rate REAL NOT NULL,
  total_due REAL, -- total à rembourser fixé par l'opérateur (optionnel)
  status TEXT NOT NULL, -- pending/approved/rejected/active/repaid
  reason TEXT,
  approved_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(member_id) REFERENCES members(id)
);
CREATE TABLE IF NOT EXISTS repayments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(loan_id) REFERENCES loans(id)
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  amount REAL,
  status TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(member_id) REFERENCES members(id)
);
CREATE TABLE IF NOT EXISTS agent_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER,
  agent TEXT NOT NULL,
  input TEXT,
  output TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS face_provider_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  face_token TEXT NOT NULL,
  faceset_token TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(member_id) REFERENCES members(id)
);
CREATE INDEX IF NOT EXISTS idx_face_provider_member ON face_provider_templates(member_id);
CREATE TABLE IF NOT EXISTS face_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER,
  kind TEXT NOT NULL, -- identify/enroll
  matched INTEGER DEFAULT 0,
  score REAL,
  provider TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_face_events_created ON face_events(created_at);
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL
);
"""

def get_conn():
    if turso.enabled():
        return turso.Connection()
    Path(DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys=ON')
    return conn

def database_backend():
    return 'turso' if turso.enabled() else 'sqlite'

def _ensure_column(conn, table, column, ddl):
    """Ajoute une colonne aux bases existantes (schéma déjà créé)."""
    try:
        names=[r['name'] for r in conn.execute('PRAGMA table_info(%s)' % table).fetchall()]
        if column in names:
            return
    except Exception:
        pass
    try:
        conn.execute('ALTER TABLE %s ADD COLUMN %s %s' % (table, column, ddl))
        conn.commit()
    except Exception as exc:
        if 'duplicate column' not in str(exc).lower():
            raise

def init_db():
    conn=get_conn()
    try:
        conn.executescript(SCHEMA)
        conn.commit()
        _ensure_column(conn, 'loans', 'total_due', 'REAL')
    finally:
        conn.close()

def row_to_dict(r):
    return dict(r) if r is not None else None


