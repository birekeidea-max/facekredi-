from ..services.llm import chat_json

def run(face_result, member_summary):
    member = member_summary['member'] if member_summary else None
    has_face = bool(face_result.get('match'))
    ambiguous = bool(face_result.get('ambiguous'))
    best = face_result.get('best')
    if member and has_face:
        status='verifie'
        message=f"Identité confirmée pour {member['full_name']}."
        next_step='Continuer vers épargne, prêt ou historique.'
        flags=[]
    elif ambiguous:
        status='a_verifier'
        message="Visage détecté mais correspondance ambiguë. Vérification humaine requise."
        next_step='Demander une pièce ou refaire la capture.'
        flags=['ambiguite_biometrique']
    elif best and best.get('score',0)>0.65:
        status='a_verifier'
        message="Score facial insuffisant pour authentification automatique."
        next_step='Refaire la capture avec meilleure lumière / liveness.'
        flags=['score_insuffisant']
    else:
        status='nouveau_ou_inconnu'
        message="Aucune correspondance fiable. Possible nouvel enrôlement ou tentative inconnue."
        next_step='Créer un profil ou vérifier l\'identité.'
        flags=['inconnu']
    fallback={
        'agent':'kyc','status':status,'message':message,'next_step':next_step,'flags':flags,
        'confidence': best.get('score') if best else 0,
    }
    return chat_json(
        'Tu es Agent KYC microfinance. Tu analyses reconnaissance faciale et profil. Sois prudent, explicable, court.',
        {'face_result':face_result,'member':member}, fallback
    )
