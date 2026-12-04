"""Authentification faciale réelle (Face++ / Megvii).

Le mode `local` conserve la démonstration existante. Le mode `facepp` envoie
les images au service Face++ et utilise son moteur de recherche facial.
Aucune clé n'est jamais renvoyée au client.
"""

import json
import threading
import urllib.error
import urllib.parse
import urllib.request

from ..core.config import (
    FACE_AMBIGUITY_MARGIN,
    FACE_API_BASE_URL,
    FACE_API_FACESET_OUTER_ID,
    FACE_API_KEY,
    FACE_API_SECRET,
    FACE_API_THRESHOLD,
    FACE_API_TIMEOUT,
    FACE_PROVIDER,
)
from ..core.utils import now_iso
from ..db.sqlite import get_conn
from . import store

SETTING_FACESET = 'facepp_faceset_token'
_faceset_lock = threading.Lock()


class FaceAuthError(Exception):
    pass


def provider():
    return FACE_PROVIDER


def ready():
    if FACE_PROVIDER == 'local':
        return True
    if FACE_PROVIDER == 'facepp':
        return bool(FACE_API_KEY and FACE_API_SECRET)
    return False


def status():
    return {
        'provider': FACE_PROVIDER,
        'ready': ready(),
        'mode': 'real' if FACE_PROVIDER == 'facepp' and ready() else 'simulation',
        'threshold': FACE_API_THRESHOLD if FACE_PROVIDER == 'facepp' else None,
    }


def _ensure_ready():
    if FACE_PROVIDER == 'local':
        return
    if FACE_PROVIDER != 'facepp':
        raise FaceAuthError(f"Fournisseur facial inconnu : {FACE_PROVIDER}")
    if not FACE_API_KEY or not FACE_API_SECRET:
        raise FaceAuthError(
            'Authentification faciale non configurée. '
            'Définissez FACE_API_KEY et FACE_API_SECRET.'
        )


def _post(path, payload):
    data = dict(payload)
    data['api_key'] = FACE_API_KEY
    data['api_secret'] = FACE_API_SECRET
    encoded = urllib.parse.urlencode(data).encode('utf-8')
    req = urllib.request.Request(
        FACE_API_BASE_URL + path,
        data=encoded,
        headers={'Content-Type': 'application/x-www-form-urlencoded'},
    )
    try:
        with urllib.request.urlopen(req, timeout=FACE_API_TIMEOUT) as resp:
            raw = resp.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode('utf-8', 'replace')
        try:
            body = json.loads(raw)
        except Exception:
            body = {}
        raise FaceAuthError(body.get('error_message') or f'Erreur Face++ HTTP {exc.code}.')
    except Exception as exc:
        raise FaceAuthError('Service facial injoignable : ' + str(exc))

    try:
        body = json.loads(raw)
    except Exception:
        raise FaceAuthError('Réponse du service facial invalide.')
    if body.get('error_message'):
        raise FaceAuthError(body['error_message'])
    return body


def _image_value(image_base64):
    value = str(image_base64 or '').strip()
    if not value:
        raise FaceAuthError('Image faciale manquante.')
    if value.startswith('data:'):
        value = value.split(',', 1)[1] if ',' in value else ''
    if len(value) < 100:
        raise FaceAuthError('Image faciale invalide.')
    return value


def _detect(image_base64):
    body = _post(
        '/detect',
        {
            'image_base64': _image_value(image_base64),
            'return_landmark': 0,
        },
    )
    faces = body.get('faces') or []
    if not faces:
        raise FaceAuthError('Aucun visage détecté. Cadrez le visage et réessayez.')
    if len(faces) > 1:
        raise FaceAuthError('Plusieurs visages détectés. Une seule personne doit être visible.')
    token = faces[0].get('face_token')
    if not token:
        raise FaceAuthError('Visage détecté mais non exploitable par Face++.')
    return token


def _get_setting(key):
    conn = get_conn()
    try:
        row = conn.execute('SELECT value FROM app_settings WHERE key=?', (key,)).fetchone()
        return row['value'] if row else None
    finally:
        conn.close()


def _set_setting(key, value):
    conn = get_conn()
    try:
        conn.execute(
            'INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) '
            'ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
            (key, str(value), now_iso()),
        )
        conn.commit()
    finally:
        conn.close()


def _faceset_token():
    cached = _get_setting(SETTING_FACESET)
    if cached:
        return cached
    with _faceset_lock:
        cached = _get_setting(SETTING_FACESET)
        if cached:
            return cached
        try:
            body = _post(
                '/faceset/create',
                {
                    'display_name': 'FaceKredi',
                    'outer_id': FACE_API_FACESET_OUTER_ID,
                },
            )
            token = body.get('faceset_token')
        except FaceAuthError as create_error:
            body = _post('/faceset/getfacesets', {'outer_id': FACE_API_FACESET_OUTER_ID})
            facesets = body.get('facesets') or []
            token = facesets[0].get('faceset_token') if facesets else None
            if not token:
                raise create_error
        if not token:
            raise FaceAuthError('Impossible de créer l’ensemble facial Face++.')
        _set_setting(SETTING_FACESET, token)
        return token


def _member_templates(member_id):
    conn = get_conn()
    try:
        rows = conn.execute(
            'SELECT id, member_id, provider, face_token, faceset_token '
            'FROM face_provider_templates WHERE member_id=?',
            (member_id,),
        ).fetchall()
        return [dict(row) for row in rows]
    finally:
        conn.close()


def _save_template(member_id, face_token, faceset_token):
    conn = get_conn()
    try:
        cur = conn.execute(
            'INSERT INTO face_provider_templates(member_id,provider,face_token,faceset_token,created_at) '
            'VALUES(?,?,?,?,?)',
            (member_id, 'facepp', face_token, faceset_token, now_iso()),
        )
        conn.commit()
        return cur.lastrowid
    finally:
        conn.close()


def _delete_template(template_id):
    conn = get_conn()
    try:
        conn.execute('DELETE FROM face_provider_templates WHERE id=?', (template_id,))
        conn.commit()
    finally:
        conn.close()


def remove_member_faces(member_id):
    """Supprime les gabarits Face++ d'un membre (au mieux)."""
    for old in _member_templates(int(member_id)):
        _remove_face(old.get('faceset_token') or '', old['face_token'])
        _delete_template(old['id'])


def _remove_face(faceset_token, face_token):
    try:
        _post(
            '/faceset/removeface',
            {'faceset_token': faceset_token, 'face_tokens': face_token},
        )
    except FaceAuthError:
        # Le gabarit distant peut déjà avoir été supprimé : on nettoie quand
        # même la référence locale.
        pass


def enroll(member_id, image_base64):
    """Enrôle un membre auprès de Face++ et conserve le mapping local."""
    _ensure_ready()
    member = store.member_summary(int(member_id))
    if not member:
        raise FaceAuthError('Membre introuvable.')

    face_token = _detect(image_base64)
    faceset_token = _faceset_token()
    try:
        _post(
            '/faceset/addface',
            {'faceset_token': faceset_token, 'face_tokens': face_token},
        )
    except FaceAuthError as exc:
        # Ré-enrôlement de la même capture : Face++ peut signaler que le
        # visage est déjà présent dans l'ensemble facial.
        if 'exist' not in str(exc).lower():
            raise
    try:
        _post('/faceset/setuserid', {'face_token': face_token, 'user_id': str(member_id)})
    except FaceAuthError:
        # Le mapping local suffit pour retrouver le membre.
        pass
    _save_template(int(member_id), face_token, faceset_token)

    for old in _member_templates(int(member_id)):
        if old['face_token'] == face_token:
            continue
        _remove_face(old.get('faceset_token') or faceset_token, old['face_token'])
        _delete_template(old['id'])

    return {
        'provider': 'facepp',
        'face_token': face_token,
        'faceset_token': faceset_token,
    }


def _member_for_face_token(face_token):
    conn = get_conn()
    try:
        row = conn.execute(
            'SELECT member_id FROM face_provider_templates WHERE provider=? AND face_token=? '
            'ORDER BY id DESC LIMIT 1',
            ('facepp', face_token),
        ).fetchone()
        return int(row['member_id']) if row else None
    finally:
        conn.close()


def identify(image_base64):
    """Identifie un visage via Face++ et renvoie le même format que le mode local."""
    _ensure_ready()
    faceset_token = _faceset_token()
    body = _post(
        '/search',
        {
            'faceset_token': faceset_token,
            'image_base64': _image_value(image_base64),
            'return_result_count': 3,
        },
    )

    candidates = []
    for result in body.get('results') or []:
        face_token = result.get('face_token')
        member_id = _member_for_face_token(face_token) if face_token else None
        if not member_id:
            user_id = result.get('user_id')
            if user_id and str(user_id).isdigit():
                member_id = int(user_id)
        if not member_id:
            continue
        member = store.member_summary(member_id)
        if not member:
            continue
        profile = member['member']
        confidence = float(result.get('confidence') or 0)
        candidates.append(
            {
                'member_id': member_id,
                'full_name': profile.get('full_name'),
                'risk_profile': profile.get('risk_profile'),
                'score': round(confidence / 100.0, 4),
                'confidence': round(confidence, 2),
            }
        )

    candidates.sort(key=lambda item: item['score'], reverse=True)
    best = candidates[0] if candidates else None
    second = candidates[1] if len(candidates) > 1 else None
    threshold = FACE_API_THRESHOLD / 100.0
    match = bool(best and best['score'] >= threshold)
    ambiguous = bool(
        match
        and second
        and (best['score'] - second['score']) < FACE_AMBIGUITY_MARGIN
    )

    return {
        'match': match and not ambiguous,
        'ambiguous': ambiguous,
        'threshold': round(threshold, 4),
        'best': best,
        'second': second,
        'candidates': candidates[:3],
        'provider': 'facepp',
        'thresholds': body.get('thresholds') or {},
    }
