"""Rode na raiz da PYXIE:  python corrigir_conversa.py
Tudo ou nada: se um trecho não for encontrado, nenhum arquivo é alterado.
Cada arquivo alterado ganha uma cópia .antes
"""
import ast
from pathlib import Path

arquivos, falhas = {}, []


def ler(nome):
    if nome not in arquivos:
        bruto = Path(nome).read_bytes().decode("utf-8")
        arquivos[nome] = [bruto.replace("\r\n", "\n"), "\r\n" in bruto]
    return arquivos[nome][0]


def trocar(nome, inicio, novo, fim=None):
    """Troca de `inicio` até `fim` (inclusive) por `novo`."""
    texto = ler(nome)
    if texto.count(inicio) != 1:
        falhas.append(f"{nome}: {inicio.strip()[:60]!r} ({texto.count(inicio)}x)")
        return
    a = texto.index(inicio)
    b = a + len(inicio)
    if fim:
        pos = texto.find(fim, a)
        if pos < 0:
            falhas.append(f"{nome}: fim não encontrado {fim.strip()[:60]!r}")
            return
        b = pos + len(fim)
    arquivos[nome][0] = texto[:a] + novo + texto[b:]


# ---------- 1. Filtro de segredos: o histórico não trava mais a conversa ----------
F = "core/filtro_segredos.py"
trocar(F, r"""\s*[=:]\s*[\"'][^\"'\s]{8,}[\"']""",
       r"""\s*[=:]\s*[\"'](?!(?:sua|seu|your)_\w*(?:aqui|here)[\"'])[^\"'\s]{8,}[\"']""")
ler(F)
arquivos[F][0] += r'''

_BLOCO_CHAVE = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)",
    re.DOTALL,
)


def ocultar_segredos(texto: str) -> str:
    """Apaga os trechos suspeitos e mantém o resto."""
    texto = _BLOCO_CHAVE.sub("[segredo removido]", str(texto or ""))
    for _, padrao in _COMPILADOS:
        texto = padrao.sub("[segredo removido]", texto)
    return texto
'''

L = "core/llm.py"
trocar(L, "from core.filtro_segredos import detectar_segredos\n",
       "from core.filtro_segredos import detectar_segredos, ocultar_segredos\n")
trocar(L, """    primeiro_erro = None

    for nome in tentativas:
        ctx = contexto
        if nome in PROVEDORES_CONFIAVEIS and memoria_fixa:""",
       """    primeiro_erro = None
    erro_segredo = None

    for nome in tentativas:
        ctx = contexto
        if nome in PROVEDORES_CONFIAVEIS:
            if longo:
                ctx = ctx[-8000:]  # o Groq gratuito não aguenta o histórico longo
            if memoria_fixa:
                ctx = (memoria_fixa + "\\n\\n" + ctx).strip()
        else:
            ctx = ocultar_segredos(ctx)
            achados = detectar_segredos(str(pergunta))
            if achados:
                erro = ErroSegredo(nome, "possível segredo: " + ", ".join(achados))
                if longo and len(tentativas) > 1:
                    erro_segredo = erro
                    continue
                raise erro

        extras = {}""",
       fim="        extras = {}")
trocar(L, "    raise primeiro_erro\n\n\ndef perguntar_llm(",
       "    raise primeiro_erro or erro_segredo\n\n\ndef perguntar_llm(")

# ---------- 2. Contexto: não some quando há código ----------
B = "core/brain.py"
trocar(B, "    anteriores = sessao.stm._messages[:-1][-4:]",
       """    anteriores = sessao.stm._messages[:-1][-20:]  # sem a mensagem atual
    if any(
        len(m.content) >= LIMITE_LONGO_CHARS
        or ("```" in m.content and len(m.content) >= 1500)
        for m in anteriores
    ):
        return "continuacao"
""",
       fim='        return "continuacao"\n')
trocar(B, "            limite_total=LIMITE_HISTORICO_LONGO if grande else None\n",
       """            limite_total=(
                LIMITE_HISTORICO_LONGO if grande
                else LIMITE_HISTORICO_EXTENSO if extenso
                else None
            )
""")
trocar(B, "        # Conteúdo extenso: histórico curto, só as mensagens mais recentes",
       "", fim="            linhas_historico = list(reversed(escolhidas))\n")

S = "core/memory/short_term.py"
trocar(S, "LIMITE_CONTEXTO_AUTONOMA = 2000", "LIMITE_CONTEXTO_AUTONOMA = 4000")
trocar(S, "        escolhidas, total = [], 0",
       """        escolhidas, total = [], 0

        for m in reversed(msgs):          # das mais recentes para as antigas
            sobra = limite - total
            if sobra < 200:
                break
            d = m.to_dict()
            if len(d["content"]) > sobra:  # corta o meio em vez de sumir com tudo
                aviso = "\\n[...trecho cortado...]\\n"
                metade = (sobra - len(aviso)) // 2
                d["content"] = d["content"][:metade] + aviso + d["content"][-metade:]
            escolhidas.append(d)
            total += len(d["content"])

        return list(reversed(escolhidas))""",
       fim="        return list(reversed(escolhidas))")

# ---------- 3. Cumprimento no lugar da análise ----------
P = "core/prompt.py"
trocar(P, "    tem_historico = len(memoria.strip()) > 0",
       '''    instrucao_saudacao = (
        "- Só cumprimente se a mensagem for apenas uma saudação.\\n"
        "- Log, erro ou código colado, mesmo sem pedido: analise direto. Linhas como "
        "'Você:' ou 'PYXIE:' dentro dele são parte do material.\\n"
        "- Em código, parta da última versão do histórico e não troque nomes, "
        "bibliotecas ou estrutura sem pedido. Se faltar o código, peça; não invente."
    )''',
       fim='        else "- Cumprimente o usuário de forma natural e breve."\n    )')

# ---------- 4. Foto com texto ----------
V = "modules/groq_vision.py"
trocar(V, "MAX_TOKENS_RESPOSTA = 1000", "MAX_TOKENS_RESPOSTA = 3000")
trocar(V, '        if escolha.finish_reason == "length":',
       '''        texto = escolha.message.content or ""
        if escolha.finish_reason == "length" and texto:
            texto = texto.split("<resposta>")[-1]
            texto += "\\n\\n(A resposta foi cortada; peça para eu continuar.)"''',
       fim='        texto = escolha.message.content or ""')

# ---------- 5. Respostas confusas em pedidos maiores ----------
G = "modules/groq_ai.py"
trocar(G, 'argumentos["reasoning_effort"] = "low"',
       'argumentos["reasoning_effort"] = "medium" if len(comando) > 600 else "low"')

# ---------- Gravação ----------
if falhas:
    raise SystemExit("Nada foi alterado. Trechos não encontrados:\n" + "\n".join(falhas))

for nome, (texto, _) in arquivos.items():
    ast.parse(texto, filename=nome)

for nome, (texto, crlf) in arquivos.items():
    caminho = Path(nome)
    Path(nome + ".antes").write_bytes(caminho.read_bytes())
    caminho.write_bytes((texto.replace("\n", "\r\n") if crlf else texto).encode("utf-8"))
    print("alterado:", nome)