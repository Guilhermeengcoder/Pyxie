# =============================================================
# core/memoria_voz.py — Memória de longo prazo do modo voz
#
# Usa a tabela memory_records (a mesma do chat de texto).
# Tudo que sai daqui vai ao Gemini, que no plano gratuito pode
# reter prompts: por isso só categorias liberadas, confiança
# alta e nada que pareça senha ou chave.
# =============================================================

from core import memory_json
from core.filtro_segredos import detectar_segredos
from core.memory import manager, storage
from core.memory.models import Memory, MemoryOrigin

CATEGORIAS_VOZ = ("profile", "preference", "project", "technical_interest")
CONFIANCA_MIN = 0.8
MAX_ITENS = 25
MAX_CHARS = 2500
MAX_TEXTO = 400


def _limpo(texto) -> str:
    return " ".join(str(texto or "").split())


def _liberada(m) -> bool:
    return (
        m.category.value in CATEGORIAS_VOZ
        and m.confidence >= CONFIANCA_MIN
        and not detectar_segredos(m.content)
    )


def bloco_para_live() -> str:
    """Lembranças para a instrução da Live ('' se não houver ou se o banco falhar)."""
    try:
        itens = storage.listar(limite=80)
    except Exception as e:
        print(f"[memória voz] leitura falhou: {e}")
        return ""

    linhas, total = [], 0
    for m in itens:
        if not _liberada(m):
            continue
        linha = "- " + _limpo(m.content)
        if len(linhas) >= MAX_ITENS or total + len(linha) > MAX_CHARS:
            break
        linhas.append(linha)
        total += len(linha) + 1

    return "\n".join(linhas)


def lembrar(texto, categoria=None, chat_id=None) -> str:
    """Grava um fato pedido pelo usuário. Devolve o texto que vai ao modelo."""
    texto = _limpo(texto)[:MAX_TEXTO]
    if not texto:
        return "Não entendi o que guardar."

    if detectar_segredos(texto) or memory_json._SENSIVEL.search(texto):
        return "Não guardo senhas, tokens ou chaves."

    if categoria not in CATEGORIAS_VOZ:
        categoria = "preference"

    memoria = Memory(
        content=texto,
        category=categoria,
        origin=MemoryOrigin.EXPLICIT_USER,
        confidence=1.0,
        importance=4,
        source_id=chat_id,
    )

    relacao, relacionada = "NEW", None
    try:
        decisao = manager.analisar_memoria(memoria)
        relacao = decisao.get("relation")
        relacionada = decisao.get("related_memory_id")
    except Exception as e:
        print(f"[memória voz] análise falhou, gravando direto: {e}")

    try:
        if relacao == "DUPLICATE":
            return "Eu já sabia disso."

        # Pedido explícito do usuário vale mais que o que já estava guardado.
        if relacao in ("UPDATE", "CONTRADICTION") and relacionada:
            storage.substituir(relacionada, memoria)
            return "Atualizei o que eu sabia."

        storage.salvar(memoria)
        return "Guardado."
    except Exception as e:
        print(f"[memória voz] gravação falhou: {e}")
        return "Não consegui guardar agora."


def buscar(consulta) -> str:
    consulta = _limpo(consulta)[:200]
    if not consulta:
        return "Diga o que procurar."

    try:
        itens = storage.buscar_por_texto(consulta, limite=8)
    except Exception as e:
        print(f"[memória voz] busca falhou: {e}")
        return "Não consegui consultar a memória agora."

    itens = [m for m in itens if _liberada(m)][:5]
    if not itens:
        return "Não encontrei nada sobre isso na memória."

    return "; ".join(_limpo(m.content) for m in itens)