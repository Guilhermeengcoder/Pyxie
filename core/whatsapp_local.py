# Roda SÓ no PC (usado pelo agente_local.py). Não importar no servidor.
import os
import time

MAX_POR_HORA = 10
_enviados = []


def enviar(texto: str):
    """Devolve (ok, motivo). Não confirma entrega: só automatiza o envio."""
    grupo = (os.getenv("WHATSAPP_GRUPO_ID") or "").strip()
    if not grupo:
        return False, "WHATSAPP_GRUPO_ID não configurado"

    texto = str(texto or "").strip()[:1000]
    if not texto:
        return False, "mensagem vazia"

    agora = time.time()
    _enviados[:] = [t for t in _enviados if agora - t < 3600]
    if len(_enviados) >= MAX_POR_HORA:
        return False, "limite de mensagens por hora"

    try:
        import pywhatkit  # import tardio
        pywhatkit.sendwhatmsg_to_group_instantly(
            grupo, texto, wait_time=20, tab_close=True, close_time=3
        )
    except Exception as e:
        return False, str(e)[:100]

    _enviados.append(agora)
    return True, ""