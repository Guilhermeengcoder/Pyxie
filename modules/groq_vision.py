# =============================================================
# modules/groq_vision.py — Visão (imagens) via Groq
#
# Por que um arquivo separado:
#   O modelo de texto da PYXIE (openai/gpt-oss-120b) NÃO enxerga
#   imagens. Para imagens é preciso um modelo multimodal.
#   Aqui reaproveitamos o client e o prompt do groq_ai.py.
#
# Trocar de modelo sem mexer no código:
#   defina GROQ_VISION_MODEL no .env (ex.: GROQ_VISION_MODEL=...)
#   Modelos com visão: https://console.groq.com/docs/vision
# =============================================================

import os
import re

from core import usage_groq
from modules.groq_ai import client, traduzir_erro_groq
from core.usage import registrar_headers
from core.llm_erros import ErroLLM

GROQ_VISION_MODEL = os.getenv("GROQ_VISION_MODEL", "qwen/qwen3.8-27b")

MAX_TOKENS_RESPOSTA = 3000


def _prompt_visao(pergunta: str, memoria: str) -> str:
    memoria = (memoria or "")[-1200:]
    return (
        "Você é a PYXIE, assistente pessoal criada por Guilherme. "
        "Responda em português, de forma direta e amigável, com base no que "
        "vê na(s) imagem(ns). Não use marcações [[...]].\n\n"
        f"### Histórico\n{memoria or 'Início da conversa.'}\n\n"
        f"### Usuário\n{pergunta}\n\n### PYXIE"
    )


def perguntar_groq_imagem(comando: str, imagem_data_url: str, memoria: str = "") -> str:
    """
    comando          -> o que o usuário escreveu (pode vir vazio)
    imagem_data_url  -> "data:image/jpeg;base64,...."
    memoria          -> histórico curto da conversa (texto)

    Em caso de falha levanta ErroCota, ErroIndisponivel ou ErroLLM.
    """
    pergunta = (comando or "").strip() or "Descreva o que você vê nesta imagem."

    if isinstance(imagem_data_url, (list, tuple)):
        imagens = list(imagem_data_url)
    elif isinstance(imagem_data_url, str):
       imagens = [imagem_data_url]
    else:
        imagens = []

    pergunta += (
        f"\n(O usuário anexou {len(imagens)} imagem(ns). Responda com base no que você "
        "vê nelas. Se precisar pensar ou rascunhar, faça isso antes; escreva a resposta "
        "final, limpa e sem autocorreções, entre <resposta> e </resposta>.)"
    )

    prompt = _prompt_visao(pergunta, memoria)

    conteudo = [{"type": "text", "text": prompt}] + [
        {"type": "image_url", "image_url": {"url": u}} for u in imagens
    ]

    try:
        resposta_bruta = client.chat.completions.with_raw_response.create(
            model=GROQ_VISION_MODEL,
            messages=[{"role": "user", "content": conteudo}],
            max_completion_tokens=MAX_TOKENS_RESPOSTA,
            reasoning_effort="none",
        )

        try:
            registrar_headers(resposta_bruta.headers, GROQ_VISION_MODEL)
        except Exception:
            pass

        response = resposta_bruta.parse()

        uso = getattr(response, "usage", None)
        if uso:
            print(
                f"[Groq visão] {GROQ_VISION_MODEL} tokens: entrada={uso.prompt_tokens} "
                f"saída={uso.completion_tokens} total={uso.total_tokens}"
            )
            try:
                usage_groq.registrar(GROQ_VISION_MODEL, uso.total_tokens)
            except Exception as e:
                print(f"[usage_groq] {e}")

        escolha = response.choices[0]
        texto = escolha.message.content or ""
        if escolha.finish_reason == "length" and texto:
            texto = texto.split("<resposta>")[-1]
            texto += "\n\n(A resposta foi cortada; peça para eu continuar.)"

        texto = re.sub(r"<think>.*?</think>", "", texto, flags=re.DOTALL).strip()
        achados = re.findall(r"<resposta>(.*?)</resposta>", texto, flags=re.DOTALL)
        texto = achados[-1].strip() if achados else re.sub(r"</?resposta>", "", texto).strip()

    except ErroLLM:
        raise
    except Exception as e:
        erro = traduzir_erro_groq(e)
        print(f"[Groq visão] {erro}")
        raise erro from e

    if not texto:
        raise ErroLLM("groq", "resposta vazia da visão")

    return texto