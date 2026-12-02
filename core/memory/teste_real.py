# python -m core.memory.teste_real
# Teste de integração real: NÃO grava nada no banco.
from dotenv import load_dotenv
load_dotenv()

from core.memory import learner, manager, storage

FRASE = "Estou desenvolvendo a PYXIE em Python e quero que ela rode num Raspberry Pi."
RESPOSTA = "Legal! Um Raspberry Pi é uma boa escolha para rodar a PYXIE."

print("=== 1. Extração (Cloudflare) ===")
analise = learner.analisar_conversa([
    {"role": "user", "content": FRASE},
    {"role": "assistant", "content": RESPOSTA},
])
print("modelo:", analise["modelo"], "| latência:", analise["latencia_ms"], "ms")
print("uso:", analise["uso"])
print(f"extraídas={analise['total_extraidas']} válidas={analise['total_validas']}")

for m in analise["memorias"]:
    print(f"\n- [{m.category.value}] imp={m.importance} conf={m.confidence}")
    print(f"  {m.content}  tags={m.tags}")

print("\n=== 2. Banco (Postgres) ===")
try:
    print("memórias ativas no banco:", storage.contar())
except Exception as e:
    print("FALHA no Postgres:", e)

print("\n=== 3. Classificação (validator + Cloudflare) ===")
for m in analise["memorias"]:
    try:
        d = manager.analisar_memoria(m)
        print(f"- {d['relation']} | relacionada={d['related_memory_id']} "
              f"| correspondências={d['correspondencias_encontradas']}")
        print(f"  motivo: {d['reason']}")
        print(f"  via: {d['modelo']} | neurons={d['uso']['neurons']}")
    except Exception as e:
        print("FALHA na classificação:", e)