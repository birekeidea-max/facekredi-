from ..services.llm import chat_json

def run(member_summary, simulation):
    m=member_summary['member']
    loans=member_summary['loans']
    balance=member_summary['savings_balance']
    repaid=sum(1 for l in loans if l['status']=='repaid')
    active=sum(1 for l in loans if l['status'] in ('active','approved','pending'))
    late=m['risk_profile']=='retard_recent'
    fallback={
        'agent':'credit_risk',
        'recommendation': simulation['recommendation'],
        'risk_level': simulation['risk_level'],
        'risk_score': simulation['risk_score'],
        'suggested_amount': simulation['suggested_amount'],
        'suggested_duration_months': simulation['duration_months'],
        'interest_rate': simulation['interest_rate'],
        'explanation': [
            f"Épargne disponible: {balance:.2f} USD.",
            f"Prêts remboursés: {repaid}, prêts actifs/en cours: {active}.",
            "Retard récent détecté: prudence." if late else "Aucun retard récent signalé.",
            "La décision finale appartient à l'opérateur humain."
        ],
        'attention_points': ([ 'Vérifier régularité des revenus', 'Limiter le montant initial' ] + (['Retard récent à clarifier'] if late else []))
    }
    return chat_json(
        'Tu es Agent Evaluation Credit microfinance. Donne recommandation explicable, prudente. Ne jamais approuver automatiquement.',
        {'member':m,'savings_balance':balance,'loans':loans,'simulation':simulation}, fallback
    )
