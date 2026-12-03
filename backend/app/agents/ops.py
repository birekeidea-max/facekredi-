from ..services.llm import chat_json

def run(member_summary, event_type, event_payload):
    m=member_summary['member']
    name=m['full_name']
    if event_type=='savings_deposit':
        msg=f"Bonjour {name}, votre dépôt d'épargne de {event_payload.get('amount')} a bien été reçu. Merci pour votre confiance."
        summary=f"Dépôt épargne {event_payload.get('amount')} enregistré."
    elif event_type=='loan_request':
        msg=f"Bonjour {name}, votre demande de prêt de {event_payload.get('amount')} est en cours d'analyse. Un opérateur vous donnera la décision finale."
        summary=f"Demande prêt {event_payload.get('amount')} créée, en attente."
    elif event_type=='loan_approved':
        msg=f"Bonjour {name}, votre prêt #{event_payload.get('loan_id')} a été approuvé. Merci de respecter l'échéancier convenu."
        summary=f"Prêt #{event_payload.get('loan_id')} approuvé."
    elif event_type=='loan_repaid':
        msg=f"Bonjour {name}, nous confirmons votre remboursement de {event_payload.get('amount')} pour le prêt #{event_payload.get('loan_id')}. Merci."
        summary=f"Remboursement {event_payload.get('amount')} reçu pour prêt #{event_payload.get('loan_id')}."
    else:
        msg=f"Bonjour {name}, votre opération FaceKredi a été traitée."
        summary="Opération traitée."
    late=m['risk_profile']=='retard_recent'
    fallback={
        'agent':'ops_followup',
        'summary': summary,
        'client_message': msg,
        'follow_up_needed': late or event_type=='loan_request',
        'follow_up_actions': ([ 'Planifier rappel amical avant échéance' ] if late else []) + ([ 'Informer client du délai de décision' ] if event_type=='loan_request' else [])
    }
    return chat_json(
        'Tu es Agent Operationnel & Relance microfinance. Redige resume clair et message client poli, court.',
        {'member':m,'event_type':event_type,'event_payload':event_payload,'history':member_summary['transactions'][:5]}, fallback
    )
