
import re

from core.language_pipeline import pipeline


# =============================================================
# NORMALIZAÇÃO DE EVIDÊNCIAS
# =============================================================


INDICADORES_CORRECAO = {
    "estava incorreto",
    "estava incorreta",
    "estava errado",
    "estava errada",
    "informacao incorreta",
    "informacao errada",
    "corrigindo",
    "correcao",
    "corrigido",
    "corrigida",
    "foi corrigido",
    "foi corrigida",
    "estava equivocada",
    "estava equivocado",
}

INDICADORES_ATUALIZACAO = {
    "atualizei",
    "atualizado",
    "atualizada",
    "substitui",
    "substituido",
    "substituida",
    "passou a utilizar",
    "passou a usar",
    "deixou de utilizar",
    "deixou de usar",
}

ATRIBUTOS_CONHECIDOS = {
    "versao": ("versao",),
    "versao principal": (
        "versao principal",
        "versao principal do projeto",
    ),
    "versao de producao": (
        "versao de producao",
    ),
    "versao de desenvolvimento": (
        "versao de desenvolvimento",
    ),
    "banco de dados principal": (
        "banco de dados principal",
        "banco principal",
    ),
    "linguagem principal": (
        "linguagem principal",
    ),
    "modelo principal": (
        "modelo principal",
    ),
}

# =============================================================
# INDICADORES DE CONTEXTO
# =============================================================


INDICADORES_AMBIENTE = {
    "producao": (
        "em producao",
        "ambiente de producao",
        "versao de producao",
    ),
    "desenvolvimento": (
        "em desenvolvimento",
        "ambiente de desenvolvimento",
        "versao de desenvolvimento",
    ),
    "testes": (
        "em testes",
        "ambiente de testes",
        "para testes",
    ),
    "homologacao": (
        "em homologacao",
        "ambiente de homologacao",
    ),
    "legado": (
        "ambiente legado",
        "em ambiente legado",
        "versao legada",
        "sistema legado",
    ),
}


# =============================================================
# INDICADORES TEMPORAIS
# =============================================================

MESES = {
    "janeiro": 1,
    "fevereiro": 2,
    "marco": 3,
    "abril": 4,
    "maio": 5,
    "junho": 6,
    "julho": 7,
    "agosto": 8,
    "setembro": 9,
    "outubro": 10,
    "novembro": 11,
    "dezembro": 12,
}

INDICADORES_TEMPORAIS = {
    "atual": (
        "atualmente",
        "hoje",
        "no momento",
        "versao atual",
        "atualmente utiliza",
    ),
    "historico": (
        "anteriormente",
        "antigamente",
        "na epoca",
        "historicamente",
        "antes",
    ),
}

def extrair_referencias_temporais(texto: str) -> dict:
    """
    Extrai referências temporais explícitas do texto.
    Reconhece meses acompanhados de ano e anos isolados.
    """
    texto_normalizado = normalizar_texto(texto)

    referencias = {
        "meses_anos": set(),
        "anos": set(),
    }

    # Identifica combinações como setembro de 2026.
    padrao_mes_ano = (
        r"\b(janeiro|fevereiro|marco|abril|maio|junho|"
        r"julho|agosto|setembro|outubro|novembro|dezembro)"
        r"\s+(?:de\s+)?(20\d{2})\b"
    )

    for mes, ano in re.findall(padrao_mes_ano, texto_normalizado):
        referencias["meses_anos"].add(
            (MESES[mes], int(ano))
        )

    # Identifica anos isolados, como 2025 ou 2026.
    anos_encontrados = re.findall(
        r"\b20\d{2}\b",
        texto_normalizado,
    )

    referencias["anos"] = {
        int(ano) for ano in anos_encontrados
    }

    return referencias



def identificar_contexto_temporal(texto: str) -> dict:
    """
    Identifica referências temporais explícitas e afirmações
    que descrevem estados atuais ou históricos.

    Não confunde eventos de correção concluídos com estados
    históricos da informação.
    """

    texto_normalizado = normalizar_texto(texto)

    contextos = {
        "atual": [],
        "historico": [],
    }

    # 1. Indicadores temporais explícitos.
    for contexto, indicadores in INDICADORES_TEMPORAIS.items():
        for indicador in indicadores:
            if indicador in texto_normalizado:
                if indicador not in contextos[contexto]:
                    contextos[contexto].append(indicador)

    # 2. Verbos que indicam afirmações no presente.
    padrao_presente = (
        r"\b(?:utiliza|utilizam|usa|usam|"
        r"possui|possuem|tem|esta|estao|"
        r"funciona|funcionam|opera|operam|"
        r"roda|rodam)\b"
    )

    for correspondencia in re.finditer(
        padrao_presente,
        texto_normalizado,
    ):
        inicio = correspondencia.start()

        if not _indicador_foi_negado(
            texto_normalizado,
            inicio,
        ):
            indicador = correspondencia.group()

            if indicador not in contextos["atual"]:
                contextos["atual"].append(indicador)

    # 3. Verbos que indicam estados anteriores.
    # "Foi corrigida" não entra aqui: representa um evento
    # de correção, não necessariamente um estado histórico.
    padrao_historico = (
        r"\b(?:era|eram|"
        r"utilizava|utilizavam|"
        r"usava|usavam|"
        r"possuia|possuiam|"
        r"tinha|tinham|"
        r"estava|estavam|"
        r"funcionava|funcionavam|"
        r"operava|operavam|"
        r"rodava|rodavam)\b"
    )

    for correspondencia in re.finditer(
        padrao_historico,
        texto_normalizado,
    ):
        inicio = correspondencia.start()

        if not _indicador_foi_negado(
            texto_normalizado,
            inicio,
        ):
            indicador = correspondencia.group()

            if indicador not in contextos["historico"]:
                contextos["historico"].append(indicador)

    # 4. Reconhece o verbo "é" em afirmações de estado atual.
    # Exige um valor ou uma construção compatível depois dele,
    # evitando confundir a conjunção "e" com o verbo.
    padrao_atual_com_ser = (
        r"\b(?:versao|linguagem|banco de dados|"
        r"modelo|porta|decisao|preferencia)"
        r"\b.{0,50}?\be\s+"
        r"(?=(?:python|java|javascript|typescript|"
        r"postgresql|postgres|sqlite|mysql|mongodb|"
        r"redis|gpt|llama|gemini|claude|qwen|"
        r"deepseek|utilizar|utiliza|usar|usa|"
        r"\d))"
    )

    if re.search(padrao_atual_com_ser, texto_normalizado):
        if "afirmacao_presente" not in contextos["atual"]:
            contextos["atual"].append("afirmacao_presente")
            
        # 5. Uma correção explícita que define um novo valor
    # representa o estado resultante da informação.
    # Entretanto, uma correção negada não pode ser considerada
    # um resultado concluído.

    padrao_resultado_correcao = (
        r"\b(?:foi|foram)\s+"
        r"(?:corrigido|corrigida|corrigidos|corrigidas|"
        r"atualizado|atualizada|atualizados|atualizadas|"
        r"substituido|substituida|substituidos|substituidas)"
        r"\s+para\b"
    )

    for correspondencia in re.finditer(
        padrao_resultado_correcao,
        texto_normalizado,
    ):
        if _indicador_foi_negado(
            texto_normalizado,
            correspondencia.start(),
        ):
            continue

        if "resultado_correcao" not in contextos["atual"]:
            contextos["atual"].append("resultado_correcao")

    return contextos





def comparar_contextos_temporais(
    contextos_novos: dict,
    contextos_existentes: dict,
) -> str:
    """
    Compara os contextos temporais de duas informações.

    Retornos:
    - "DISTINTOS": uma informação é atual e a outra histórica.
    - "MESMO": ambas possuem indicação de contexto atual.
    - "INDETERMINADO": evidências insuficientes para comparar.
    """

    atual_novo = bool(contextos_novos["atual"])
    historico_novo = bool(contextos_novos["historico"])

    atual_existente = bool(contextos_existentes["atual"])
    historico_existente = bool(contextos_existentes["historico"])

    if atual_novo and atual_existente:
        return "MESMO"

    if historico_novo and historico_existente:
        return "INDETERMINADO"

    if (
        (atual_novo and historico_existente)
        or (historico_novo and atual_existente)
    ):
        return "DISTINTOS"

    return "INDETERMINADO"




def identificar_ambientes(texto: str) -> set:
    """
    Identifica os ambientes de uso mencionados no texto.
    """
    texto_normalizado = normalizar_texto(texto)

    ambientes = set()

    for ambiente, indicadores in INDICADORES_AMBIENTE.items():
        if any(
            indicador in texto_normalizado
            for indicador in indicadores
        ):
            ambientes.add(ambiente)

    return ambientes


def normalizar_texto(texto: str) -> str:
    """
    Normaliza o texto para análise de evidências.
    """

    if not isinstance(texto, str):
        raise TypeError("O texto precisa ser uma string.")

    return pipeline.normalizar(texto).strip()



def _indicador_foi_negado(texto: str, inicio: int) -> bool:
    """
    Verifica se um indicador está sob escopo de negação.

    Limita a análise à oração atual, evitando que uma
    negação contamine orações anteriores ou posteriores.
    """

    anterior = texto[:inicio]

    limites = list(
        re.finditer(
            r"[;:!?]|\.(?!\d)|\b(?:mas|porem|contudo|entretanto)\b",
            anterior,
        )
    )

    if limites:
        anterior = anterior[limites[-1].end():]

    anterior = anterior.strip()

    return bool(
        re.search(
            r"\b(?:nao|nunca|jamais|nem)\b"
            r"(?:\W+\w+){0,4}\W*$",
            anterior,
        )
    )


def _indicadores_validos(texto: str, indicadores: set) -> list:
    encontrados = []

    for indicador in indicadores:
        inicio_busca = 0

        while True:
            posicao = texto.find(indicador, inicio_busca)

            if posicao == -1:
                break

            if not _indicador_foi_negado(texto, posicao):
                encontrados.append(indicador)
                break

            inicio_busca = posicao + len(indicador)

    return encontrados


def identificar_indicadores(texto: str) -> dict:
    texto_normalizado = normalizar_texto(texto)

    correcoes = _indicadores_validos(
        texto_normalizado,
        INDICADORES_CORRECAO,
    )

    atualizacoes = _indicadores_validos(
        texto_normalizado,
        INDICADORES_ATUALIZACAO,
    )

    return {
        "correcao_explicita": bool(correcoes),
        "atualizacao_explicita": bool(atualizacoes),
        "indicadores_correcao": correcoes,
        "indicadores_atualizacao": atualizacoes,
    }


def extrair_valores(texto: str) -> set[str]:
    """
    Identifica possíveis valores técnicos em uma memória.

    Nesta primeira versão, reconhece:
    - Números inteiros e decimais.
    - Versões como 3.11, 3.13 e 16.2.
    """

    texto_normalizado = normalizar_texto(texto)

    padrao = r"\b\d+(?:\.\d+)+|\b\d+\b"

    return set(re.findall(padrao, texto_normalizado))





def extrair_valores_por_atributo(texto: str) -> dict[str, set[str]]:
    texto_normalizado = normalizar_texto(texto)
    resultado = {}

    # Versões declaradas explicitamente.
    padrao_versao = (
        r"\b(?:versao principal(?: do projeto)?|"
        r"versao de producao|versao de desenvolvimento|"
        r"versao)\b.{0,60}?"
        r"\b(\d+(?:\.\d+)+)\b"
    )

    versoes = set(re.findall(padrao_versao, texto_normalizado))

    # Versões associadas a tecnologias.
    tecnologias = (
        r"python|java|javascript|typescript|node(?:\.js)?|"
        r"ruby|php|postgresql|mysql|mongodb|redis|sqlite"
    )

    padrao_tecnologia = (
        rf"\b(?:{tecnologias})\s*(\d+(?:\.\d+)+)\b"
    )

    versoes.update(
        re.findall(padrao_tecnologia, texto_normalizado)
    )

    # Declarações de múltiplas versões.
    padrao_multiplas = (
        r"\bversoes\b(.*?)(?=$|[;!?]|\.(?!\d))"
    )

    for trecho in re.findall(padrao_multiplas, texto_normalizado):
        versoes.update(
            re.findall(r"\b\d+(?:\.\d+)+\b", trecho)
        )

    if versoes:
        resultado["versao"] = versoes

          # Portas.
    portas = set()

    frases = re.split(
        r"[;!?]|\.(?!\d)",
        texto_normalizado,
    )

    for frase in frases:
        portas.update(
            re.findall(
                r"\bporta\b.{0,60}?\b(\d{2,5})\b",
                frase,
            )
        )

    if portas:
        resultado["porta"] = portas

    # Bancos de dados.
    bancos = re.findall(
        r"\bpostgresql\b|\bpostgres\b|\bsqlite\b|"
        r"\bmysql\b|\bmongodb\b|\bredis\b",
        texto_normalizado,
    )

    if bancos:
        resultado["banco_de_dados"] = set(bancos)

    # Linguagens.
    linguagens = re.findall(
        r"(?<![a-z0-9_])"
        r"javascript|typescript|python|java|c\+\+|c#|rust|php|ruby|go"
        r"(?![a-z0-9_])",
        texto_normalizado,
    )

    if linguagens:
        resultado["linguagem"] = set(linguagens)

    # Modelos de IA.
    modelos = re.findall(
        r"gpt-oss|gpt-4o|gpt-4|llama|gemini|"
        r"claude|qwen|deepseek",
        texto_normalizado,
    )

    if modelos:
        resultado["modelo"] = set(modelos)

    return resultado



def identificar_atributos(texto: str) -> set[str]:
    valores = extrair_valores_por_atributo(texto)
    return set(valores.keys())



def analisar_evidencias(texto: str) -> dict:
    """
    Reúne as evidências identificadas em uma informação.
    """
    return {
        "texto": normalizar_texto(texto),
        "valores": extrair_valores(texto),
        "atributos": identificar_atributos(texto),
        "indicadores": identificar_indicadores(texto),
        "entidades": identificar_entidades(texto),
        "ambientes": identificar_ambientes(texto),
        "referencias_temporais": extrair_referencias_temporais(texto),
        "contextos_temporais": identificar_contexto_temporal(texto),
        "valores_por_atributo": extrair_valores_por_atributo(texto),
    }




def comparar_evidencias(texto_novo: str, texto_existente: str) -> dict:
    """
    Compara evidências entre uma memória nova e uma existente.
    Considera entidades, atributos, valores, ambientes e tempo.
    """
    nova = analisar_evidencias(texto_novo)
    existente = analisar_evidencias(texto_existente)
    
    valores_novos_por_atributo = nova["valores_por_atributo"]
    valores_existentes_por_atributo = existente["valores_por_atributo"]
    
    atributos_novos = (
        valores_novos_por_atributo.keys()
        - valores_existentes_por_atributo.keys()
    )
 
    atributos_ausentes = (
        valores_existentes_por_atributo.keys()
        - valores_novos_por_atributo.keys()
    )

    atributos_com_valores_diferentes = {}

    for atributo in (
        valores_novos_por_atributo.keys()
        & valores_existentes_por_atributo.keys()
    ):
       valores_novos = valores_novos_por_atributo[atributo]
       valores_existentes = valores_existentes_por_atributo[atributo]

       atributos_com_valores_diferentes[atributo] = (
           valores_novos != valores_existentes
        )

    atributos_comuns = nova["atributos"] & existente["atributos"]
    entidades_comuns = nova["entidades"] & existente["entidades"]

    ambientes_novos = nova["ambientes"]
    ambientes_existentes = existente["ambientes"]

    referencias_novas = nova["referencias_temporais"]
    referencias_existentes = existente["referencias_temporais"]

    contextos_novos = nova["contextos_temporais"]
    contextos_existentes = existente["contextos_temporais"]
    
    comparacao_contextual_temporal = comparar_contextos_temporais(
    contextos_novos,
    contextos_existentes,
)

    comparacao_temporal = comparar_referencias_temporais(
        referencias_novas,
        referencias_existentes,
    )

    return {
        "atributos_comuns": atributos_comuns,

        "valores_novos": nova["valores"],
        "valores_existentes": existente["valores"],
        "valores_diferentes": nova["valores"] != existente["valores"],
        "comparacao_contextual_temporal": comparacao_contextual_temporal,
        "atributos_com_valores_diferentes": atributos_com_valores_diferentes,
        "atributos_novos": atributos_novos,
        "atributos_ausentes": atributos_ausentes,

        "entidades_comuns": entidades_comuns,
        "mesma_entidade": (
            bool(entidades_comuns)
            if nova["entidades"] and existente["entidades"]
            else None
        ),

        "ambientes_novos": ambientes_novos,
        "ambientes_existentes": ambientes_existentes,
        "mesmo_ambiente": (
            bool(ambientes_novos & ambientes_existentes)
            if ambientes_novos and ambientes_existentes
            else None
        ),

        "referencias_temporais_novas": referencias_novas,
        "referencias_temporais_existentes": referencias_existentes,
        "comparacao_temporal": comparacao_temporal,

        "contextos_temporais_novos": contextos_novos,
        "contextos_temporais_existentes": contextos_existentes,

        "correcao_explicita": nova["indicadores"]["correcao_explicita"],
        "atualizacao_explicita": nova["indicadores"]["atualizacao_explicita"],
    }




def identificar_entidades(texto: str) -> set:
    """
    Identifica entidades por marcadores explícitos e nomes
    próprios não marcados, preservando nomes compostos.

    Exemplos:
    - projeto PYXIE
    - projeto PYXIE Mobile
    - o PYXIE utiliza Python
    - o PYXIE Mobile utiliza Python
    """

    texto_normalizado = normalizar_texto(texto)

    entidades = set()

    marcadores = {
        "projeto", "sistema", "produto", "aplicativo",
        "plataforma", "empresa", "biblioteca",
        "framework", "servico", "assistente", "modelo",
    }

    palavras_invalidas = {
        "e", "do", "da", "de", "dos", "das",
        "um", "uma", "o", "a", "os", "as",
        "que", "com", "para", "em",
        "utiliza", "utilizam", "usa", "usam",
        "possui", "possuem", "tem", "esta", "estao",
        "era", "eram", "utilizava", "utilizavam",
        "funciona", "funcionam", "opera", "operam",
        "roda", "rodam",
        "foi", "foram", "sera", "serao",
    }

    # 1. Entidades associadas a marcadores explícitos.
    padrao_marcador = (
        r"\b(?:projeto|sistema|produto|aplicativo|"
        r"plataforma|empresa|biblioteca|framework|"
        r"servico|assistente|modelo)"
        r"\s+"
        r"([a-z0-9][\w.-]*"
        r"(?:\s+[a-z0-9][\w.-]*){0,3})"
    )

    correspondencias = re.findall(
        padrao_marcador,
        texto_normalizado,
        flags=re.IGNORECASE,
    )

    for correspondencia in correspondencias:
        palavras = correspondencia.split()
        nome = []

        for palavra in palavras:
            if palavra in palavras_invalidas:
                break

            nome.append(palavra)

        if nome and nome[0] not in marcadores:
            entidades.add(" ".join(nome))

    # 2. Nomes próprios em maiúsculas sem marcador explícito.
    # Usa o texto original para não perder a informação
    # de capitalização durante a normalização.
    padrao_nao_marcado = r"(?<![a-z0-9_])(?:javascript|typescript|python|java|c\+\+|c#|rust|php|ruby|go)(?![a-z0-9_])"

    nomes_nao_marcados = re.findall(
        padrao_nao_marcado,
        texto,
    )

    for nome in nomes_nao_marcados:
        nome_normalizado = normalizar_texto(nome)

        if nome_normalizado.split()[0] not in marcadores:
            entidades.add(nome_normalizado)

    return entidades





def comparar_entidades(
    texto_novo: str,
    texto_existente: str,
) -> dict:

    entidades_novas = identificar_entidades(texto_novo)
    entidades_existentes = identificar_entidades(texto_existente)

    entidades_comuns = entidades_novas & entidades_existentes

    if (
        len(entidades_novas) == 1
        and len(entidades_existentes) == 1
    ):
        nome_novo = next(iter(entidades_novas))
        nome_existente = next(iter(entidades_existentes))

        if nome_novo == nome_existente:
            mesma_entidade = True

        elif (
            nome_novo in nome_existente
            or nome_existente in nome_novo
        ):
            mesma_entidade = None

        else:
            mesma_entidade = False

    elif not entidades_novas and not entidades_existentes:
        mesma_entidade = None

    else:
        mesma_entidade = None

    return {
        "entidades_novas": entidades_novas,
        "entidades_existentes": entidades_existentes,
        "entidades_comuns": entidades_comuns,
        "mesma_entidade": mesma_entidade,
    }


def comparar_referencias_temporais(
    referencias_novas: dict,
    referencias_existentes: dict,
) -> dict:
    """
    Compara as referências temporais de duas memórias.
    """
    meses_novos = referencias_novas["meses_anos"]
    meses_existentes = referencias_existentes["meses_anos"]

    anos_novos = referencias_novas["anos"]
    anos_existentes = referencias_existentes["anos"]

    if meses_novos and meses_existentes:
        mesmo_periodo = bool(meses_novos & meses_existentes)

    elif anos_novos and anos_existentes:
        mesmo_periodo = bool(anos_novos & anos_existentes)

    else:
        mesmo_periodo = None

    return {
        "mesmos_periodos": mesmo_periodo,
        "periodos_novos": meses_novos,
        "periodos_existentes": meses_existentes,
        "anos_novos": anos_novos,
        "anos_existentes": anos_existentes,
    }
    


def _indicador_aplica_ao_atributo(
    texto: str,
    atributos: set,
    indicadores: set,
) -> bool:
    """
    Verifica se todos os atributos divergentes possuem
    evidência explícita e não negada de correção ou atualização.

    Cada atributo precisa ter seu próprio indicador.
    Indicadores não são herdados de frases anteriores.
    """

    texto_normalizado = normalizar_texto(texto)

    if not atributos:
        return False

    aliases = {
        "versao": ("versao", "linguagem"),
        "linguagem": ("linguagem",),
        "porta": ("porta",),
        "banco_de_dados": (
            "banco de dados",
            "banco principal",
        ),
        "modelo": ("modelo",),
    }

    frases = [
        frase.strip()
        for frase in re.split(
            r"[;!?]|\.(?!\d)",
            texto_normalizado,
        )
        if frase.strip()
    ]

    def frase_contem_atributo(
        frase: str,
        atributo: str,
    ) -> bool:
        termos = aliases.get(
            atributo,
            (atributo.replace("_", " "),),
        )

        return any(
            re.search(
                rf"\b{re.escape(termo)}\b",
                frase,
            )
            for termo in termos
        )

    for atributo in atributos:
        atributo_atualizado = False

        for frase in frases:
            if not frase_contem_atributo(frase, atributo):
                continue

            indicadores_validos = _indicadores_validos(
                frase,
                indicadores,
            )

            if indicadores_validos:
                atributo_atualizado = True
                break

        if not atributo_atualizado:
            return False

    return True





def classificar_relacao_deterministica(
    texto_novo: str,
    texto_existente: str,
) -> str:
    """
    Classifica a relação entre duas memórias sem utilizar LLM.

    Retornos:
    - NO_CONFLICT
    - CONTRADICTION
    - COMPLEMENT
    - UPDATE
    - INDETERMINATE
    """

    novo = analisar_evidencias(texto_novo)
    existente = analisar_evidencias(texto_existente)

    # 1. Textos idênticos.
    if novo["texto"] == existente["texto"]:
        return "NO_CONFLICT"

    # 2. Comparação de entidades.
    comparacao_entidades = comparar_entidades(
        texto_novo,
        texto_existente,
    )

    mesma_entidade = comparacao_entidades["mesma_entidade"]

    entidades_novas = comparacao_entidades["entidades_novas"]
    entidades_existentes = comparacao_entidades["entidades_existentes"]

    # Entidades explicitamente diferentes.
    if mesma_entidade is False:
        return "NO_CONFLICT"

    # Se apenas uma memória identifica uma entidade,
    # não há evidência suficiente para relacioná-las.
    if (
        bool(entidades_novas)
        != bool(entidades_existentes)
    ):
        return "INDETERMINATE"

    # Se ambas possuem entidades, mas a identidade é ambígua,
    # não devemos presumir que sejam a mesma.
    if (
        entidades_novas
        and entidades_existentes
        and mesma_entidade is None
    ):
        return "INDETERMINATE"

    # Se nenhuma possui entidade identificável, prosseguimos
    # com a comparação dos atributos e demais evidências.

    # 3. Atributos e valores.
    valores_novos = novo["valores_por_atributo"]
    valores_existentes = existente["valores_por_atributo"]

    atributos_comuns = (
        valores_novos.keys() & valores_existentes.keys()
    )


    if not atributos_comuns:
        return "INDETERMINATE"

    # Uma memória com múltiplos valores para o mesmo atributo
    # não pode ser comparada como se representasse um único
    # estado técnico.
    #
    # Sem contexto suficiente para separar esses valores,
    # a classificação deve permanecer indeterminada.
    atributos_ambiguos = {
        atributo
        for atributo in atributos_comuns
        if (
            len(valores_novos[atributo]) > 1
            or len(valores_existentes[atributo]) > 1
        )
    }

    if atributos_ambiguos:
        return "INDETERMINATE"

    atributos_diferentes = {

        atributo
        for atributo in atributos_comuns
        if valores_novos[atributo] != valores_existentes[atributo]
    }

    # 4. Nenhuma divergência.
    if not atributos_diferentes:
        return "NO_CONFLICT"

    # 5. Ambientes diferentes permitem coexistência.
    ambientes_novos = novo["ambientes"]
    ambientes_existentes = existente["ambientes"]

    if (
        ambientes_novos
        and ambientes_existentes
        and ambientes_novos.isdisjoint(ambientes_existentes)
    ):
        return "COMPLEMENT"

    # 6. Verificar indicadores de atualização.
    indicadores = (
        INDICADORES_CORRECAO
        | INDICADORES_ATUALIZACAO
    )

    indicador_atualizacao = _indicador_aplica_ao_atributo(
        texto_novo,
        atributos_diferentes,
        indicadores,
    )

    # 7. Detectar atualização parcial.
    #
    # Se pelo menos um atributo foi atualizado, mas nem todos,
    # não temos evidência suficiente para classificar a relação
    # inteira como UPDATE ou COMPLEMENT.
    indicador_parcial = (
        not indicador_atualizacao
        and any(
            _indicador_aplica_ao_atributo(
                texto_novo,
                {atributo},
                indicadores,
            )
            for atributo in atributos_diferentes
        )
    )

    if indicador_parcial:
        return "INDETERMINATE"

    contexto_novo = novo["contextos_temporais"]["atual"]
    contexto_existente = existente["contextos_temporais"]["atual"]

    contexto_historico_existente = (
        existente["contextos_temporais"]["historico"]
    )

    # 8. Atualização explícita de informação histórica.
    if indicador_atualizacao and contexto_historico_existente:
        return "UPDATE"

    # 9. Comparação de períodos históricos.
    comparacao_periodos = comparar_referencias_temporais(
        novo["referencias_temporais"],
        existente["referencias_temporais"],
    )

    # Períodos explicitamente diferentes permitem coexistência,
    # desde que não exista uma atualização explícita.
    if (
        comparacao_periodos["mesmos_periodos"] is False
        and not indicador_atualizacao
    ):
        return "COMPLEMENT"

    # 10. Contextos temporais diferentes.
    if comparar_contextos_temporais(
        novo["contextos_temporais"],
        existente["contextos_temporais"],
    ) == "DISTINTOS":
        return "COMPLEMENT"

    # 11. Contradição entre afirmações atuais.
    if contexto_novo and contexto_existente:
        return "CONTRADICTION"

    # 12. Atualização explícita sem conflito atual.
    if indicador_atualizacao:
        return "UPDATE"

    # 13. Evidência insuficiente.
    return "INDETERMINATE"

