
from core.memory.validator import (
    analisar_evidencias,
    comparar_entidades,
    classificar_relacao_deterministica,
    _indicador_foi_negado,
    _indicadores_validos,
    INDICADORES_CORRECAO,
)

nova = "Não houve correção: o PYXIE utiliza Python 3.13."
existente = "O PYXIE utiliza Python 3.11."

print("=" * 65)
print("DIAGNÓSTICO DO VALIDATOR")
print("=" * 65)

for nome, texto in [
    ("MEMÓRIA NOVA", nova),
    ("MEMÓRIA EXISTENTE", existente),
]:
    evidencias = analisar_evidencias(texto)

    print(f"\n--- {nome} ---")
    print("Texto normalizado:", evidencias["texto"])
    print("Indicadores:", evidencias["indicadores"])
    print("Contexto temporal:", evidencias["contextos_temporais"])
    print("Valores por atributo:", evidencias["valores_por_atributo"])
    print("Entidades:", evidencias["entidades"])

    normalizado = evidencias["texto"]

    posicao = normalizado.find("correcao")
    if posicao >= 0:
        print(
            "Correção está negada:",
            _indicador_foi_negado(normalizado, posicao),
        )

    posicao = normalizado.find("utiliza")
    if posicao >= 0:
        print(
            "Utiliza está negado:",
            _indicador_foi_negado(normalizado, posicao),
        )

    print(
        "Indicadores de correção válidos:",
        _indicadores_validos(normalizado, INDICADORES_CORRECAO),
    )

print("\n--- COMPARAÇÃO DE ENTIDADES ---")
print(comparar_entidades(nova, existente))

print("\n--- CLASSIFICAÇÃO FINAL ---")
print(classificar_relacao_deterministica(nova, existente))
