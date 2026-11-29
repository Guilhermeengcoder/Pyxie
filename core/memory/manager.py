
# =============================================================
# core/memory/manager.py — Gerenciador inteligente de memória
#
# Responsável por analisar a relação entre novas memórias
# e informações que já existem no armazenamento.
#
# Nesta primeira versão:
# - Pesquisa possíveis correspondências.
# - Utiliza o LLM especializado da Cloudflare.
# - Classifica a relação entre as memórias.
# - Não realiza gravações ou alterações no banco.
# =============================================================

import json
import re

from core.memory import storage
from core.memory.models import Memory
from core.memory import cloudflare_llm
from core.language_pipeline import pipeline
from core.memory.validator import classificar_relacao_deterministica


# =============================================================
# CONFIGURAÇÕES
# =============================================================

MAX_MEMORIAS_COMPARACAO = 10
MAX_TAGS_BUSCA = 5
MAX_TOKENS_ANALISE = 1200

RELACOES_VALIDAS = {
    "NEW",
    "DUPLICATE",
    "COMPLEMENT",
    "UPDATE",
    "CONTRADICTION",
    "IRRELEVANT",
}


# =============================================================
# PROMPT DE ANÁLISE
# =============================================================

PROMPT_GERENCIADOR = """
Você é o sistema de gerenciamento da memória de uma assistente pessoal.

Sua tarefa é comparar uma nova informação com memórias existentes
e identificar a relação entre elas.

CLASSIFICAÇÕES DISPONÍVEIS:

NEW:
A informação é nova e não possui correspondência relevante.

DUPLICATE:
A informação já está registrada e não acrescenta nada relevante.

COMPLEMENT:
A informação acrescenta detalhes a uma memória existente,
mas não a substitui nem a contradiz.

UPDATE:
A informação corrige ou atualiza um dado anterior, e existe
evidência de que o valor anterior foi substituído ou estava incorreto.

A diferença entre dois valores, por si só, não caracteriza UPDATE.
Uma nova informação não deve ser considerada atualização apenas
porque foi recebida depois de uma informação anterior.

CONTRADICTION:
A informação apresenta uma afirmação incompatível com uma memória
anterior sobre o mesmo atributo, entidade e contexto.

Isso inclui conflitos factuais, valores exclusivos incompatíveis
e mudanças explícitas de decisão, preferência ou escolha.

Quando não houver evidência de atualização ou correção,
não presuma que a nova informação substituiu a anterior.

Exemplo:
Memória anterior: "A decisão é utilizar Redis."
Nova informação: "Decidi abandonar Redis e utilizar PostgreSQL."
Classificação: CONTRADICTION.

Nesse caso, a informação anterior deve ser preservada
como histórico, e a nova deve representar o estado atual.

IRRELEVANT:
A informação não possui valor suficiente para integrar a memória
permanente.

REGRAS IMPORTANTES:

1. Não confunda informações relacionadas com informações duplicadas.  
2. Não considere duas informações contraditórias apenas porque possuem palavras ou assuntos diferentes.  
3. Uma intenção não significa uma decisão definitiva.  
4. Uma mudança explícita de decisão deve ser **CONTRADICTION**, não apenas **UPDATE**.  
5. Atualizações de atributos, como versões de software, podem ser classificadas como **UPDATE**.  
6. Preserve informações históricas relevantes.  
7. Não invente fatos nem complete informações ausentes.  
8. Se nenhuma memória existente for relacionada, avalie a relevância da nova informação por si só:  
   - **NEW** se tiver valor duradouro.  
   - **IRRELEVANT** se for temporária ou sem valor futuro.  
9. Escolha somente um identificador entre as memórias fornecidas.  
10. Se a relação for **NEW** ou **IRRELEVANT**, `related_memory_id` deve ser `null`.  
11. Não execute operações de armazenamento.  
12. Diferencie contexto útil para a conversa atual de memória que merece ser preservada a longo prazo.  
13. Acontecimentos isolados e temporários normalmente devem ser classificados como **IRRELEVANT**, mesmo quando descrevem algo que realmente aconteceu com o usuário.  
14. Exemplos de informações normalmente **IRRELEVANT**:  
    - Reiniciar o computador durante um teste.  
    - Ter um erro pontual durante o desenvolvimento.  
    - Ter passado uma tarde executando determinada tarefa.  
    - Estar utilizando temporariamente um programa ou ferramenta.  
15. Um acontecimento temporário pode ser relevante quando revela um padrão recorrente, uma decisão importante, uma mudança duradoura ou um aprendizado significativo. Não presuma essas características sem evidências.  
16. Não classifique uma informação como **NEW** apenas porque ela descreve algo verdadeiro ou pessoal. Avalie se existe motivo concreto para preservá‑la.  
17. Na dúvida sobre a durabilidade, prefira não criar uma memória permanente, em vez de registrar acontecimentos passageiros como fatos importantes.  
18. Todas as justificativas devem ser redigidas em português brasileiro, com linguagem clara, objetiva e natural.  

19. UPDATE ocorre quando a nova informação apresenta evidência de que um atributo foi efetivamente atualizado, corrigido ou substituído em relação ao estado anterior.

20. Para classificar como UPDATE, deve existir evidência concreta de evolução entre dois estados temporais distintos ou uma declaração explícita de atualização, substituição ou correção. A simples chegada de um novo valor não constitui essa evidência.

21. Uma data posterior, isoladamente, não comprova uma atualização. Verifique se as informações descrevem estados de períodos diferentes e se existe evidência de que o valor anterior deixou de representar o estado válido.

22. CONTRADICTION ocorre quando duas informações afirmam valores incompatíveis para o mesmo atributo, entidade, contexto e período, sem evidência suficiente de uma mudança temporal entre os estados.

23. Quando duas memórias descrevem o mesmo estado atual e o mesmo período, mas afirmam valores exclusivos incompatíveis, classifique como CONTRADICTION. Não presuma que a informação recebida por último substituiu a anterior.

24. COMPLEMENT ocorre quando os valores podem coexistir por pertencerem a períodos, ambientes, versões ou contextos diferentes, sem que uma informação precise substituir a outra.


25. Uma mudança explícita de decisão, preferência ou escolha deve ser classificada como CONTRADICTION, mesmo quando a nova decisão substitui a anterior. Preserve a informação anterior como histórico. Não confunda correção factual com mudança de decisão.

26. Quando a nova informação declarar que um dado anterior estava incorreto e fornecer o valor correto para o mesmo atributo e contexto, classifique como UPDATE. Quando houver apenas dois valores incompatíveis, sem datas ou evidência de substituição, correção ou mudança temporal, classifique como CONTRADICTION. Não presuma que a informação recebida por último é a correta.


27. Toda justificativa deve corresponder ao conteúdo efetivo das memórias. Não invente transições, substituições, acontecimentos ou expressões que não foram informados.


Responda exclusivamente com JSON válido:

{
    "relation": "NEW",
    "related_memory_id": null,
    "reason": "Justificativa objetiva"
}
"""


# =============================================================
# EXTRAÇÃO DO JSON
# =============================================================

def _extrair_json(texto: str) -> dict:
    """
    Extrai o objeto JSON retornado pelo modelo.
    """

    if not isinstance(texto, str) or not texto.strip():
        raise ValueError("Resposta vazia do modelo.")

    texto = texto.strip()

    if texto.startswith("```"):
        linhas = texto.splitlines()

        if linhas[-1].strip().startswith("```"):
            linhas = linhas[1:-1]

        texto = "\n".join(linhas)

    try:
        dados = json.loads(texto)

    except json.JSONDecodeError:
        decoder = json.JSONDecoder()
        dados = None

        for indice, caractere in enumerate(texto):
            if caractere == "{":
                try:
                    dados, _ = decoder.raw_decode(texto[indice:])
                    break
                except json.JSONDecodeError:
                    continue

        if dados is None:
            raise ValueError("O modelo não retornou JSON válido.")

    if not isinstance(dados, dict):
        raise ValueError("A resposta precisa ser um objeto JSON.")

    return dados

# =============================================================
# NORMALIZAÇÃO E COMPARAÇÃO DE MEMÓRIAS
# =============================================================

PALAVRAS_IGNORADAS = {
    "a", "as", "o", "os", "um", "uma", "uns", "umas",
    "de", "do", "da", "dos", "das",
    "em", "no", "na", "nos", "nas",
    "e", "ou", "mas", "que", "se",
    "por", "para", "com", "como",
    "ao", "aos", "pela", "pelo",
    "ser", "ter", "foi", "sao",
    "projeto",
}


def _extrair_termos(texto: str) -> set[str]:
    """
    Extrai termos normalizados para comparação.

    Preserva palavras de negação, como 'nao',
    pois elas podem inverter o significado de uma memória.
    """
    texto_normalizado = pipeline.normalizar(texto)
    tokens = pipeline.tokenizar(texto_normalizado)

    return {
        token
        for token in tokens
        if len(token) > 2 and token not in PALAVRAS_IGNORADAS
    }
    
def _extrair_entidades_contextuais(texto: str) -> set[str]:
    """
    Identifica nomes associados a entidades mencionadas
    explicitamente no texto.

    Exemplos:
    - projeto PYXIE
    - sistema Orion
    - produto Atlas
    - plataforma Boreal

    Não utiliza uma lista fixa de nomes próprios.
    """

    padrao = (
        r"\b(?i:projeto|sistema|produto|aplicativo|"
        r"plataforma|empresa|biblioteca|framework|"
        r"serviço|servico|assistente|modelo)"
        r"\s+([A-ZÀ-Ý][\w.-]*)"
    )

    entidades = re.findall(padrao, texto)

    return {
        pipeline.normalizar(entidade).strip()
        for entidade in entidades
    }


def _similaridade_conjuntos(
    conjunto_a: set[str],
    conjunto_b: set[str],
) -> float:
    """
    Calcula similaridade entre dois conjuntos usando
    o coeficiente de Dice.
    """
    if not conjunto_a or not conjunto_b:
        return 0.0

    intersecao = len(conjunto_a & conjunto_b)

    return (2 * intersecao) / (
        len(conjunto_a) + len(conjunto_b)
    )


def _pontuar_correspondencia(
    memoria: Memory,
    existente: Memory,
) -> float:
    """
    Calcula a relevância de uma memória existente
    em relação à nova candidata.

    Pesos iniciais:
    - Conteúdo: 45%
    - Tags: 20%
    - Entidades: 20%
    - Importância: 10%
    - Categoria: 5%

    Quando não existem entidades identificáveis nos
    dois textos, os pesos são redistribuídos.
    """

    # 1. Similaridade textual
    termos_novos = _extrair_termos(memoria.content)
    termos_existentes = _extrair_termos(existente.content)

    pontuacao_texto = _similaridade_conjuntos(
        termos_novos,
        termos_existentes,
    )

    # 2. Similaridade entre tags
    tags_novas = {
        pipeline.normalizar(tag).strip()
        for tag in memoria.tags
        if tag.strip()
    }

    tags_existentes = {
        pipeline.normalizar(tag).strip()
        for tag in existente.tags
        if tag.strip()
    }

    pontuacao_tags = _similaridade_conjuntos(
        tags_novas,
        tags_existentes,
    )

    # 3. Identidade contextual
    entidades_novas = _extrair_entidades_contextuais(
        memoria.content
    )

    entidades_existentes = _extrair_entidades_contextuais(
        existente.content
    )

    # 4. Importância
    pontuacao_importancia = (
        min(memoria.importance, existente.importance) / 5
    )

    # 5. Afinidade de categoria
    pontuacao_categoria = (
        1.0
        if memoria.category == existente.category
        else 0.0
    )

    # 6. Componentes e pesos
    componentes = [
        (pontuacao_texto, 0.45),
        (pontuacao_tags, 0.20),
        (pontuacao_importancia, 0.10),
        (pontuacao_categoria, 0.05),
    ]

    # Só considera identidade quando ambos os textos
    # possuem entidades contextuais identificáveis.
    if entidades_novas and entidades_existentes:
        pontuacao_entidades = _similaridade_conjuntos(
            entidades_novas,
            entidades_existentes,
        )

        componentes.append((pontuacao_entidades, 0.20))

    # 7. Redistribui os pesos quando não há entidades.
    soma_pesos = sum(peso for _, peso in componentes)

    pontuacao = sum(
        valor * peso
        for valor, peso in componentes
    ) / soma_pesos

    return round(pontuacao, 4)


# =============================================================
# BUSCA DE POSSÍVEIS CORRESPONDÊNCIAS
# =============================================================



def _buscar_correspondencias(memoria: Memory) -> list[Memory]:
    encontradas = {}

    # 1. Busca por tags, independentemente da categoria.
    tags = memoria.tags[:MAX_TAGS_BUSCA]

    for tag in tags:
        resultados = storage.buscar_por_tag(
            tag,
            limite=MAX_MEMORIAS_COMPARACAO,
        )

        for existente in resultados:
            if existente.id != memoria.id:
                encontradas[existente.id] = existente

    # 2. Busca textual, também sem restringir a categoria.
    resultados_textuais = storage.buscar_por_texto(
        memoria.content,
        limite=MAX_MEMORIAS_COMPARACAO,
    )

    for existente in resultados_textuais:
        if existente.id != memoria.id:
            encontradas[existente.id] = existente

    # 3. Calcula a relevância de cada correspondência.
    pontuadas = [
        (
            _pontuar_correspondencia(memoria, existente),
            existente,
        )
        for existente in encontradas.values()
    ]

    # 4. Ordena da maior para a menor pontuação.
    pontuadas.sort(
        key=lambda item: item[0],
        reverse=True,
    )

    # 5. Retorna somente as melhores correspondências.
    return [
        existente
        for pontuacao, existente in pontuadas
    ][:MAX_MEMORIAS_COMPARACAO]

# =============================================================
# VALIDAÇÃO DA DECISÃO
# =============================================================

def _validar_decisao(
    dados: dict,
    memorias_existentes: list[Memory],
) -> dict:
    """
    Valida a classificação e impede referências
    a identificadores que não foram fornecidos ao modelo.
    """

    relacao = dados.get("relation")
    memoria_id = dados.get("related_memory_id")
    justificativa = dados.get("reason")

    if not isinstance(relacao, str):
        raise ValueError("Classificação inválida.")

    relacao = relacao.strip().upper()

    if relacao not in RELACOES_VALIDAS:
        raise ValueError(
            f"Classificação desconhecida: {relacao}"
        )

    if not isinstance(justificativa, str) or not justificativa.strip():
        raise ValueError("O modelo não forneceu uma justificativa.")

    ids_validos = {
        memoria.id for memoria in memorias_existentes
    }

    if relacao in {"NEW", "IRRELEVANT"}:
        if memoria_id is not None:
            raise ValueError(
                "Esta classificação não deve apontar para outra memória."
            )

    else:
        if not isinstance(memoria_id, str):
            raise ValueError(
                "A classificação exige um identificador relacionado."
            )

        if memoria_id not in ids_validos:
            raise ValueError(
                "O modelo retornou um identificador desconhecido."
            )

    return {
    "relation": relacao,
    "related_memory_id": memoria_id,
    "reason": justificativa.strip(),
}


# =============================================================
# CLASSIFICAÇÃO DA RELAÇÃO
# =============================================================


def _classificar_deterministicamente(
    memoria: Memory,
    memorias_existentes: list[Memory],
) -> dict | None:
    """
    Tenta classificar a relação sem utilizar o LLM.

    Só aceita resultados determinísticos conclusivos e
    consistentes entre as correspondências encontradas.
    """

    resultados = []

    for existente in memorias_existentes:
        relacao = classificar_relacao_deterministica(
            memoria.content,
            existente.content,
        )

        resultados.append((relacao, existente))

    if not resultados:
        return None

    # Relações que exigem uma decisão controlada.
    relacoes_decisivas = {
        "UPDATE",
        "CONTRADICTION",
        "COMPLEMENT",
    }

    # Ignora resultados sem conflito para avaliar
    # somente as relações efetivamente identificadas.
    conclusivos = [
        (relacao, existente)
        for relacao, existente in resultados
        if relacao in relacoes_decisivas
    ]

    if not conclusivos:
        return None

    tipos_conclusivos = {
        relacao
        for relacao, _ in conclusivos
    }

    # Se houver divergência entre relações conclusivas,
    # o LLM deverá avaliar todas as correspondências.
    if len(tipos_conclusivos) > 1:
        return None

    relacao = next(iter(tipos_conclusivos))

    # UPDATE e CONTRADICTION só são aceitos quando
    # as demais comparações forem neutras ou da mesma relação.
    if relacao in {"UPDATE", "CONTRADICTION"}:

        if any(
            resultado not in {relacao, "NO_CONFLICT"}
            for resultado, _ in resultados
        ):
            return None

    # COMPLEMENT exige que todas as correspondências
    # tenham sido classificadas como complementares.
    elif relacao == "COMPLEMENT":

        if not all(
            resultado == "COMPLEMENT"
            for resultado, _ in resultados
        ):
            return None

    # Entre correspondências da mesma relação,
    # seleciona aquela com maior similaridade.
    candidatos = [
        existente
        for resultado, existente in conclusivos
        if resultado == relacao
    ]

    existente = max(
        candidatos,
        key=lambda item: _pontuar_correspondencia(
            memoria,
            item,
        ),
    )

    justificativas = {
        "CONTRADICTION": (
            "O validador determinístico identificou valores "
            "incompatíveis para o mesmo contexto, sem evidência "
            "suficiente de atualização."
        ),
        "UPDATE": (
            "O validador determinístico identificou evidência "
            "explícita de correção ou atualização do atributo."
        ),
        "COMPLEMENT": (
            "O validador determinístico identificou informações "
            "compatíveis que pertencem a contextos distintos."
        ),
    }

    return {
        "relation": relacao,
        "related_memory_id": existente.id,
        "reason": justificativas[relacao],
        "modelo": "validator_deterministico",
        "uso": {
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "total_tokens": 0,
            "neurons": 0,
        },
        "latencia_ms": 0,
    }


def classificar_relacao(
    memoria: Memory,
    memorias_existentes: list[Memory],
    modelo=None,
) -> dict:
    """
    Compara uma memória candidata com memórias existentes.

    Não realiza nenhuma alteração no banco.
    """

    if not isinstance(memoria, Memory):
        raise TypeError("É necessário fornecer um objeto Memory.")
    
    
    decisao_deterministica = _classificar_deterministicamente(
        memoria,
        memorias_existentes,
    )

    if decisao_deterministica is not None:
        return decisao_deterministica

    contexto = {
        "nova_memoria": memoria.to_dict(),
        "memorias_existentes": [
            {
                "id": existente.id,
                "content": existente.content,
                "category": existente.category.value,
                "importance": existente.importance,
                "tags": existente.tags,
            }
            for existente in memorias_existentes
        ],
    }

    resposta = cloudflare_llm.perguntar(
        [
            {
                "role": "system",
                "content": PROMPT_GERENCIADOR,
            },
            {
                "role": "user",
                "content": json.dumps(
                    contexto,
                    ensure_ascii=False,
                ),
            },
        ],
        max_tokens=MAX_TOKENS_ANALISE,
        temperature=0.0,
        modelo=modelo,
    )

    dados = _extrair_json(resposta["texto"])

    decisao = _validar_decisao(
        dados,
        memorias_existentes,
    )

    decisao["modelo"] = resposta["modelo"]
    decisao["uso"] = resposta["uso"]
    decisao["latencia_ms"] = resposta["latencia_ms"]

    return decisao


# =============================================================
# ANÁLISE COMPLETA
# =============================================================

def analisar_memoria(
    memoria: Memory,
    modelo=None,
) -> dict:
    """
    Coordena a pesquisa e a classificação de uma memória.

    Esta versão é exclusivamente analítica:
    não salva, atualiza, arquiva ou exclui registros.
    """

    if not isinstance(memoria, Memory):
        raise TypeError("É necessário fornecer um objeto Memory.")

    correspondencias = _buscar_correspondencias(memoria)

    decisao = classificar_relacao(
        memoria,
        correspondencias,
        modelo=modelo,
    )

    decisao["memoria_analisada"] = memoria
    decisao["correspondencias_encontradas"] = len(correspondencias)

    return decisao
