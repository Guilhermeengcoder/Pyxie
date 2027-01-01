
"""
Agente local de reconhecimento de gestos da PYXIE.

Integra:
- Captura da webcam com MediaPipe Tasks.
- Classificação e estabilização dos gestos.
- Identificação corrigida das mãos.
- Fila compartilhada de eventos.
- Transmissão dos quadros processados em JPEG.
- Comunicação com a API PYXIE via WebSocket.

As ações do Windows permanecem desabilitadas por padrão.
"""

from __future__ import annotations

import argparse
import asyncio
import queue
import sys
import threading
import time
from pathlib import Path

import cv2
import mediapipe as mp


BASE_DIR = Path(__file__).resolve().parent
BASE_PROJETO = BASE_DIR.parent

if str(BASE_PROJETO) not in sys.path:
    sys.path.insert(0, str(BASE_PROJETO))

from gestos import ClassificadorGestos, desenhar_mao
from actions import executar_acao
from agente_local.cliente import iniciar_agente


MODELO_PADRAO = BASE_DIR / "models" / "hand_landmarker.task"

INTERVALO_TRANSMISSAO_QUADRO = 0.2
LARGURA_MAXIMA_QUADRO = 960
QUALIDADE_JPEG = 65
LIMITE_QUADRO_BYTES = 512 * 1024


def argumentos() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Agente local da PYXIE."
    )

    parser.add_argument(
        "--modelo",
        type=Path,
        default=MODELO_PADRAO,
        help="Caminho para hand_landmarker.task.",
    )

    parser.add_argument(
        "--camera",
        type=int,
        default=0,
        help="Índice da webcam.",
    )

    parser.add_argument(
        "--executar-acoes",
        action="store_true",
        help="Permite executar os atalhos de actions.py.",
    )

    parser.add_argument(
        "--maos",
        type=int,
        choices=(1, 2),
        default=2,
        help="Quantidade máxima de mãos detectadas.",
    )

    return parser.parse_args()


def criar_landmarker(caminho_modelo: Path, quantidade_maos: int):
    if not caminho_modelo.is_file():
        raise FileNotFoundError(
            f"Modelo não encontrado: {caminho_modelo}\n"
            "Coloque hand_landmarker.task em models/."
        )

    opcoes = mp.tasks.vision.HandLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(
            model_asset_path=str(caminho_modelo)
        ),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        num_hands=quantidade_maos,
        min_hand_detection_confidence=0.55,
        min_hand_presence_confidence=0.55,
        min_tracking_confidence=0.55,
    )

    return mp.tasks.vision.HandLandmarker.create_from_options(opcoes)


def abrir_camera(indice: int):
    camera = cv2.VideoCapture(indice, cv2.CAP_DSHOW)

    if not camera.isOpened():
        camera.release()
        camera = cv2.VideoCapture(indice)

    if not camera.isOpened():
        raise RuntimeError(
            f"Não foi possível abrir a webcam de índice {indice}."
        )

    camera.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    camera.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)

    return camera


def corrigir_lateralidade(handedness_detectado: str) -> str:
    inversao = {
        "Left": "Right",
        "Right": "Left",
    }

    return inversao.get(
        handedness_detectado,
        handedness_detectado,
    )


def publicar_quadro(
    frame,
    fila_quadros: queue.Queue,
) -> bool:
    """
    Codifica o quadro processado em JPEG e conserva
    somente a imagem mais recente na fila.
    """

    altura, largura = frame.shape[:2]

    if largura > LARGURA_MAXIMA_QUADRO:
        escala = LARGURA_MAXIMA_QUADRO / largura

        nova_largura = LARGURA_MAXIMA_QUADRO
        nova_altura = int(altura * escala)

        imagem = cv2.resize(
            frame,
            (nova_largura, nova_altura),
            interpolation=cv2.INTER_AREA,
        )

    else:
        imagem = frame

    sucesso, buffer = cv2.imencode(
        ".jpg",
        imagem,
        [
            cv2.IMWRITE_JPEG_QUALITY,
            QUALIDADE_JPEG,
        ],
    )

    if not sucesso:
        return False

    quadro = buffer.tobytes()

    if len(quadro) > LIMITE_QUADRO_BYTES:
        return False

    try:
        fila_quadros.put_nowait(quadro)

    except queue.Full:
        try:
            fila_quadros.get_nowait()
            fila_quadros.task_done()

        except queue.Empty:
            pass

        try:
            fila_quadros.put_nowait(quadro)

        except queue.Full:
            return False

    return True


def executar_captura(
    args: argparse.Namespace,
    fila_eventos: queue.Queue,
    fila_quadros: queue.Queue,
    encerrar: threading.Event,
) -> int:

    classificador = ClassificadorGestos()
    acoes_habilitadas = bool(args.executar_acoes)

    try:
        camera = abrir_camera(args.camera)

    except Exception as erro:
        print(f"[camera] {erro}")
        return 1

    inicio = time.monotonic()
    ultimo_timestamp_ms = -1
    ultimo_envio_quadro = 0.0

    print("[PYXIE Gestos] Webcam iniciada.")
    print("[PYXIE Gestos] ESC encerra.")
    print("[PYXIE Gestos] Transmissão de vídeo: 5 FPS.")
    print(
        f"[PYXIE Gestos] Atalhos: "
        f"{'HABILITADOS' if acoes_habilitadas else 'DESABILITADOS'}"
    )

    try:
        with criar_landmarker(args.modelo, args.maos) as landmarker:

            while not encerrar.is_set():

                ok, frame = camera.read()

                if not ok:
                    print("[camera] Falha ao capturar imagem.")
                    break

                frame = cv2.flip(frame, 1)

                rgb = cv2.cvtColor(
                    frame,
                    cv2.COLOR_BGR2RGB,
                )

                imagem_mp = mp.Image(
                    image_format=mp.ImageFormat.SRGB,
                    data=rgb,
                )

                timestamp_ms = int(
                    (time.monotonic() - inicio) * 1000
                )

                timestamp_ms = max(
                    timestamp_ms,
                    ultimo_timestamp_ms + 1,
                )

                ultimo_timestamp_ms = timestamp_ms

                resultado = landmarker.detect_for_video(
                    imagem_mp,
                    timestamp_ms,
                )

                maos_visiveis = set()

                if resultado.hand_landmarks:

                    for indice, pontos in enumerate(
                        resultado.hand_landmarks
                    ):

                        if (
                            not resultado.handedness
                            or indice >= len(resultado.handedness)
                        ):
                            continue

                        handedness_detectado = (
                            resultado.handedness[indice][0].category_name
                        )

                        handedness = corrigir_lateralidade(
                            handedness_detectado
                        )

                        if handedness not in ("Left", "Right"):
                            continue

                        maos_visiveis.add(handedness)

                        gesto = classificador.classificar(
                            pontos,
                            handedness,
                        )

                        desenhar_mao(frame, pontos)

                        if gesto:

                            cv2.putText(
                                frame,
                                f"{handedness}: {gesto}",
                                (20, 40 + indice * 35),
                                cv2.FONT_HERSHEY_SIMPLEX,
                                0.8,
                                (40, 220, 80),
                                2,
                                cv2.LINE_AA,
                            )

                        evento = classificador.obter_evento_confirmado(
                            handedness,
                            gesto,
                        )

                        if evento is not None:
                            fila_eventos.put(evento)

                            print(
                                f"[PYXIE Gestos] Evento gerado: "
                                f"{evento['gesture']} | "
                                f"Mão: {evento['hand']} | "
                                f"Dedos: {evento['fingers']}"
                            )

                        acao = classificador.obter_acao_confirmada(
                            indice,
                            gesto,
                        )

                        if acao and acoes_habilitadas:
                            executar_acao(acao)

                for mao in ("Left", "Right"):
                    if mao not in maos_visiveis:
                        classificador.limpar_identificador(mao)

                classificador.atualizar_maos_visiveis(
                    len(resultado.hand_landmarks or [])
                )

                estado = (
                    "AÇÕES ATIVAS"
                    if acoes_habilitadas
                    else "SOMENTE DETECÇÃO"
                )

                cor = (
                    (40, 60, 230)
                    if acoes_habilitadas
                    else (230, 180, 40)
                )

                cv2.putText(
                    frame,
                    estado,
                    (20, frame.shape[0] - 25),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    cor,
                    2,
                    cv2.LINE_AA,
                )

                # Transmite somente o quadro mais recente,
                # respeitando o limite de 5 quadros por segundo.
                agora = time.monotonic()

                if (
                    agora - ultimo_envio_quadro
                    >= INTERVALO_TRANSMISSAO_QUADRO
                ):
                    if publicar_quadro(frame, fila_quadros):
                        ultimo_envio_quadro = agora

                cv2.imshow(
                    "PYXIE - Controle por Gestos (ESC para sair)",
                    frame,
                )

                tecla = cv2.waitKey(1) & 0xFF

                if tecla == 27:
                    break

                if (
                    tecla in (ord("a"), ord("A"))
                    and args.executar_acoes
                ):
                    acoes_habilitadas = not acoes_habilitadas

                    print(
                        f"[acoes] "
                        f"{'Habilitadas' if acoes_habilitadas else 'Desabilitadas'}"
                    )

    except KeyboardInterrupt:
        print("\n[PYXIE Gestos] Encerrado pelo teclado.")

    except Exception as erro:
        print(
            f"[PYXIE Gestos] Erro: "
            f"{type(erro).__name__}: {erro}"
        )
        return 1

    finally:
        encerrar.set()
        camera.release()
        cv2.destroyAllWindows()

    print("[PYXIE Gestos] Recursos liberados.")

    return 0


async def executar_integracao(args: argparse.Namespace) -> int:
    fila_eventos = queue.Queue()
    fila_quadros = queue.Queue(maxsize=1)
    encerrar = threading.Event()

    print("[PYXIE] Iniciando agente integrado.")
    print("[PYXIE] Comunicação com a API em inicialização.")

    tarefa_camera = asyncio.create_task(
        asyncio.to_thread(
            executar_captura,
            args,
            fila_eventos,
            fila_quadros,
            encerrar,
        )
    )

    tarefa_agente = asyncio.create_task(
        iniciar_agente(
            fila_eventos,
            fila_quadros,
        )
    )

    try:
        concluidas, _ = await asyncio.wait(
            (tarefa_camera, tarefa_agente),
            return_when=asyncio.FIRST_COMPLETED,
        )

        encerrar.set()

        if tarefa_camera in concluidas:
            resultado = await tarefa_camera

            if not tarefa_agente.done():
                tarefa_agente.cancel()

            await asyncio.gather(
                tarefa_agente,
                return_exceptions=True,
            )

            return resultado

        if not tarefa_camera.done():
            resultado = await tarefa_camera
        else:
            resultado = tarefa_camera.result()

        return resultado

    except asyncio.CancelledError:
        encerrar.set()
        tarefa_agente.cancel()
        raise

    finally:
        encerrar.set()

        if not tarefa_agente.done():
            tarefa_agente.cancel()

        await asyncio.gather(
            tarefa_agente,
            return_exceptions=True,
        )


def main() -> int:
    args = argumentos()

    try:
        return asyncio.run(
            executar_integracao(args)
        )

    except KeyboardInterrupt:
        print("\n[PYXIE] Encerrado pelo usuário.")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
