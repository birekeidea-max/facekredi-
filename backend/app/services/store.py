import json
from ..db.sqlite import get_conn, row_to_dict
from ..core.utils import now_iso, cosine
from ..core.config import FACE_MATCH_THRESHOLD, FACE_AMBIGUITY_MARGIN

def member_summary(member_id):
    conn=get_conn()
    try:
        m=conn.execute('SELECT * FROM members WHERE id=?',(member_id,)).fetchone()
        if not m: return None
        savings=conn.execute("SELECT COALESCE(SUM(CASE WHEN type='deposit' THEN amount ELSE -amount END),0) as total FROM savings WHERE member_id=?",(member_id,)).fetchone()['total']
        loans=conn.execute('SELECT * FROM loans WHERE member_id=? ORDER BY created_at DESC',(member_id,)).fetchall()
        repayments=conn.execute('SELECT r.*, l.member_id FROM repayments r JOIN loans l ON l.id=r.loan_id WHERE l.member_id=?',(member_id,)).fetchall()
        tx=conn.execute('SELECT * FROM transactions WHERE member_id=? ORDER BY created_at DESC, id DESC LIMIT 20',(member_id,)).fetchall()
        return {
            'member':row_to_dict(m),
            'savings_balance': float(savings or 0),
            'loans':[row_to_dict(x) for x in loans],
            'repayments':[row_to_dict(x) for x in repayments],
            'transactions':[row_to_dict(x) for x in tx],
        }
    finally:
        conn.close()

def get_all_members():
    # Requêtes groupées : le tableau de bord reste rapide même quand la base
    # hébergée (Turso) ajoute une latence réseau par requête.
    conn=get_conn()
    try:
        rows=conn.execute('SELECT * FROM members ORDER BY id DESC').fetchall()
        if not rows:
            return []
        savings={r['member_id']: float(r['total'] or 0) for r in conn.execute(
            "SELECT member_id, COALESCE(SUM(CASE WHEN type='deposit' THEN amount ELSE -amount END),0) total "
            'FROM savings GROUP BY member_id').fetchall()}
        faces={r['member_id'] for r in conn.execute('SELECT DISTINCT member_id FROM face_templates').fetchall()}
        faces.update(r['member_id'] for r in conn.execute('SELECT DISTINCT member_id FROM face_provider_templates').fetchall())
        loans={}
        for r in conn.execute('SELECT * FROM loans ORDER BY created_at DESC').fetchall():
            loans.setdefault(r['member_id'], []).append(row_to_dict(r))
        repayments={}
        for r in conn.execute('SELECT r.*, l.member_id FROM repayments r JOIN loans l ON l.id=r.loan_id').fetchall():
            repayments.setdefault(r['member_id'], []).append(row_to_dict(r))
        transactions={}
        for r in conn.execute(
            'SELECT * FROM (SELECT t.*, ROW_NUMBER() OVER (PARTITION BY member_id ORDER BY created_at DESC, id DESC) rn '
            'FROM transactions t) WHERE rn <= 20').fetchall():
            item=row_to_dict(r)
            item.pop('rn', None)
            transactions.setdefault(item['member_id'], []).append(item)
        result=[]
        for m in rows:
            mid=m['id']
            result.append({
                'member':row_to_dict(m),
                'savings_balance':savings.get(mid, 0.0),
                'loans':loans.get(mid, []),
                'repayments':repayments.get(mid, []),
                'transactions':transactions.get(mid, []),
                'has_face':mid in faces,
            })
        return result
    finally:
        conn.close()

def create_member(data):
    required=['full_name','phone']
    for k in required:
        if not data.get(k):
            raise ValueError(f'Champ requis: {k}')
    conn=get_conn()
    try:
        cur=conn.execute('INSERT INTO members(full_name,phone,national_id,business,city,risk_profile,created_at) VALUES(?,?,?,?,?,?,?)',(
            data['full_name'].strip(), data['phone'].strip(), data.get('national_id','').strip(), data.get('business','').strip(), data.get('city','').strip(), data.get('risk_profile','normal'), now_iso()
        ))
        member_id=cur.lastrowid
        conn.execute('INSERT INTO transactions(member_id,kind,amount,status,details,created_at) VALUES(?,?,?,?,?,?)',(member_id,'member_created',None,'completed','Création du profil membre', now_iso()))
        conn.commit()
        return member_summary(member_id)
    finally:
        conn.close()

def enroll_face(member_id, descriptor, quality=0.0):
    conn=get_conn()
    try:
        m=conn.execute('SELECT id FROM members WHERE id=?',(member_id,)).fetchone()
        if not m: raise ValueError('Membre introuvable')
        conn.execute('DELETE FROM face_templates WHERE member_id=?',(member_id,))
        conn.execute('INSERT INTO face_templates(member_id,descriptor,quality,created_at) VALUES(?,?,?,?)',(member_id,json.dumps(descriptor),float(quality or 0),now_iso()))
        conn.execute('INSERT INTO transactions(member_id,kind,amount,status,details,created_at) VALUES(?,?,?,?,?,?)',(member_id,'face_enrolled',None,'completed','Enrôlement facial',now_iso()))
        conn.commit()
    finally:
        conn.close()

def identify_face(descriptor):
    conn=get_conn()
    try:
        rows=conn.execute('SELECT ft.*, m.full_name, m.risk_profile FROM face_templates ft JOIN members m ON m.id=ft.member_id').fetchall()
        scores=[]
        for r in rows:
            tmpl=json.loads(r['descriptor'])
            score=cosine(descriptor, tmpl)
            scores.append({'member_id':r['member_id'],'full_name':r['full_name'],'risk_profile':r['risk_profile'],'score':round(float(score),4)})
        scores.sort(key=lambda x:x['score'], reverse=True)
        best=scores[0] if scores else None
        second=scores[1] if len(scores)>1 else None
        match=False
        ambiguous=False
        if best and best['score']>=FACE_MATCH_THRESHOLD:
            match=True
            if second and (best['score']-second['score']) < FACE_AMBIGUITY_MARGIN:
                ambiguous=True
        return {
            'match': match and not ambiguous,
            'ambiguous': ambiguous,
            'threshold': FACE_MATCH_THRESHOLD,
            'best': best,
            'second': second,
            'candidates': scores[:3],
        }
    finally:
        conn.close()

def simulate_face_match():
    """Pick a random enrolled member for demo/mobile simulated scan."""
    import random
    conn=get_conn()
    try:
        rows=conn.execute('SELECT ft.member_id, m.full_name, m.risk_profile FROM face_templates ft JOIN members m ON m.id=ft.member_id').fetchall()
        if not rows:
            return {
                'match': False, 'ambiguous': False, 'threshold': FACE_MATCH_THRESHOLD,
                'best': None, 'second': None, 'candidates': [], 'simulated': True,
            }
        r=random.choice(rows)
        score=round(random.uniform(0.86, 0.97), 4)
        best={'member_id':r['member_id'],'full_name':r['full_name'],'risk_profile':r['risk_profile'],'score':score}
        return {
            'match': True, 'ambiguous': False, 'threshold': FACE_MATCH_THRESHOLD,
            'best': best, 'second': None, 'candidates': [best], 'simulated': True,
        }
    finally:
        conn.close()

def record_agent_log(member_id, agent, input_data, output_data):
    conn=get_conn()
    try:
        conn.execute('INSERT INTO agent_logs(member_id,agent,input,output,created_at) VALUES(?,?,?,?,?)',(member_id,agent,json.dumps(input_data,ensure_ascii=False),json.dumps(output_data,ensure_ascii=False),now_iso()))
        conn.commit()
    finally:
        conn.close()

def record_face_event(member_id, kind, matched=False, score=None, provider=None, detail=None):
    """Enregistre une identification ou un enrôlement facial (historique)."""
    conn=get_conn()
    try:
        conn.execute(
            'INSERT INTO face_events(member_id,kind,matched,score,provider,detail,created_at) '
            'VALUES(?,?,?,?,?,?,?)',
            (
                int(member_id) if member_id not in (None, '') else None,
                str(kind),
                1 if matched else 0,
                float(score) if score is not None else None,
                provider,
                detail,
                now_iso(),
            ),
        )
        conn.commit()
    finally:
        conn.close()

def add_savings(member_id, amount, note='Dépôt épargne'):
    amount=float(amount)
    if amount<=0: raise ValueError('Montant invalide')
    conn=get_conn()
    try:
        conn.execute('INSERT INTO savings(member_id,amount,type,note,created_at) VALUES(?,?,?,?,?)',(member_id,amount,'deposit',note,now_iso()))
        conn.execute('INSERT INTO transactions(member_id,kind,amount,status,details,created_at) VALUES(?,?,?,?,?,?)',(member_id,'savings_deposit',amount,'completed',note,now_iso()))
        conn.commit()
        return member_summary(member_id)
    finally:
        conn.close()

def simulate_loan(member_id, amount, duration_months):
    s=member_summary(member_id)
    if not s: raise ValueError('Membre introuvable')
    amount=float(amount); duration=int(duration_months)
    if amount<=0 or duration<=0: raise ValueError('Paramètres prêt invalides')
    balance=s['savings_balance']
    active=[l for l in s['loans'] if l['status'] in ('active','pending','approved')]
    repaid=sum(1 for l in s['loans'] if l['status']=='repaid')
    late=1 if s['member']['risk_profile']=='retard_recent' else 0
    rate=5.0 + (2.0 if late else 0.0) + (1.5 if amount>balance*3 else 0.0)
    total=round(amount*(1+rate/100)*(duration/12) if duration>=12 else amount*(1+rate/100*duration/12),2)
    monthly=round(total/duration,2)
    score=50 + min(balance,200)*0.15 + repaid*8 - late*20 - len(active)*10 - (10 if amount>300 else 0)
    score=max(0,min(100,round(score,1)))
    level='faible' if score>=70 else 'moyen' if score>=45 else 'eleve'
    recommendation = 'approuver' if score>=65 and not late else 'etudier' if score>=45 else 'prudence'
    suggested=max(50, min(amount, round(balance*2 + repaid*50 + 50,2)))
    return {
        'member_id':member_id,'amount':amount,'duration_months':duration,'interest_rate':round(rate,2),
        'total_due':total,'monthly_payment':monthly,'risk_score':score,'risk_level':level,
        'recommendation':recommendation,'suggested_amount':suggested,
        'reasons':[
            f'Épargne: {balance:.2f}',
            f'Prêts remboursés: {repaid}',
            f'Prêts actifs/en cours: {len(active)}',
            f'Profil: {s["member"]["risk_profile"]}'
        ]
    }

def create_loan_request(member_id, amount, duration_months, reason='Demande client', interest_rate=None, total_due=None):
    """Crée une demande de prêt.

    `interest_rate` (pourcentage) et `total_due` (total à rembourser) peuvent
    être saisis manuellement par l'opérateur. S'ils sont absents, la simulation
    automatique fournit les valeurs par défaut.
    """
    sim=simulate_loan(member_id, amount, duration_months)
    amount=float(amount)
    duration_months=int(duration_months)
    rate=float(interest_rate) if interest_rate not in (None, '') else float(sim['interest_rate'])
    total=float(total_due) if total_due not in (None, '') else float(sim['total_due'])
    if amount<=0 or duration_months<=0:
        raise ValueError('Paramètres prêt invalides')
    if rate<0:
        raise ValueError('Pourcentage de remboursement invalide')
    if total<=0:
        raise ValueError('Total à rembourser invalide')
    sim['interest_rate']=round(rate,2)
    sim['total_due']=round(total,2)
    sim['monthly_payment']=round(total/duration_months,2)
    conn=get_conn()
    try:
        cur=conn.execute('INSERT INTO loans(member_id,amount,duration_months,interest_rate,total_due,status,reason,approved_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',(
            member_id, amount, duration_months, sim['interest_rate'], sim['total_due'], 'pending', reason, None, now_iso(), now_iso()
        ))
        loan_id=cur.lastrowid
        conn.execute('INSERT INTO transactions(member_id,kind,amount,status,details,created_at) VALUES(?,?,?,?,?,?)',(member_id,'loan_requested',amount,'pending',reason,now_iso()))
        conn.commit()
        return {'loan_id':loan_id,'simulation':sim}
    finally:
        conn.close()

def decide_loan(loan_id, approve:bool, operator='operateur'):
    conn=get_conn()
    try:
        loan=conn.execute('SELECT * FROM loans WHERE id=?',(loan_id,)).fetchone()
        if not loan: raise ValueError('Prêt introuvable')
        status='active' if approve else 'rejected'
        conn.execute('UPDATE loans SET status=?, approved_by=?, updated_at=? WHERE id=?',(status,operator,now_iso(),loan_id))
        conn.execute('INSERT INTO transactions(member_id,kind,amount,status,details,created_at) VALUES(?,?,?,?,?,?)',(loan['member_id'],'loan_'+status,float(loan['amount']),status,f'Décision opérateur: {operator}',now_iso()))
        conn.commit()
        return loan['member_id']
    finally:
        conn.close()

def repay_loan(loan_id, amount):
    amount=float(amount)
    if amount<=0: raise ValueError('Montant invalide')
    conn=get_conn()
    try:
        loan=conn.execute('SELECT * FROM loans WHERE id=?',(loan_id,)).fetchone()
        if not loan: raise ValueError('Prêt introuvable')
        conn.execute('INSERT INTO repayments(loan_id,amount,created_at) VALUES(?,?,?)',(loan_id,amount,now_iso()))
        paid=conn.execute('SELECT COALESCE(SUM(amount),0) t FROM repayments WHERE loan_id=?',(loan_id,)).fetchone()['t']
        stored_total=row_to_dict(loan).get('total_due')
        if stored_total is not None:
            total_due=round(float(stored_total),2)
        else:
            total_due=round(float(loan['amount'])*(1+float(loan['interest_rate'])/100*int(loan['duration_months'])/12),2)
        status='repaid' if paid+1e-6>=total_due else 'active'
        conn.execute('UPDATE loans SET status=?, updated_at=? WHERE id=?',(status,now_iso(),loan_id))
        conn.execute('INSERT INTO transactions(member_id,kind,amount,status,details,created_at) VALUES(?,?,?,?,?,?)',(loan['member_id'],'loan_repayment',amount,status,f'Remboursement prêt #{loan_id}',now_iso()))
        conn.commit()
        return {'member_id':loan['member_id'],'status':status,'paid':float(paid),'total_due':total_due}
    finally:
        conn.close()

def delete_member(member_id):
    """Supprime un membre et toutes ses données associées (admin)."""
    conn=get_conn()
    try:
        m=conn.execute('SELECT id FROM members WHERE id=?',(member_id,)).fetchone()
        if not m:
            return False
        conn.execute('DELETE FROM repayments WHERE loan_id IN (SELECT id FROM loans WHERE member_id=?)',(member_id,))
        for table in ('loans','savings','transactions','agent_logs','face_events',
                      'face_provider_templates','face_templates'):
            conn.execute('DELETE FROM '+table+' WHERE member_id=?',(member_id,))
        conn.execute('DELETE FROM members WHERE id=?',(member_id,))
        conn.commit()
        return True
    finally:
        conn.close()

def dashboard_stats():
    conn=get_conn()
    try:
        members=conn.execute('SELECT COUNT(*) c FROM members').fetchone()['c']
        savings=conn.execute("SELECT COALESCE(SUM(CASE WHEN type='deposit' THEN amount ELSE -amount END),0) t FROM savings").fetchone()['t']
        active=conn.execute("SELECT COUNT(*) c, COALESCE(SUM(amount),0) s FROM loans WHERE status IN ('active','approved')").fetchone()
        pending=conn.execute("SELECT COUNT(*) c FROM loans WHERE status='pending'").fetchone()['c']
        late=conn.execute("SELECT COUNT(*) c FROM members WHERE risk_profile='retard_recent'").fetchone()['c']
        face_scans=conn.execute("SELECT COUNT(*) c FROM face_events WHERE kind='identify'").fetchone()['c']
        face_enrollments=conn.execute("SELECT COUNT(*) c FROM face_events WHERE kind='enroll'").fetchone()['c']
        tx=conn.execute('SELECT t.*, m.full_name FROM transactions t JOIN members m ON m.id=t.member_id ORDER BY t.created_at DESC, t.id DESC LIMIT 10').fetchall()
        faces=conn.execute(
            'SELECT f.*, m.full_name FROM face_events f LEFT JOIN members m ON m.id=f.member_id '
            'ORDER BY f.created_at DESC, f.id DESC LIMIT 10'
        ).fetchall()
        activity=[dict(x) for x in tx if x['kind'] != 'face_enrolled']
        for f in faces:
            failed = f['kind'] == 'identify' and not f['matched']
            activity.append({
                'id': 'face-%s' % f['id'],
                'kind': 'face_enrolled' if f['kind'] == 'enroll' else 'face_identified',
                'amount': None,
                'status': 'completed' if not failed else 'unmatched',
                'details': (
                    'Face ID enrôlée' if f['kind'] == 'enroll'
                    else ('Scan facial sans correspondance' if failed else 'Scan facial réussi')
                ),
                'full_name': f['full_name'],
                'created_at': f['created_at'],
            })
        activity.sort(key=lambda x: (x.get('created_at') or '', str(x.get('id'))), reverse=True)
        return {
            'members':members,'savings_total':float(savings or 0),'active_loans':active['c'],'active_loans_amount':float(active['s'] or 0),
            'pending_loans':pending,'late_profiles':late,
            'face_scans':face_scans,'face_enrollments':face_enrollments,
            'recent_transactions':activity[:10]
        }
    finally:
        conn.close()
