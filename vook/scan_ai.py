"""Vook Scan · leitura assistida por IA (opcional, desligada por padrão).

Ativação: VOOK_SCAN_AI=1, ANTHROPIC_API_KEY definida e `pip install anthropic`.
A IA apenas SUGERE dados extraídos (função, empresa, período). Ela nunca aprova documentos,
nunca altera o nível de comprovação e nunca afirma autenticidade: a revisão humana continua obrigatória
e o trabalhador confirma os dados. Documentos de demonstração não são enviados (somente produção/homologação).
"""
import json
import os

import security

MODEL = os.environ.get("VOOK_SCAN_MODEL", "claude-opus-5-5")
SCHEMA = {
    "type": "object",
    "properties": {
        "funcao": {"type": "string"},
        "empresa": {"type": "string"},
        "periodo": {"type": "string"},
        "tipo_documento": {"type": "string"},
        "legivel": {"type": "boolean"},
        "observacao": {"type": "string"},
    },
    "required": ["funcao", "empresa", "periodo", "tipo_documento", "legivel", "observacao"],
    "additionalProperties": False,
}
PROMPT = (
    "Você ajuda a equipe da Vook, plataforma brasileira de empregos, a analisar uma evidência profissional enviada por um "
    "trabalhador (currículo, Carteira de Trabalho, contrato de prestação de serviços, declaração ou nota fiscal). "
    "Extraia somente o necessário para comprovar experiência: a função exercida, a empresa contratante e o período "
    "(ex.: 03/2021 a 08/2023). Não transcreva CPF, RG, endereço, salário, dados de saúde, filiação ou qualquer outro dado "
    "pessoal. Se houver mais de uma experiência, use a mais recente. Deixe vazio o que não estiver legível ou presente; "
    "não invente. Você não verifica autenticidade: em 'observacao', descreva em uma frase curta a qualidade da leitura "
    "ou inconsistências visíveis, sem conclusões sobre fraude."
)


def enabled():
    return os.environ.get("VOOK_SCAN_AI") == "1" and bool(os.environ.get("ANTHROPIC_API_KEY")) and not os.environ.get("VOOK_DEMO") == "1"


def extract(mime, payload):
    import base64
    import anthropic  # dependência opcional

    data = base64.standard_b64encode(payload).decode()
    block = ({"type": "document", "source": {"type": "base64", "media_type": "application/pdf", "data": data}}
             if mime == "application/pdf" else
             {"type": "image", "source": {"type": "base64", "media_type": mime, "data": data}})
    client = anthropic.Anthropic()
    response = client.beta.messages.create(
        model=MODEL,
        max_tokens=2000,
        output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
        # Se o modelo recusar por política de segurança, a API tenta automaticamente um modelo alternativo.
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=[{"role": "user", "content": [block, {"type": "text", "text": PROMPT}]}],
    )
    if response.stop_reason == "refusal":
        return None
    text = next((b.text for b in response.content if b.type == "text"), "")
    return json.loads(text) if text else None


def process_pending(connect, limit=5):
    """Sugere extração para evidências pendentes ainda não lidas. Falhas não afetam o fluxo manual."""
    if not enabled():
        return 0
    done = 0
    with connect() as db:
        pending = db.execute("""SELECT id,mime,payload FROM evidence WHERE status='pending' AND extracted='' AND extracted_by=''
            ORDER BY id LIMIT ?""", (limit,)).fetchall()
    for doc in pending:
        try:
            result = extract(doc["mime"], doc["payload"])
            fields = {k: result[k] for k in ("funcao", "empresa", "periodo") if result and result.get(k)}
            note = (result or {}).get("observacao", "") or ("Leitura recusada pela IA" if result is None else "")
            label = "IA · sugestão para revisão humana" + (f" · {note[:150]}" if note else "")
            with connect() as db:
                db.execute("UPDATE evidence SET extracted=?,extracted_by=? WHERE id=? AND extracted=''",
                           (json.dumps(fields, ensure_ascii=False) if fields else "", label, doc["id"]))
            done += 1
        except Exception as exc:  # noqa: BLE001 - qualquer erro mantém o fluxo manual
            security.log("scan_ai_error", evidence=doc["id"], error=type(exc).__name__)
            with connect() as db:
                db.execute("UPDATE evidence SET extracted_by='IA indisponível · revisão manual' WHERE id=? AND extracted_by=''", (doc["id"],))
    return done
