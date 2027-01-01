
import asyncio
import json
import os
import secrets
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect


router = APIRouter()

TEMPO_AUTENTICACAO = 10
QUADRO_MAX_BYTES = 512 * 1024
TEMPO_QUADRO_ATIVO = 2.0
INTERVALO_VISUALIZACAO = 0.05

GESTOS_VALIDOS = {
    "mao_fechada": 0,
    "dedos_1": 1,
    "dedos_2": 2,
    "dedos_3": 3,
    "dedos_4": 4,
    "mao_aberta": 5,
}

MAOS_VALIDAS = {
    "Left",
    "Right",
}

# Mantém somente o quadro mais recente.
# Não há histórico nem armazenamento em disco.
ULTIMO_QUADRO_JPEG = None
ULTIMO_QUADRO_RECEBIDO_EM = None
TOTAL_QUADROS_RECEBIDOS = 0
AGENTE_CONECTADO = False


def validar_evento_gesto(mensagem):
    if not isinstance(mensagem, dict):
        return False

    gesto = mensagem.get("gesture")
    mao = mensagem.get("hand")
    dedos = mensagem.get("fingers")

    if not isinstance(gesto, str):
        return False

    if not isinstance(mao, str):
        return False

    if mao not in MAOS_VALIDAS:
        return False

    if isinstance(dedos, bool) or not isinstance(dedos, int):
        return False

    if gesto not in GESTOS_VALIDOS:
        return False

    if not 0 <= dedos <= 5:
        return False

    return GESTOS_VALIDOS[gesto] == dedos


def validar_quadro_jpeg(quadro):
    if not isinstance(quadro, bytes):
        return False

    if len(quadro) < 4 or len(quadro) > QUADRO_MAX_BYTES:
        return False

    return (
        quadro.startswith(b"\xff\xd8")
        and quadro.endswith(b"\xff\xd9")
    )


async def autenticar_websocket(websocket, variavel_token):
    esperado = (os.getenv(variavel_token) or "").strip()

    if not esperado:
        await websocket.close(
            code=1011,
            reason="Credencial não configurada.",
        )
        return False

    try:
        mensagem = await asyncio.wait_for(
            websocket.receive_json(),
            timeout=TEMPO_AUTENTICACAO,
        )

    except asyncio.TimeoutError:
        await websocket.close(
            code=1008,
            reason="Tempo de autenticação expirado.",
        )
        return False

    except (WebSocketDisconnect, ValueError):
        return False

    if not isinstance(mensagem, dict):
        await websocket.close(
            code=1008,
            reason="Mensagem inválida.",
        )
        return False

    token_enviado = mensagem.get("token")

    autenticado = (
        mensagem.get("type") == "authenticate"
        and isinstance(token_enviado, str)
        and secrets.compare_digest(token_enviado, esperado)
    )

    if not autenticado:
        await websocket.close(
            code=1008,
            reason="Autenticação recusada.",
        )
        return False

    return True


@router.websocket("/ws/agent")
async def conectar_agente(websocket: WebSocket):
    global ULTIMO_QUADRO_JPEG
    global ULTIMO_QUADRO_RECEBIDO_EM
    global TOTAL_QUADROS_RECEBIDOS
    global AGENTE_CONECTADO

    await websocket.accept()

    autenticado = await autenticar_websocket(
        websocket,
        "PYXIE_AGENT_TOKEN",
    )

    if not autenticado:
        return

    AGENTE_CONECTADO = True
    ULTIMO_QUADRO_JPEG = None
    ULTIMO_QUADRO_RECEBIDO_EM = None

    await websocket.send_json({
        "type": "authenticated",
        "status": "connected",
        "agent": "pyxie-local",
    })

    print("[PYXIE API] Agente local autenticado.")

    try:
        while True:
            mensagem = await websocket.receive()

            if mensagem["type"] == "websocket.disconnect":
                break

            # ---------------------------------
            # QUADROS JPEG BINÁRIOS
            # ---------------------------------

            quadro = mensagem.get("bytes")

            if quadro is not None:
                if not validar_quadro_jpeg(quadro):
                    await websocket.send_json({
                        "type": "error",
                        "message": "Quadro JPEG inválido ou acima do limite.",
                    })
                    continue

                ULTIMO_QUADRO_JPEG = quadro
                ULTIMO_QUADRO_RECEBIDO_EM = time.monotonic()
                TOTAL_QUADROS_RECEBIDOS += 1

                if TOTAL_QUADROS_RECEBIDOS == 1:
                    print(
                        "[PYXIE API] Primeiro quadro da câmera recebido."
                    )

                elif TOTAL_QUADROS_RECEBIDOS % 50 == 0:
                    print(
                        f"[PYXIE API] Quadros recebidos: "
                        f"{TOTAL_QUADROS_RECEBIDOS}"
                    )

                continue

            # ---------------------------------
            # MENSAGENS JSON
            # ---------------------------------

            texto = mensagem.get("text")

            if texto is None:
                continue

            try:
                dados = json.loads(texto)

            except (json.JSONDecodeError, TypeError):
                await websocket.send_json({
                    "type": "error",
                    "message": "Mensagem JSON inválida.",
                })
                continue

            if not isinstance(dados, dict):
                await websocket.send_json({
                    "type": "error",
                    "message": "Formato de mensagem inválido.",
                })
                continue

            tipo = dados.get("type")

            # ---------------------------------
            # HEARTBEAT
            # ---------------------------------

            if tipo == "ping":
                await websocket.send_json({
                    "type": "pong",
                })

            # ---------------------------------
            # STATUS
            # ---------------------------------

            elif tipo == "status":
                await websocket.send_json({
                    "type": "status_ack",
                    "status": "connected",
                })

            # ---------------------------------
            # EVENTOS GESTUAIS
            # ---------------------------------

            elif tipo == "gesture_event":

                if not validar_evento_gesto(dados):
                    await websocket.send_json({
                        "type": "error",
                        "message": "Evento gestual inválido.",
                    })
                    continue

                gesto = dados["gesture"]
                mao = dados["hand"]
                dedos = dados["fingers"]

                print(
                    f"[PYXIE API] Gesto recebido: "
                    f"{gesto} | Mão: {mao} | Dedos: {dedos}"
                )

                await websocket.send_json({
                    "type": "gesture_ack",
                    "gesture": gesto,
                    "hand": mao,
                    "fingers": dedos,
                    "status": "received",
                })

            # ---------------------------------
            # TIPOS NÃO AUTORIZADOS
            # ---------------------------------

            else:
                await websocket.send_json({
                    "type": "error",
                    "message": "Tipo de mensagem não autorizado.",
                })

    except WebSocketDisconnect:
        print("[PYXIE API] Agente local desconectado.")

    finally:
        AGENTE_CONECTADO = False
        ULTIMO_QUADRO_JPEG = None
        ULTIMO_QUADRO_RECEBIDO_EM = None


@router.websocket("/ws/agent/view")
async def visualizar_agente(websocket: WebSocket):
    await websocket.accept()

    autenticado = await autenticar_websocket(
        websocket,
        "PYXIE_TOKEN",
    )

    if not autenticado:
        return

    await websocket.send_json({
        "type": "authenticated",
        "status": "connected",
        "channel": "agent_view",
    })

    print("[PYXIE API] Interface conectada à visualização do agente.")

    ultimo_contador_enviado = -1
    ultimo_status_enviado = None

    try:
        while True:
            agora = time.monotonic()

            conectado = AGENTE_CONECTADO
            quadro = ULTIMO_QUADRO_JPEG
            recebido_em = ULTIMO_QUADRO_RECEBIDO_EM
            contador = TOTAL_QUADROS_RECEBIDOS

            quadro_recente = (
                recebido_em is not None
                and agora - recebido_em <= TEMPO_QUADRO_ATIVO
            )

            if not conectado:
                status = "offline"

            elif quadro is None or not quadro_recente:
                status = "waiting"

            else:
                status = "online"

            if status != ultimo_status_enviado:
                await websocket.send_json({
                    "type": "agent_status",
                    "status": status,
                })

                ultimo_status_enviado = status

            if (
                status == "online"
                and quadro is not None
                and contador != ultimo_contador_enviado
            ):
                await websocket.send_bytes(quadro)
                ultimo_contador_enviado = contador

            await asyncio.sleep(INTERVALO_VISUALIZACAO)

    except (WebSocketDisconnect, RuntimeError):
        print(
            "[PYXIE API] Interface desconectada "
            "da visualização do agente."
        )
