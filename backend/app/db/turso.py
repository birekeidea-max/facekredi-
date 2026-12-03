"""Adaptateur Turso (libSQL) pour Vercel.

Le backend d'origine utilise `sqlite3`. En production, Vercel ne fournit pas de
disque persistant : on interroge donc une base Turso hébergée, via son API
SQL-over-HTTP. Ce module expose une petite connexion compatible avec le sous-
ensemble de l'API `sqlite3` utilisé par l'application (`execute`,
`executescript`, `commit`, `close`, `lastrowid`, `fetchone`, `fetchall`).

Les identifiants (URL + jeton) restent côté serveur : ils ne sont jamais
envoyés au frontend.
"""

import base64
import json
import urllib.error
import urllib.request

from ..core.config import TURSO_AUTH_TOKEN, TURSO_DATABASE_URL

REQUEST_TIMEOUT = 25


class TursoError(Exception):
    """Erreur de communication ou d'exécution avec la base Turso."""


def enabled():
    return bool(TURSO_DATABASE_URL and TURSO_AUTH_TOKEN)


def _endpoint():
    url = TURSO_DATABASE_URL.strip()
    for prefix in ('libsql://', 'libsql+https://', 'libsql+http://'):
        if url.startswith(prefix):
            scheme = 'http://' if 'http://' in prefix else 'https://'
            url = scheme + url[len(prefix):]
            break
    if not url.startswith('http://') and not url.startswith('https://'):
        url = 'https://' + url
    return url.rstrip('/') + '/v2/pipeline'


def _encode(value):
    if value is None:
        return {'type': 'null'}
    if isinstance(value, bool):
        return {'type': 'integer', 'value': '1' if value else '0'}
    if isinstance(value, int):
        return {'type': 'integer', 'value': str(value)}
    if isinstance(value, float):
        # Hrana attend un nombre JSON pour les flottants (pas une chaîne).
        return {'type': 'float', 'value': float(value)}
    if isinstance(value, (bytes, bytearray)):
        return {
            'type': 'blob',
            'base64': base64.b64encode(bytes(value)).decode('ascii'),
        }
    return {'type': 'text', 'value': str(value)}


def _decode(cell):
    kind = cell.get('type')
    if kind == 'null':
        return None
    if kind == 'integer':
        return int(cell.get('value'))
    if kind == 'float':
        return float(cell.get('value'))
    if kind == 'blob':
        return base64.b64decode(cell.get('base64') or '')
    return cell.get('value')


def _request(requests):
    payload = json.dumps({'baton': None, 'requests': requests}).encode('utf-8')
    req = urllib.request.Request(
        _endpoint(),
        data=payload,
        headers={
            'Authorization': 'Bearer ' + TURSO_AUTH_TOKEN,
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as resp:
            raw = resp.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode('utf-8', 'replace')
        raise TursoError(f'Turso HTTP {exc.code}: {detail[:300]}')
    except Exception as exc:
        raise TursoError('Base hébergée injoignable : ' + str(exc))
    try:
        return json.loads(raw)
    except Exception:
        raise TursoError('Réponse de la base hébergée invalide.')


def _result_error(result):
    if result.get('type') == 'ok':
        return None
    error = result.get('error') or {}
    return error.get('message') or 'Erreur de la base hébergée.'


def _split_sql(script):
    """Découpe un script SQL en instructions exécutables par Turso."""
    statements = []
    for chunk in str(script).split(';'):
        lines = [line for line in chunk.splitlines() if not line.strip().startswith('--')]
        statement = '\n'.join(lines).strip()
        if not statement:
            continue
        # Turso gère la journalisation lui-même : on ignore les PRAGMA.
        if statement.upper().startswith('PRAGMA'):
            continue
        statements.append(statement)
    return statements


class Row:
    """Ligne en lecture seule, compatible `sqlite3.Row` / `dict(row)`."""

    __slots__ = ('_values',)

    def __init__(self, columns, values):
        self._values = dict(zip(columns, values))

    def __getitem__(self, key):
        return self._values[key]

    def __iter__(self):
        return iter(self._values)

    def __len__(self):
        return len(self._values)

    def get(self, key, default=None):
        return self._values.get(key, default)

    def keys(self):
        return self._values.keys()

    def items(self):
        return self._values.items()

    def values(self):
        return self._values.values()

    def __repr__(self):
        return repr(self._values)


class Cursor:
    def __init__(self, columns, rows, lastrowid=None, rowcount=0):
        self._rows = rows
        self.lastrowid = lastrowid
        self.rowcount = rowcount
        self.description = [(name,) for name in columns]

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)

    def __iter__(self):
        return iter(self._rows)


class Connection:
    """Connexion sans état : chaque requête est une transaction atomique."""

    def execute(self, sql, params=()):
        if params is None:
            params = ()
        response = _request(
            [
                {
                    'type': 'execute',
                    'stmt': {
                        'sql': sql,
                        'args': [_encode(value) for value in params],
                        'want_rows': True,
                    },
                },
                {'type': 'close'},
            ]
        )
        results = response.get('results') or []
        if not results:
            raise TursoError('Réponse vide de la base hébergée.')
        error = _result_error(results[0])
        if error:
            raise TursoError(error)
        result = (results[0].get('response') or {}).get('result') or {}
        columns = [col.get('name') for col in result.get('cols') or []]
        rows = [
            Row(columns, [_decode(cell) for cell in raw])
            for raw in result.get('rows') or []
        ]
        raw_id = result.get('last_insert_rowid')
        lastrowid = int(raw_id) if raw_id not in (None, '') else None
        return Cursor(columns, rows, lastrowid, result.get('affected_row_count') or 0)

    def executescript(self, script):
        statements = _split_sql(script)
        if not statements:
            return
        requests = [
            {
                'type': 'execute',
                'stmt': {'sql': statement, 'args': [], 'want_rows': False},
            }
            for statement in statements
        ]
        requests.append({'type': 'close'})
        response = _request(requests)
        for result in response.get('results') or []:
            error = _result_error(result)
            if error:
                raise TursoError(error)

    # Compatibilité sqlite3 : chaque instruction est déjà validée côté serveur.
    def commit(self):
        return None

    def rollback(self):
        return None

    def close(self):
        return None
