import pyautogui

def open_window():
    """Simula o atalho Ctrl+N (ou qualquer outro que abra janela)."""
    pyautogui.hotkey('ctrl', 'n')

def close_window():
    """Simula Alt+F4."""
    pyautogui.hotkey('alt', 'f4')

def next_slide():
    """Simula a seta direita."""
    pyautogui.press('right')

def prev_slide():
    """Simula a seta esquerda."""
    pyautogui.press('left')

def zoom_in():
    """Simula Ctrl+PgUp."""
    pyautogui.hotkey('ctrl', 'pgup')

def zoom_out():
    """Simula Ctrl+PgDn."""
    pyautogui.hotkey('ctrl', 'pgdn')

# Mapa de string -> função
ACTION_MAP = {
    'open_window': open_window,
    'close_window': close_window,
    'next_slide': next_slide,
    'prev_slide': prev_slide,
    'zoom_in': zoom_in,
    'zoom_out': zoom_out
}