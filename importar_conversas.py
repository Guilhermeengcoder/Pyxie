import json, sys
from pathlib import Path
from core.brain import brain
from core.chat_session import ChatSession

simular = "--gravar" not in sys.argv

for arq in Path("data/stm").glob("*.json"):
    msgs = json.loads(arq.read_text(encoding="utf-8"))
    if not any("calculadora" in m["content"].lower() for m in msgs):
        continue
    sessao = ChatSession(arq.stem)
    for i in range(0, len(msgs), 8):
        bloco = [{"role": m["role"], "content": m["content"][:1500]} for m in msgs[i:i+8]]
        brain._aprender_conversa(bloco, sessao, simular)