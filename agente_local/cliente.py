
import argparse
import asyncio
import json
import os
import queue
from pathlib import Path

from dotenv import load_dotenv
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed


BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

URL_API = "ws://127.0.0.1:8000/ws/agent"

INTERVALO_HEARTBEAT = 15
TEMPO_RESPOSTA = 10
INTERVALO_INICIAL = 2
INTERVALO_MAXIMO = 30
INTERVALO_TRANSMISSAO = 0.01

LIMITE_QUADRO_BYTES = 512 * 1024

GESTOS_VALIDOS = {
    "mao_fechada": 0,
    "dedos_1": 1,
    "dedos_2": 2,
    "dedos_3": 3,
    "dedos_4": 4,
    "mao_aberta": 5,
}


class ErroAutenticacao(Exception):
    pass


async def receber_mensagem(websocket):
    resposta = await asyncio.wait_for(
        websocket.recv(),
        timeout=TEMPO_RESPOSTA,
    )

    if not isinstance(resposta, str):
        raise ConnectionError(
            "A API enviou uma resposta não textual inesperada."
        )

    mensagem = json.loads(resposta)

    if not isinstance(mensagem, dict):
        raise ConnectionError("Resposta inválida da API.")

    return mensagem


def validar_evento(evento):
    if not isinstance(evento, dict):
        return False

    gesto = evento.get("gesture")
    mao = evento.get("hand")
    dedos = evento.get("fingers")

    if gesto not in GESTOS_VALIDOS:
        return False

    if mao not in ("Left", "Right"):
        return False

    if isinstance(dedos, bool) or not isinstance(dedos, int):
        return False

    return GESTOS_VALIDOS[gesto] == dedos


def validar_quadro(quadro):
    if not isinstance(quadro, bytes):
        return False

    if len(quadro) < 4 or len(quadro) > LIMITE_QUADRO_BYTES:
        return False

    return (
        quadro.startswith(b"\xff\xd8")
        and quadro.endswith(b"\xff\xd9")
    )


async def enviar_dados(
    websocket,
    fila_eventos,
    fila_quadros,
):
    """
    Único emissor da conexão WebSocket.

    Prioriza eventos gestuais, transmite o quadro mais recente
    e envia heartbeat periodicamente.
    """

    proximo_heartbeat = (
        asyncio.get_running_loop().time()
        + INTERVALO_HEARTBEAT
    )

    while True:
        enviou = False

        # Eventos gestuais.
        try:
            evento = fila_eventos.get_nowait()

        except queue.Empty:
            evento = None

        if evento is not None:
            try:
                if not validar_evento(evento):
                    print("[AGENTE] Evento inválido descartado.")

                else:
                    await websocket.send(json.dumps({
                        "type": "gesture_event",
                        "gesture": evento["gesture"],
                        "hand": evento["hand"],
                        "fingers": evento["fingers"],
                    }))

                    print(
                        f"[AGENTE] Evento enviado: "
                        f"{evento['gesture']} | "
                        f"Mão: {evento['hand']} | "
                        f"Dedos: {evento['fingers']}"
                    )

                    enviou = True

            finally:
                fila_eventos.task_done()

        # Quadro mais recente.
        try:
            quadro = fila_quadros.get_nowait()

        except queue.Empty:
            quadro = None

        if quadro is not None:
            try:
                if validar_quadro(quadro):
                    await websocket.send(quadro)
                    enviou = True

                else:
                    print(
                        "[AGENTE] Quadro JPEG inválido descartado."
                    )

            finally:
                fila_quadros.task_done()

        # Heartbeat.
        agora = asyncio.get_running_loop().time()

        if agora >= proximo_heartbeat:
            await websocket.send(json.dumps({
                "type": "ping",
            }))

            proximo_heartbeat = (
                agora + INTERVALO_HEARTBEAT
            )

            enviou = True

        if not enviou:
            await asyncio.sleep(INTERVALO_TRANSMISSAO)


async def monitorar_respostas(websocket):
    """
    Único consumidor de mensagens recebidas pelo WebSocket.
    """

    while True:
        resposta = await receber_mensagem(websocket)

        tipo = resposta.get("type")

        if tipo == "pong":
            print("[AGENTE] Conexão ativa.")

        elif tipo == "gesture_ack":
            print(
                f"[AGENTE] API confirmou: "
                f"{resposta.get('gesture')} | "
                f"Mão: {resposta.get('hand')} | "
                f"Dedos: {resposta.get('fingers')}"
            )

        elif tipo == "status_ack":
            print("[AGENTE] Status confirmado pela API.")

        elif tipo == "error":
            print(
                f"[AGENTE] Erro informado pela API: "
                f"{resposta.get('message')}"
            )

        else:
            print(
                f"[AGENTE] Resposta não reconhecida: {resposta}"
            )


async def executar_sessao(
    websocket,
    token,
    fila_eventos,
    fila_quadros,
):
    await websocket.send(json.dumps({
        "type": "authenticate",
        "token": token,
    }))

    try:
        resposta = await receber_mensagem(websocket)

    except ConnectionClosed as erro:
        if erro.code == 1008:
            raise ErroAutenticacao(
                "Autenticação recusada."
            ) from erro

        raise

    if resposta.get("type") != "authenticated":
        raise ErroAutenticacao(
            "Resposta de autenticação inválida."
        )

    print("[AGENTE] Autenticação confirmada.")

    tarefas = [
        asyncio.create_task(
            enviar_dados(
                websocket,
                fila_eventos,
                fila_quadros,
            )
        ),
        asyncio.create_task(
            monitorar_respostas(websocket)
        ),
    ]

    try:
        await asyncio.gather(*tarefas)

    finally:
        for tarefa in tarefas:
            tarefa.cancel()

        await asyncio.gather(
            *tarefas,
            return_exceptions=True,
        )


async def iniciar_agente(
    fila_eventos=None,
    fila_quadros=None,
):
    token = (os.getenv("PYXIE_AGENT_TOKEN") or "").strip()

    if not token:
        print("[AGENTE] PYXIE_AGENT_TOKEN não encontrada.")
        return

    if fila_eventos is None:
        fila_eventos = queue.Queue()

    if fila_quadros is None:
        fila_quadros = queue.Queue(maxsize=1)

    intervalo = INTERVALO_INICIAL

    print("[AGENTE] Monitoramento iniciado.")
    print("[AGENTE] API:", URL_API)

    while True:
        try:
            print("[AGENTE] Conectando à API...")

            async with connect(
                URL_API,
                open_timeout=10,
                close_timeout=5,
                ping_interval=20,
                ping_timeout=10,
                max_size=LIMITE_QUADRO_BYTES,
            ) as websocket:

                print(
                    "[AGENTE] Conexão WebSocket estabelecida."
                )

                await executar_sessao(
                    websocket,
                    token,
                    fila_eventos,
                    fila_quadros,
                )

        except ErroAutenticacao as erro:
            print(f"[AGENTE] {erro}")
            print(
                "[AGENTE] Reconexão interrompida por segurança."
            )
            break

        except asyncio.CancelledError:
            raise

        except Exception as erro:
            print(
                f"[AGENTE] Conexão perdida: "
                f"{type(erro).__name__}: {erro}"
            )

        print(
            f"[AGENTE] Nova tentativa em {intervalo} segundos..."
        )

        await asyncio.sleep(intervalo)

        intervalo = min(
            intervalo * 2,
            INTERVALO_MAXIMO,
        )


def interpretar_argumentos():
    parser = argparse.ArgumentParser(
        description="Agente local da PYXIE."
    )

    parser.add_argument(
        "--teste-gesto",
        choices=list(GESTOS_VALIDOS.keys()),
        help="Envia um gesto simulado para a API.",
    )

    parser.add_argument(
        "--mao",
        choices=["Left", "Right"],
        default="Right",
        help="Mão utilizada no gesto simulado.",
    )

    return parser.parse_args()


if __name__ == "__main__":
    argumentos = interpretar_argumentos()

    fila_eventos = queue.Queue()
    fila_quadros = queue.Queue(maxsize=1)

    if argumentos.teste_gesto:
        fila_eventos.put({
            "gesture": argumentos.teste_gesto,
            "hand": argumentos.mao,
            "fingers": GESTOS_VALIDOS[
                argumentos.teste_gesto
            ],
        })

    try:
        asyncio.run(
            iniciar_agente(
                fila_eventos,
                fila_quadros,
            )
        )

    except KeyboardInterrupt:
        print("\n[AGENTE] Encerrado pelo usuário.")
