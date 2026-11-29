
# =============================================================
# core/memory/cloudflare_llm.py — LLM especializado em memória
#
# Responsabilidade:
# - Comunicar com a API Cloudflare Workers AI.
# - Executar tarefas de análise e processamento de memória.
# - Retornar resposta, modelo utilizado, consumo e latência.
#
# Este módulo é independente do brain.py e do llm.py.
# Não armazena nem modifica memórias diretamente.
# =============================================================

import os
import time

import requests
from dotenv import load_dotenv

from core.llm_erros import ErroLLM, ErroCota, ErroIndisponivel


load_dotenv()


# =============================================================
# CONFIGURAÇÕES
# =============================================================

URL_BASE = "https://api.cloudflare.com/client/v4/accounts"

TIMEOUT = 90

# Modelo provisório para os primeiros testes.
# A escolha definitiva será feita após os benchmarks.
MODELO_PADRAO = "@cf/openai/gpt-oss-20b"


# =============================================================
# CREDENCIAIS
# =============================================================

def _obter_configuracao():
    """
    Reutiliza as mesmas credenciais da Cloudflare utilizadas
    pelo serviço de geração de imagens.
    """

    token = os.getenv("CLOUDFLARE_API_TOKEN")
    account_id = os.getenv("CLOUDFLARE_ACCOUNT_ID")

    modelo = os.getenv(
        "CLOUDFLARE_MODELO_MEMORIA",
        MODELO_PADRAO
    )

    if not token:
        raise ErroLLM(
            "cloudflare",
            "CLOUDFLARE_API_TOKEN não configurado."
        )

    if not account_id:
        raise ErroLLM(
            "cloudflare",
            "CLOUDFLARE_ACCOUNT_ID não configurado."
        )

    if not modelo:
        raise ErroLLM(
            "cloudflare",
            "Modelo de memória não configurado."
        )

    return token, account_id, modelo


# =============================================================
# VALIDAÇÃO
# =============================================================

def _validar_mensagens(mensagens):
    """
    Verifica se a estrutura enviada segue o formato
    de mensagens compatível com a API.
    """

    if not isinstance(mensagens, list) or not mensagens:
        raise ErroLLM(
            "cloudflare",
            "A lista de mensagens está vazia ou é inválida."
        )

    for mensagem in mensagens:

        if not isinstance(mensagem, dict):
            raise ErroLLM(
                "cloudflare",
                "Formato de mensagem inválido."
            )

        if not isinstance(mensagem.get("role"), str):
            raise ErroLLM(
                "cloudflare",
                "Mensagem sem identificação de role."
            )

        if "content" not in mensagem:
            raise ErroLLM(
                "cloudflare",
                "Mensagem sem conteúdo."
            )


# =============================================================
# REQUISIÇÃO PRINCIPAL
# =============================================================

def perguntar(
    mensagens,
    *,
    max_tokens=500,
    temperature=0.2,
    modelo=None
):
    """
    Envia mensagens para o modelo especializado em memória.

    Parâmetros:
        mensagens:
            Lista de mensagens no formato OpenAI.

        max_tokens:
            Limite de tokens da resposta.

        temperature:
            Controla a aleatoriedade da resposta.

        modelo:
            Permite selecionar outro modelo sem alterar
            a configuração padrão do serviço.

    Retorno:
        {
            "texto": str,
            "modelo": str,
            "uso": {
                "prompt_tokens": int,
                "completion_tokens": int,
                "total_tokens": int,
                "neurons": float
            },
            "latencia_ms": float
        }
    """

    _validar_mensagens(mensagens)

    if not isinstance(max_tokens, int) or max_tokens < 1:
        raise ErroLLM(
            "cloudflare",
            "max_tokens precisa ser um inteiro positivo."
        )

    if not isinstance(temperature, (int, float)):
        raise ErroLLM(
            "cloudflare",
            "temperature precisa ser numérica."
        )

    if not 0 <= temperature <= 2:
        raise ErroLLM(
            "cloudflare",
            "temperature precisa estar entre 0 e 2."
        )

    token, account_id, modelo_padrao = _obter_configuracao()

    modelo_final = modelo or modelo_padrao

    url = (
        f"{URL_BASE}/{account_id}"
        "/ai/v1/chat/completions"
    )

    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json"
    }

    payload = {
        "model": modelo_final,
        "messages": mensagens,
        "max_tokens": max_tokens,
        "temperature": temperature
    }

    inicio = time.perf_counter()

    # ---------------------------------------------------------
    # Comunicação com a API
    # ---------------------------------------------------------

    try:

        resposta = requests.post(
            url,
            headers=headers,
            json=payload,
            timeout=TIMEOUT
        )

    except requests.exceptions.Timeout:
        raise ErroIndisponivel(
            "cloudflare",
            "A API excedeu o tempo limite de resposta."
        )

    except requests.exceptions.ConnectionError:
        raise ErroIndisponivel(
            "cloudflare",
            "Não foi possível estabelecer conexão com a Cloudflare."
        )

    except requests.exceptions.RequestException:
        raise ErroIndisponivel(
            "cloudflare",
            "Falha na comunicação com a API."
        )

    latencia_ms = round(
        (time.perf_counter() - inicio) * 1000,
        2
    )

    # ---------------------------------------------------------
    # Tratamento dos códigos HTTP
    # ---------------------------------------------------------

    if resposta.status_code == 429:
        raise ErroCota(
            "cloudflare",
            "Limite de utilização da API Cloudflare atingido."
        )

    if resposta.status_code >= 500:
        raise ErroIndisponivel(
            "cloudflare",
            f"Servidor Cloudflare indisponível "
            f"(HTTP {resposta.status_code})."
        )

    if not resposta.ok:

        detalhe = resposta.text[:500]

        raise ErroLLM(
            "cloudflare",
            f"Erro HTTP {resposta.status_code}: {detalhe}"
        )

    # ---------------------------------------------------------
    # Interpretação da resposta
    # ---------------------------------------------------------

    
    try:
        dados = resposta.json()

    except ValueError:
        raise ErroLLM(
            "cloudflare",
            "A API retornou uma resposta que não é JSON válido."
        )

    escolhas = dados.get("choices") or []

    if not escolhas:
        raise ErroLLM(
            "cloudflare",
            "A API não retornou nenhuma resposta."
        )

    escolha = escolhas[0] or {}
    mensagem = escolha.get("message") or {}

    # Conteúdo final produzido pelo modelo.
    texto = mensagem.get("content")

    # Informações de diagnóstico, sem expor o raciocínio interno.
    if not isinstance(texto, str) or not texto.strip():

        motivo = escolha.get("finish_reason", "não informado")

        reasoning = mensagem.get("reasoning_content")

        tamanho_reasoning = (
            len(reasoning)
            if isinstance(reasoning, str)
            else 0
        )

        chaves_mensagem = list(mensagem.keys())

        uso_diagnostico = dados.get("usage") or {}

        raise ErroLLM(
            "cloudflare",
            (
                "O modelo não retornou conteúdo utilizável. "
                f"Finish reason: {motivo}. "
                f"Chaves da mensagem: {chaves_mensagem}. "
                f"Tamanho do reasoning_content: {tamanho_reasoning}. "
                f"Uso informado: {uso_diagnostico}."
            )
        )


    # ---------------------------------------------------------
    # Dados de consumo
    # ---------------------------------------------------------

    uso_original = dados.get("usage") or {}

    uso = {
        "prompt_tokens": uso_original.get("prompt_tokens", 0),
        "completion_tokens": uso_original.get("completion_tokens", 0),
        "total_tokens": uso_original.get("total_tokens", 0),
        "neurons": uso_original.get("neurons", 0)
    }

    modelo_retornado = dados.get("model") or modelo_final

    return {
        "texto": texto.strip(),
        "modelo": modelo_retornado,
        "uso": uso,
        "latencia_ms": latencia_ms
    }
