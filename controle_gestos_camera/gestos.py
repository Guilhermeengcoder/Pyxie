import mediapipe as mp
import cv2
import mediapipe
  

mp_pose = mp.solutions.pose
mp_drawing = mp.solutions.drawing_utils

# ---------- Gestos que vamos reconhecer ----------
# 1. Apertar mão → abrir janela
# 2. Mão aberta → fechar janela
# 3. Joelho‑para‑cima → próximo slide
# 4. Joelho‑para‑baixo → slide anterior
# 5. Olhar para a direita → zoom in
# 6. Olhar para a esquerda → zoom out
# (Para simplificar, usamos apenas landmarks de mão e ombro)

print("módulo mediapipe localizado em:", mediapipe.__file__)
print("atributos disponíveis:", [a for a in dir(mediapipe) if not a.startswith('_')])

GESTOS = {
    "aperto_mao":   "open_window",
    "mao_aberta":   "close_window",
    "joelho_up":    "next_slide",
    "joelho_down":  "prev_slide",
    "olhar_direita":"zoom_in",
    "olhar_esquerda":"zoom_out"
}

def _landmarks_to_dict(landmarks):
    """Converte lista de landmarks em dicionário por id."""
    return {lm.landmark_index: lm for lm in landmarks.landmark}

def detect_gesto(landmarks):
    """
    Recebe os landmarks do MediaPipe Pose e devolve o nome do gesto
    reconhecido (string) ou None.
    """
    lm = _landmarks_to_dict(landmarks)

    # 1. Mão aberta vs aperto
    hand_open = lm[mp_pose.PoseLandmark.RIGHT_INDEX.value].y > \
                lm[mp_pose.PoseLandmark.RIGHT_PIP.value].y
    if hand_open:
        return GESTOS["mao_aberta"]
    else:
        return GESTOS["aperto_mao"]

    # 2. Joelho
    # (implementação simples, pode ser refinada)
    # ...

    # 3. Olhar (direita/esquerda)
    # ...

    return None