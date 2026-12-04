import json, math, datetime
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

class ApiError(Exception):
    def __init__(self, status, message, details=None):
        super().__init__(message)
        self.status=status
        self.message=message
        self.details=details

def now_iso():
    return datetime.datetime.utcnow().replace(microsecond=0).isoformat() + 'Z'

def json_response(handler: BaseHTTPRequestHandler, status:int, payload):
    body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    handler.send_response(status)
    handler.send_header('Content-Type','application/json; charset=utf-8')
    handler.send_header('Content-Length', str(len(body)))
    handler.send_header('Access-Control-Allow-Origin','*')
    handler.send_header('Access-Control-Allow-Methods','GET,POST,PUT,DELETE,OPTIONS')
    handler.send_header('Access-Control-Allow-Headers','Content-Type,Authorization')
    handler.send_header('Access-Control-Allow-Private-Network','true')
    handler.end_headers()
    handler.wfile.write(body)

def parse_body(handler: BaseHTTPRequestHandler):
    length = int(handler.headers.get('Content-Length','0') or '0')
    raw = handler.rfile.read(length) if length else b''
    if not raw:
        return {}
    try:
        return json.loads(raw.decode('utf-8'))
    except Exception as e:
        raise ApiError(400,'JSON invalide', str(e))

def cosine(a,b):
    if not a or not b or len(a)!=len(b):
        return 0.0
    dot=sum(x*y for x,y in zip(a,b))
    na=math.sqrt(sum(x*x for x in a))
    nb=math.sqrt(sum(y*y for y in b))
    if na==0 or nb==0: return 0.0
    return dot/(na*nb)

def clamp(n, lo, hi):
    return max(lo, min(hi, n))
