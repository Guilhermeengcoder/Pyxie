import cv2
import mediapipe as mp
from gestos import detect_gesto
from actions import ACTION_MAP

# ---------------------------------------------
# Configuração do MediaPipe Pose
# ---------------------------------------------
mp_pose = mp.solutions.pose
pose = mp_pose.Pose(
    static_image_mode=False,
    model_complexity=1,
    min_detection_confidence=0.5,
    min_tracking_confidence=0.5
)

# ---------------------------------------------
# Função que faz a ponte entre gesto e ação
# ---------------------------------------------
def executar_acao(gesto):
    if gesto in ACTION_MAP:
        print(f"Ação: {gesto}")
        ACTION_MAP[gesto]()

# ---------------------------------------------
# Loop principal
# ---------------------------------------------
cap = cv2.VideoCapture(0)

while True:
    ret, frame = cap.read()
    if not ret:
        break

    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    results = pose.process(rgb)

    if results.pose_landmarks:
        # Desenhar landmarks (opcional)
        mp.solutions.drawing_utils.draw_landmarks(
            frame, results.pose_landmarks, mp_pose.POSE_CONNECTIONS
        )

        gesto = detect_gesto(results.pose_landmarks)
        if gesto:
            executar_acao(gesto)

    cv2.imshow("Gestos", frame)
    if cv2.waitKey(1) & 0xFF == 27:   # ESC
        break

cap.release()
cv2.destroyAllWindows()