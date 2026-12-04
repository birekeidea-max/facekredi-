import json, os, re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
from pathlib import Path

from app.core.config import HOST, PORT
from app.core.utils import json_response, parse_body, ApiError, now_iso
from app.db.sqlite import init_db, database_backend
from app.services import face_auth, store
from app.agents import kyc as kyc_agent, credit as credit_agent, ops as ops_agent

ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / 'frontend'

def serve_static(handler, path):
    if path == '/':
        path = '/index.html'
    # prevent traversal
    safe = (FRONTEND / path.lstrip('/')).resolve()
    if FRONTEND.resolve() not in safe.parents and safe != FRONTEND.resolve():
        return False
    if safe.is_dir():
        safe = safe / 'index.html'
    if not safe.exists() or not safe.is_file():
        return False
    ctype = 'text/plain; charset=utf-8'
    if safe.suffix=='.html': ctype='text/html; charset=utf-8'
    elif safe.suffix=='.css': ctype='text/css; charset=utf-8'
    elif safe.suffix=='.js': ctype='application/javascript; charset=utf-8'
    elif safe.suffix=='.json': ctype='application/json; charset=utf-8'
    elif safe.suffix in ('.png','.jpg','.jpeg','.svg','.webp','.ico'):
        ctype='image/' + safe.suffix.lstrip('.').replace('jpg','jpeg')
    data=safe.read_bytes()
    handler.send_response(200)
    handler.send_header('Content-Type',ctype)
    handler.send_header('Content-Length', str(len(data)))
    handler.end_headers()
    handler.wfile.write(data)
    return True

class Handler(BaseHTTPRequestHandler):
    server_version = 'FaceKredi/0.1'

    def log_message(self, fmt, *args):
        print(f"[{self.log_date_time_string()}] {self.address_string()} {fmt%args}")

    def _send(self, status, payload):
        json_response(self, status, payload)

    def do_OPTIONS(self):
        self._send(200, {'ok':True})

    def do_GET(self):
        try:
            parsed=urlparse(self.path)
            path=parsed.path
            if path == '/api/health':
                return self._send(200, {
                    'ok':True,
                    'service':'FaceKredi',
                    'time':now_iso(),
                    'mode':'local_or_llm',
                    'database': database_backend(),
                    'face_auth': face_auth.status(),
                })
            if path == '/api/dashboard':
                return self._send(200, {'ok':True,'data': store.dashboard_stats(), 'members': store.get_all_members()})
            if path == '/api/members':
                return self._send(200, {'ok':True,'data': store.get_all_members()})
            m=re.match(r'^/api/members/(\d+)$', path)
            if m:
                member=store.member_summary(int(m.group(1)))
                if not member: raise ApiError(404,'Membre introuvable')
                return self._send(200, {'ok':True,'data':member})
            m=re.match(r'^/api/members/(\d+)/history$', path)
            if m:
                member=store.member_summary(int(m.group(1)))
                if not member: raise ApiError(404,'Membre introuvable')
                return self._send(200, {'ok':True,'data':{'member':member['member'],'transactions':member['transactions'],'loans':member['loans'],'repayments':member['repayments']}})
            if not path.startswith('/api/'):
                if serve_static(self, path):
                    return
                # SPA fallback
                if serve_static(self, '/index.html'):
                    return
            raise ApiError(404,'Route introuvable')
        except ApiError as e:
            self._send(e.status, {'ok':False,'error':e.message,'details':e.details})
        except Exception as e:
            self._send(500, {'ok':False,'error':'Erreur serveur','details':str(e)})

    def do_POST(self):
        try:
            parsed=urlparse(self.path)
            path=parsed.path
            body=parse_body(self)
            if path == '/api/members':
                data=store.create_member(body)
                return self._send(201, {'ok':True,'data':data})
            if path == '/api/face/enroll':
                member_id=int(body.get('member_id'))
                desc=body.get('descriptor')
                image=body.get('image_base64')
                liveness=bool(body.get('liveness_ok'))
                if not liveness:
                    raise ApiError(400,'Vérification de présence requise (liveness).')
                if face_auth.provider() == 'facepp':
                    if not face_auth.ready():
                        raise ApiError(503,'Authentification faciale non configurée.')
                    if not image:
                        raise ApiError(400,'Capture faciale requise pour l’enrôlement réel.')
                    try:
                        face_auth.enroll(member_id, image)
                    except face_auth.FaceAuthError as exc:
                        raise ApiError(400, str(exc))
                else:
                    if not isinstance(desc,list) or len(desc)<32:
                        raise ApiError(400,'Descripteur facial invalide.')
                    store.enroll_face(member_id, [float(x) for x in desc], body.get('quality',0))
                member=store.member_summary(member_id)
                store.record_face_event(member_id, 'enroll', matched=True, score=body.get('quality',0), provider=face_auth.provider(), detail='Enrôlement facial')
                return self._send(200, {'ok':True,'data':member})
            if path == '/api/face/identify':
                desc=body.get('descriptor')
                image=body.get('image_base64')
                liveness=bool(body.get('liveness_ok'))
                simulate=bool(body.get('simulate'))
                if not liveness:
                    raise ApiError(400,'Vérification de présence requise (liveness).')
                if face_auth.provider() == 'facepp':
                    if not face_auth.ready():
                        raise ApiError(503,'Authentification faciale non configurée.')
                    if not image:
                        raise ApiError(400,'Capture faciale requise pour l’identification réelle.')
                    try:
                        face=face_auth.identify(image)
                    except face_auth.FaceAuthError as exc:
                        raise ApiError(400, str(exc))
                elif simulate:
                    face=store.simulate_face_match()
                else:
                    if not isinstance(desc,list) or len(desc)<32:
                        raise ApiError(400,'Descripteur facial invalide.')
                    face=store.identify_face([float(x) for x in desc])
                member=store.member_summary(face['best']['member_id']) if face.get('best') and face.get('match') else None
                kyc=kyc_agent.run(face, member)
                best=face.get('best') or {}
                store.record_face_event(
                    member['member']['id'] if member else best.get('member_id'),
                    'identify',
                    matched=bool(face.get('match')),
                    score=best.get('score'),
                    provider=face.get('provider') or face_auth.provider(),
                    detail='Identification faciale',
                )
                store.record_agent_log(member['member']['id'] if member else None, 'kyc', {'face':face}, kyc)
                return self._send(200, {'ok':True,'data':{'face':face,'member':member,'agents':{'kyc':kyc}}})
            if path == '/api/transactions/deposit':
                member_id=int(body.get('member_id')); amount=float(body.get('amount'))
                member=store.add_savings(member_id, amount, body.get('note','Dépôt épargne'))
                ops=ops_agent.run(member,'savings_deposit',{'amount':amount})
                store.record_agent_log(member_id,'ops', {'amount':amount}, ops)
                return self._send(200, {'ok':True,'data':member,'agents':{'ops':ops}})
            if path == '/api/loans/simulate':
                member_id=int(body.get('member_id')); amount=float(body.get('amount')); duration=int(body.get('duration_months'))
                member=store.member_summary(member_id)
                if not member: raise ApiError(404,'Membre introuvable')
                sim=store.simulate_loan(member_id, amount, duration)
                credit=credit_agent.run(member, sim)
                store.record_agent_log(member_id,'credit', {'simulation':sim}, credit)
                return self._send(200, {'ok':True,'data':{'simulation':sim},'agents':{'credit':credit}})
            if path == '/api/loans/request':
                member_id=int(body.get('member_id')); amount=float(body.get('amount')); duration=int(body.get('duration_months'))
                member=store.member_summary(member_id)
                if not member: raise ApiError(404,'Membre introuvable')
                req=store.create_loan_request(
                    member_id, amount, duration, body.get('reason','Demande client'),
                    interest_rate=body.get('interest_rate'),
                    total_due=body.get('total_due'),
                )
                member=store.member_summary(member_id)
                credit=credit_agent.run(member, req['simulation'])
                ops=ops_agent.run(member,'loan_request',{'amount':amount,'loan_id':req['loan_id']})
                store.record_agent_log(member_id,'credit', req, credit)
                store.record_agent_log(member_id,'ops', req, ops)
                return self._send(200, {'ok':True,'data':{'request':req,'member':member},'agents':{'credit':credit,'ops':ops}})
            m=re.match(r'^/api/loans/(\d+)/approve$', path)
            if m:
                loan_id=int(m.group(1)); approve=bool(body.get('approve'))
                member_id=store.decide_loan(loan_id, approve, body.get('operator','operateur_demo'))
                member=store.member_summary(member_id)
                ops=ops_agent.run(member,'loan_approved' if approve else 'loan_rejected',{'loan_id':loan_id})
                store.record_agent_log(member_id,'ops', {'loan_id':loan_id,'approve':approve}, ops)
                return self._send(200, {'ok':True,'data':member,'agents':{'ops':ops}})
            m=re.match(r'^/api/loans/(\d+)/repay$', path)
            if m:
                loan_id=int(m.group(1)); amount=float(body.get('amount'))
                result=store.repay_loan(loan_id, amount)
                member=store.member_summary(result['member_id'])
                ops=ops_agent.run(member,'loan_repaid',{'loan_id':loan_id,'amount':amount,'status':result['status']})
                store.record_agent_log(result['member_id'],'ops', {'loan_id':loan_id,'amount':amount}, ops)
                return self._send(200, {'ok':True,'data':{'result':result,'member':member},'agents':{'ops':ops}})
            raise ApiError(404,'Route introuvable')
        except ApiError as e:
            self._send(e.status, {'ok':False,'error':e.message,'details':e.details})
        except Exception as e:
            self._send(500, {'ok':False,'error':'Erreur serveur','details':str(e)})

    def do_DELETE(self):
        try:
            parsed=urlparse(self.path)
            path=parsed.path
            m=re.match(r'^/api/members/(\d+)$', path)
            if not m:
                raise ApiError(404,'Route introuvable')
            member_id=int(m.group(1))
            if face_auth.provider()=='facepp' and face_auth.ready():
                try:
                    face_auth.remove_member_faces(member_id)
                except Exception:
                    pass
            if not store.delete_member(member_id):
                raise ApiError(404,'Membre introuvable')
            return self._send(200, {'ok':True,'data':{'deleted':member_id}})
        except ApiError as e:
            self._send(e.status, {'ok':False,'error':e.message,'details':e.details})
        except Exception as e:
            self._send(500, {'ok':False,'error':'Erreur serveur','details':str(e)})


def run():
    init_db()
    server=ThreadingHTTPServer((HOST,PORT), Handler)
    print(f'FaceKredi backend running on http://{HOST}:{PORT}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()

if __name__ == '__main__':
    run()
