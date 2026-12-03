import json, urllib.request
from ..core.config import OPENAI_API_KEY, OPENAI_MODEL, OPENAI_BASE_URL

def llm_available():
    return bool(OPENAI_API_KEY)

def chat_json(system, user, fallback):
    if not OPENAI_API_KEY:
        return {'mode':'local', **fallback}
    payload={
        'model': OPENAI_MODEL,
        'temperature': 0.2,
        'messages':[
            {'role':'system','content':system + ' Réponds STRICTEMENT en JSON valide.'},
            {'role':'user','content':json.dumps(user, ensure_ascii=False)}
        ],
        'response_format': {'type':'json_object'}
    }
    req=urllib.request.Request(
        OPENAI_BASE_URL + '/chat/completions',
        data=json.dumps(payload).encode('utf-8'),
        headers={'Content-Type':'application/json','Authorization':f'Bearer {OPENAI_API_KEY}'}
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data=json.loads(resp.read().decode('utf-8'))
        content=data['choices'][0]['message']['content']
        parsed=json.loads(content)
        parsed['mode']='llm'
        return parsed
    except Exception as e:
        fb=dict(fallback)
        fb['mode']='local_fallback'
        fb['llm_error']=str(e)
        return fb
