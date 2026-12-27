import os
import secrets
import uuid
import time
import asyncio
import json
import threading
from concurrent.futures import Future, ThreadPoolExecutor
from typing import List, Literal, Optional
from core import sandbox


from core.llm_erros import ErroLLM, ErroCota, mensagem_de_erro_llm
from fastapi import Depends, FastAPI, Header, HTTPException

from core import edicao_arquivo
from core import usage_groq
from fastapi.responses import FileResponse, Response, StreamingResponse
from core import cloudflare_imagem
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from core.brain import brain
from core.observability import ObservabilitySession, bind_observability
from core import usage
from core import usage_gemini
from modules.groq_ai import GROQ_MODEL
from core import llm
from core import llm_config
from core import usage_servicos
from core import db
from core import galeria
from core import projetos
from core.filtro_segredos import detectar_segredos
from api import voz
from core import resumo_arquivo
from core import reminder
from core.memory import storage as memoria_storage
from core import arquivos_office
from core import executor


# Sem /docs nem /openapi.json públicos: não mostram o mapa da API a estranhos.
app = FastAPI(
    title="PYXIE API",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


# Processamentos SSE usam um executor próprio. Assim, uma desconexão do
# cliente não libera a vaga enquanto a chamada síncrona ao modelo continua.
MAX_STREAM_PROCESSOS = 4
_STREAM_EXECUTOR = ThreadPoolExecutor(
    max_workers=MAX_STREAM_PROCESSOS,
    thread_name_prefix="pyxie-stream",
)
_STREAM_SLOTS = threading.BoundedSemaphore(MAX_STREAM_PROCESSOS)
_STREAM_FUTURES: set[Future] = set()
_STREAM_FUTURES_LOCK = threading.Lock()


def _registrar_stream(futuro: Future) -> None:
    """Acompanha a Future e libera a vaga somente quando ela terminar."""
    with _STREAM_FUTURES_LOCK:
        _STREAM_FUTURES.add(futuro)

    def _ao_concluir(concluido: Future) -> None:
        with _STREAM_FUTURES_LOCK:
            _STREAM_FUTURES.discard(concluido)
        _STREAM_SLOTS.release()

    futuro.add_done_callback(_ao_concluir)


def exigir_token(x_pyxie_token: Optional[str] = Header(default=None)):
    """Exige o header X-Pyxie-Token igual a PYXIE_TOKEN.

    O token é lido a cada chamada (não no import). Sem PYXIE_TOKEN no
    servidor, tudo é recusado: melhor travado do que aberto por esquecimento.
    """
    esperado = (os.getenv("PYXIE_TOKEN") or "").strip()

    if not esperado:
        raise HTTPException(
            status_code=503,
            detail="PYXIE_TOKEN não configurado no servidor.",
        )

    enviado = (x_pyxie_token or "").strip()

    # compare_digest evita vazar o token por tempo de resposta;
    # encode() evita erro com caracteres não ASCII.
    if not secrets.compare_digest(enviado.encode(), esperado.encode()):
        raise HTTPException(status_code=401, detail="Token inválido ou ausente.")

# ~4,5 MB de imagem em base64. O front-end já reduz a foto antes de enviar
# (lado máximo de 1280px), então isso só protege contra abuso.
MAX_IMAGEM_CHARS = 6_000_000


class MensagemHistorico(BaseModel):
    role: str       # "user" ou "assistant"
    content: str
    
    
class ArquivoChat(BaseModel):
    nome: str
    conteudo: str
    
class ArquivoBinario(BaseModel):
    nome: str
    dados: str   # base64 puro, sem "data:..."    

class Pergunta(BaseModel):
    mensagem: str = ""
    chat_id: str = "default"
    # O front-end ainda envia isso; por enquanto o brain não usa.
    historico: Optional[List[MensagemHistorico]] = None
    imagem: Optional[str] = None
    arquivo: Optional[ArquivoChat] = None
    arquivo_bin: Optional[ArquivoBinario] = None


class NovoModo(BaseModel):
    modo: Literal["groq", "gemini", "auto"]
    

class NovoProjeto(BaseModel):
    nome: str
    instrucoes: str = ""


class AtualizarProjeto(BaseModel):
    nome: Optional[str] = None
    instrucoes: Optional[str] = None


class ArquivoProjeto(BaseModel):
    nome: str
    conteudo: str


class MensagemProjeto(BaseModel):
    papel: Literal["user", "assistant"]
    conteudo: str
    
    
class PerguntaProjeto(BaseModel):
    mensagem: str = ""
    imagem: Optional[str] = None
    
def _uso_atual() -> dict:
    """Uso do provedor que o painel deve mostrar (com 'provedor' e 'modo')."""
    provedor = llm.provedor_do_painel()

    if provedor == "gemini":
        dados = usage_gemini.obter()
    else:
        dados = usage.ultimo()
        dados.update(usage_groq.obter(GROQ_MODEL))
        dados["gemini_uso"] = usage_gemini.obter()

    dados["provedor"] = provedor
    dados["modo"] = llm_config.obter_modo()
    return dados

class Execucao(BaseModel):
    codigo: str
    linguagem: str = "python"
    entrada: str = ""

@app.post("/executar", dependencies=[Depends(exigir_token)])
def executar_codigo(e: Execucao):
    return executor.executar(e.codigo, e.linguagem, e.entrada)



# IMPORTANTE: estes endpoints são "def" (não "async def") de propósito.
# O rastreio do provedor é por thread; a requisição inteira precisa
# rodar na mesma thread.
@app.post("/perguntar", dependencies=[Depends(exigir_token)])
def perguntar(pergunta: Pergunta):

    llm.iniciar_rastreio()
    
    sessao = brain.sessions.get(pergunta.chat_id)
    sessao.imagem_pendente = None
    sessao.busca_pendente = None

    if pergunta.imagem:
        if (
            not pergunta.imagem.startswith("data:image/")
            or len(pergunta.imagem) > MAX_IMAGEM_CHARS
        ):
            raise HTTPException(status_code=400, detail="Imagem inválida ou grande demais.")

    if not pergunta.mensagem.strip() and not pergunta.imagem and not pergunta.arquivo and not pergunta.arquivo_bin:        
       raise HTTPException(status_code=400, detail="Mensagem vazia.")

    mensagem = pergunta.mensagem
    
    if pergunta.arquivo_bin and not pergunta.imagem:
        ab = pergunta.arquivo_bin

        def _resp(texto, arquivo=None):
            sessao.stm.add_message("user", f"[arquivo anexado: {ab.nome}] {pergunta.mensagem}")
            sessao.stm.add_message("assistant", texto)
            sessao.ultima_pergunta = pergunta.mensagem
            return {
                "resposta": texto,
                "imagem_id": None,
                "memoria_candidata": False,
                "arquivo_editado": arquivo,
                "uso": _uso_atual(),
                "aviso": llm.aviso_da_requisicao(),
            }

        # Planilhas e documentos têm dados pessoais: nunca vão ao Gemini gratuito.
        if not llm.provedor_confiavel():
            return _resp("Planilhas e documentos só funcionam com o modelo Groq ativo, "
                         "para não enviar seus dados ao Gemini. Troque o modo e envie de novo.")
        try:
            ext, dados = arquivos_office.preparar(ab.nome, ab.dados)

            if arquivos_office.pedido_de_edicao(mensagem):
                r = arquivos_office.editar(ext, ab.nome, dados, mensagem)
                return _resp(r["resposta"], r["arquivo"])

            # Mantém a mensagem abaixo do limite "longo" (que mandaria ao Gemini).
            limite = max(1500, 5400 - len(mensagem))
            texto_arq = arquivos_office.extrair_texto(ext, ab.nome, dados, mensagem, limite)
        except arquivos_office.ArquivoInvalido as e:
            return _resp(str(e))   # 200 de propósito: o front só mostra erro genérico em não-200
        except ErroLLM as erro:
            raise HTTPException(status_code=503, detail=mensagem_de_erro_llm(erro))

        achados = detectar_segredos(texto_arq)
        if achados:
            return _resp("O arquivo parece ter senha ou chave (" + ", ".join(achados)
                         + "). Remova esse trecho e envie de novo.")

        mensagem = (
            (mensagem.strip() or "Resuma o arquivo anexado.")
            + f"\n\n[Arquivo anexado: {ab.nome}]\n```\n{texto_arq}\n```"
        )

    if pergunta.arquivo and not pergunta.imagem:
        arq = pergunta.arquivo

        if len(arq.conteudo) > 500_000:
            raise HTTPException(status_code=413, detail="Arquivo grande demais (máximo 500 KB).")
        
        if edicao_arquivo.eh_pedido_de_edicao(mensagem):
         try:
             r = edicao_arquivo.editar(arq.nome, arq.conteudo, mensagem)
         except ErroLLM as erro:
             raise HTTPException(status_code=503, detail=mensagem_de_erro_llm(erro))

         # O arquivo inteiro NÃO entra no histórico (economiza tokens).
         sessao.stm.add_message("user", f"[arquivo anexado: {arq.nome}] {mensagem}")
         sessao.stm.add_message("assistant", r["resposta"])
         sessao.ultima_pergunta = mensagem

         return {
             "resposta": r["resposta"],
             "imagem_id": None,
             "memoria_candidata": False,
             "arquivo_editado": r["arquivo"],
             "uso": _uso_atual(),
             "aviso": llm.aviso_da_requisicao(),
         }

        try:
            resumo = resumo_arquivo.resumir(arq.nome, arq.conteudo)
        except ErroLLM as erro:
            raise HTTPException(status_code=503, detail=mensagem_de_erro_llm(erro))

        # A cerca ``` faz o brain tratar como conteúdo extenso (vai direto ao
        # modelo, sem atalhos de memória) e marca o texto como dado.
        mensagem = (
            (mensagem.strip() or "Resuma o arquivo anexado.")
            + f"\n\n[Arquivo anexado: {arq.nome}]\n```\n{resumo}\n```"
        )
        
    inicio = time.perf_counter()

    if pergunta.imagem:
        resposta = brain.processar_imagem(
            pergunta.mensagem, pergunta.imagem, chat_id=pergunta.chat_id,
        )
    else:
        resposta = brain.process(mensagem, chat_id=pergunta.chat_id)
        
    print(f"[total] {time.perf_counter() - inicio:.1f}s")

    imagem_id = sessao.imagem_pendente
    sessao.imagem_pendente = None

    return {
        "resposta": resposta,
        "imagem_id": imagem_id,
        "memoria_candidata": sessao.busca_pendente is not None,
        "uso": _uso_atual(),
        "aviso": llm.aviso_da_requisicao(),
    }


@app.post("/perguntar/stream", dependencies=[Depends(exigir_token)])
async def perguntar_stream(pergunta: Pergunta):
    """
    Versão SSE de /perguntar.

    O processamento completo continua em uma thread dedicada, preservando
    o rastreamento do provedor. A sessão de observabilidade é vinculada
    nessa mesma thread e seus eventos são consumidos pela resposta HTTP.
    """
    observabilidade = ObservabilitySession(chat_id=pergunta.chat_id)

    def _executar_com_observabilidade():
        try:
            with bind_observability(observabilidade):
                # Reutiliza toda a validação e o fluxo já existentes em
                # /perguntar, sem duplicar regras para anexos, imagens etc.
                return perguntar(pergunta)
        finally:
            observabilidade.finish()

    async def _gerar_eventos():
        vaga_adquirida = _STREAM_SLOTS.acquire(blocking=False)
        if not vaga_adquirida:
            dados = json.dumps(
                {
                    "status_code": 503,
                    "detail": "Limite de processamentos simultâneos atingido. Tente novamente.",
                },
                ensure_ascii=False,
                separators=(",", ":"),
            )
            yield f"event: error\ndata: {dados}\n\n"
            return

        tarefa = None
        future_registrada = False

        try:
            try:
                tarefa = _STREAM_EXECUTOR.submit(_executar_com_observabilidade)
            except Exception:
                # Se o executor não aceitar a tarefa, a vaga ainda pertence
                # a esta requisição e precisa ser liberada aqui.
                _STREAM_SLOTS.release()
                vaga_adquirida = False
                raise

            _registrar_stream(tarefa)
            future_registrada = True

            # Drena os eventos até a thread concluir e a fila ser esvaziada.
            while True:
                evento = await asyncio.to_thread(
                    observabilidade.next_event, 0.5
                )

                if evento is not None:
                    # Não transmitir detalhes que possam conter o texto da
                    # tarefa ou outros dados da solicitação.
                    evento_publico = dict(evento)
                    detalhes = evento_publico.get("details") or {}
                    chaves_seguras = {
                        "servico",
                        "quantidade_urls",
                        "conteudo_extenso",
                        "quantidade_tarefas",
                        "acao",
                        "busca",
                        "destino",
                        "regra",
                        "confianca",
                        "motivo",
                        "provedor_confiavel",
                        "memoria_fixa_encontrada",
                        "erro_tipo",
                    }
                    evento_publico["details"] = {
                        chave: valor
                        for chave, valor in detalhes.items()
                        if chave in chaves_seguras
                        and isinstance(valor, (str, int, float, bool))
                    }

                    dados = json.dumps(
                        evento_publico,
                        ensure_ascii=False,
                        separators=(",", ":"),
                    )
                    yield f"event: activity\ndata: {dados}\n\n"

                elif observabilidade.finished:
                    break
                else:
                    # Mantém a conexão viva durante etapas demoradas sem
                    # gerar eventos artificiais de atividade.
                    yield ": keep-alive\n\n"

            try:
                # shield impede o cancelamento do Future subjacente se o
                # cliente desconectar durante a espera pelo resultado.
                resultado = await asyncio.shield(asyncio.wrap_future(tarefa))
            except HTTPException as erro:
                dados = json.dumps(
                    {
                        "status_code": erro.status_code,
                        "detail": erro.detail,
                    },
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
                yield f"event: error\ndata: {dados}\n\n"
            except Exception as erro:
                print(f"[perguntar stream] {type(erro).__name__}: {erro}")
                dados = json.dumps(
                    {"detail": "Não foi possível processar a solicitação."},
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
                yield f"event: error\ndata: {dados}\n\n"
            else:
                dados = json.dumps(
                    resultado,
                    ensure_ascii=False,
                    separators=(",", ":"),
                    default=str,
                )
                yield f"event: result\ndata: {dados}\n\n"

        except asyncio.CancelledError:
            # A desconexão não interrompe com segurança uma chamada síncrona
            # já iniciada. A Future continua no executor e seu callback
            # libera a vaga somente quando o processamento realmente acabar.
            raise
        finally:
            # Depois do registro, a vaga pertence ao callback da Future.
            # Antes disso, esta coroutine ainda é responsável por liberá-la.
            if not future_registrada and vaga_adquirida:
                _STREAM_SLOTS.release()

    return StreamingResponse(
        _gerar_eventos(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )



@app.post("/regenerar/{chat_id}", dependencies=[Depends(exigir_token)])
def regenerar_resposta(chat_id: str):
    llm.iniciar_rastreio()

    resultado = brain.regenerar(chat_id=chat_id)

    if not resultado["ok"]:
        raise HTTPException(
            status_code=400,
            detail=resultado["erro"]
        )

    return {
        "resposta": resultado["resposta"],
        "uso": _uso_atual(),
        "aviso": llm.aviso_da_requisicao(),
    }



@app.delete("/chat/{chat_id}", dependencies=[Depends(exigir_token)])
def encerrar_chat(chat_id: str):
    brain.sessions.delete(chat_id)
    return {"ok": True}

@app.post("/memoria/guardar/{chat_id}", dependencies=[Depends(exigir_token)])
def guardar_memoria(chat_id: str):
    llm.iniciar_rastreio()
    return brain.guardar_da_pesquisa(chat_id)


@app.get("/uso", dependencies=[Depends(exigir_token)])
def uso():
    return _uso_atual()


# Quem tiver a URL consegue trocar o modo. Trocar para o Gemini não vaza
# memória (a trava do llm.py continua valendo), mas muda o comportamento.
@app.get("/modo", dependencies=[Depends(exigir_token)])
def ler_modo():
    return {"modo": llm_config.obter_modo(), "modos": list(llm_config.MODOS)}


@app.post("/modo", dependencies=[Depends(exigir_token)])
def trocar_modo(novo: NovoModo):
    llm_config.definir_modo(novo.modo)
    return {"modo": llm_config.obter_modo(), "modos": list(llm_config.MODOS)}


@app.get("/uso/servicos", dependencies=[Depends(exigir_token)])
def uso_servicos():
    return usage_servicos.obter_todos()

@app.get("/imagens/{imagem_id}", dependencies=[Depends(exigir_token)])
def ver_imagem(imagem_id: str):
    caminho = (
        cloudflare_imagem.caminho_da_imagem(imagem_id)
        or galeria.garantir_em_disco(imagem_id)
    )
    if not caminho:
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")
    return FileResponse(caminho)

# =============================================================
# GALERIA DE IMAGENS
# =============================================================

@app.get("/galeria", dependencies=[Depends(exigir_token)])
def listar_galeria(limite: int = 100):
    return galeria.listar(limite)


@app.get("/galeria/{imagem_id}/miniatura", dependencies=[Depends(exigir_token)])
def miniatura_galeria(imagem_id: str):
    dados = galeria.obter_miniatura(imagem_id)
    if not dados:
        raise HTTPException(status_code=404, detail="Miniatura não encontrada.")
    return Response(content=dados, media_type="image/jpeg")


@app.delete("/galeria/{imagem_id}", dependencies=[Depends(exigir_token)])
def excluir_da_galeria(imagem_id: str):
    if not galeria.excluir(imagem_id):
        raise HTTPException(status_code=404, detail="Imagem não encontrada.")
    return {"ok": True}


# =============================================================
# PROJETOS — PostgreSQL (Neon)
# =============================================================

@app.get("/projetos", dependencies=[Depends(exigir_token)])
def listar_projetos():
    return db.listar_projetos() or []


@app.post("/projetos", dependencies=[Depends(exigir_token)])
def criar_projeto(projeto: NovoProjeto):
    try:
        resultado = db.criar_projeto(
            projeto.nome,
            projeto.instrucoes,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    if resultado is None:
        raise HTTPException(
            status_code=503,
            detail="Banco de dados indisponível.",
        )

    return resultado


@app.get("/projetos/{projeto_id}", dependencies=[Depends(exigir_token)])
def buscar_projeto(projeto_id: int):
    projeto = db.buscar_projeto(projeto_id)

    if projeto is None:
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")

    return projeto


@app.patch("/projetos/{projeto_id}", dependencies=[Depends(exigir_token)])
def atualizar_projeto(projeto_id: int, dados: AtualizarProjeto):
    campos = dados.model_dump(exclude_unset=True)

    try:
        projeto = db.atualizar_projeto(projeto_id, **campos)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    if projeto is None:
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")

    return projeto


@app.delete("/projetos/{projeto_id}", dependencies=[Depends(exigir_token)])
def excluir_projeto(projeto_id: int):
    if not db.excluir_projeto(projeto_id):
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")

    return {"ok": True}


# =============================================================
# ARQUIVOS DE CONHECIMENTO DOS PROJETOS
# =============================================================

@app.get(
    "/projetos/{projeto_id}/arquivos",
    dependencies=[Depends(exigir_token)],
)
def listar_arquivos_projeto(projeto_id: int):
    if db.buscar_projeto(projeto_id) is None:
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")

    return db.listar_arquivos_projeto(projeto_id) or []


@app.get(
    "/projetos/{projeto_id}/arquivos/{nome}",
    dependencies=[Depends(exigir_token)],
)
def buscar_arquivo_projeto(projeto_id: int, nome: str):
    arquivo = db.buscar_arquivo_projeto(projeto_id, nome)

    if arquivo is None:
        raise HTTPException(status_code=404, detail="Arquivo não encontrado.")

    return arquivo


@app.put(
    "/projetos/{projeto_id}/arquivos",
    dependencies=[Depends(exigir_token)],
)
def salvar_arquivo_projeto(projeto_id: int, arquivo: ArquivoProjeto):
    if db.buscar_projeto(projeto_id) is None:
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")

    if len(arquivo.conteudo) > 500_000:
        raise HTTPException(status_code=413, detail="Arquivo grande demais (máximo 500 KB).")

    achados = detectar_segredos(arquivo.conteudo)
    if achados:
        raise HTTPException(
            status_code=400,
            detail="O arquivo parece ter senha ou chave (" + ", ".join(achados)
            + "). Remova esse trecho e envie de novo.",
        )

    resumo = None
    if len(arquivo.conteudo) > resumo_arquivo.LIMITE_DIRETO:
        try:
            resumo = resumo_arquivo.resumir(arquivo.nome, arquivo.conteudo)
        except ErroLLM as erro:
            print(f"[resumo arquivo] {erro}")

    try:
        resultado = db.salvar_arquivo_projeto(
            projeto_id,
            arquivo.nome,
            arquivo.conteudo,
            resumo=resumo,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    if resultado is None:
        raise HTTPException(
            status_code=503,
            detail="Não foi possível salvar o arquivo.",
        )

    return resultado


@app.delete(
    "/projetos/{projeto_id}/arquivos/{nome}",
    dependencies=[Depends(exigir_token)],
)
def excluir_arquivo_projeto(projeto_id: int, nome: str):
    if not db.excluir_arquivo_projeto(projeto_id, nome):
        raise HTTPException(status_code=404, detail="Arquivo não encontrado.")

    return {"ok": True}


# =============================================================
# HISTÓRICO PERMANENTE DOS PROJETOS
# =============================================================

@app.get(
    "/projetos/{projeto_id}/mensagens",
    dependencies=[Depends(exigir_token)],
)
def listar_mensagens_projeto(projeto_id: int, limite: int = 50):
    if db.buscar_projeto(projeto_id) is None:
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")

    return db.listar_mensagens_projeto(projeto_id, limite)


@app.post(
    "/projetos/{projeto_id}/mensagens",
    dependencies=[Depends(exigir_token)],
)
def registrar_mensagem_projeto(
    projeto_id: int,
    mensagem: MensagemProjeto,
):
    if db.buscar_projeto(projeto_id) is None:
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")

    resultado = db.registrar_mensagem_projeto(
        projeto_id,
        mensagem.papel,
        mensagem.conteudo,
    )

    if resultado is None:
        raise HTTPException(
            status_code=503,
            detail="Não foi possível registrar a mensagem.",
        )

    return resultado

@app.delete(
    "/projetos/{projeto_id}/mensagens",
    dependencies=[Depends(exigir_token)],
)
def limpar_mensagens_projeto(projeto_id: int):
    if db.buscar_projeto(projeto_id) is None:
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")
    return {"apagadas": db.limpar_mensagens_projeto(projeto_id)}

@app.post(
    "/projetos/{projeto_id}/perguntar",
    dependencies=[Depends(exigir_token)],
)
def perguntar_no_projeto(projeto_id: int, pergunta: PerguntaProjeto):
    llm.iniciar_rastreio()

    texto = pergunta.mensagem.strip()

    if pergunta.imagem and (
        not pergunta.imagem.startswith("data:image/")
        or len(pergunta.imagem) > MAX_IMAGEM_CHARS
    ):
        raise HTTPException(status_code=400, detail="Imagem inválida ou grande demais.")

    if not texto and not pergunta.imagem:
        raise HTTPException(status_code=400, detail="Mensagem vazia.")
    try:
        resposta = projetos.perguntar(projeto_id, texto, pergunta.imagem)
    except LookupError:
        raise HTTPException(status_code=404, detail="Projeto não encontrado.")
    except ErroLLM as erro:
        raise HTTPException(status_code=503, detail=mensagem_de_erro_llm(erro))

    return {
        "resposta": resposta,
        "uso": _uso_atual(),
        "aviso": llm.aviso_da_requisicao(),
    }
    

@app.post("/executar", dependencies=[Depends(exigir_token)])
def executar_codigo(e: Execucao):
    try:
        return sandbox.executar(e.linguagem, e.codigo, e.stdin)
    except ValueError as erro:
        raise HTTPException(status_code=400, detail=str(erro))
    except ErroCota:
        raise HTTPException(status_code=429, detail="Limite diário de execuções atingido.")
    except ErroLLM as erro:
        print(f"[sandbox] {erro}")
        raise HTTPException(status_code=503, detail="O sandbox não está disponível agora.")
    
@app.get("/lembretes/vencidos", dependencies=[Depends(exigir_token)])
def lembretes_vencidos():
    try:
        return {"lembretes": reminder.pegar_vencidos()}
    except Exception as e:
        print(f"[lembretes] {e}")
        return {"lembretes": []}
    
def _uuid_ou_400(valor: str) -> str:
    try:
        return str(uuid.UUID(valor))
    except ValueError:
        raise HTTPException(status_code=400, detail="Identificador inválido.")


@app.get("/memorias", dependencies=[Depends(exigir_token)])
def listar_memorias(
    categoria: Optional[str] = None,
    status: Optional[str] = "active",
    limite: int = 100,
):
    try:
        itens = memoria_storage.listar(
            categoria=categoria or None,
            status=status or None,
            limite=max(1, min(limite, 500)),
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        print(f"[memorias] {e}")
        raise HTTPException(status_code=503, detail="Banco de dados indisponível.")
    return [m.to_dict() for m in itens]


@app.post("/memorias/{memoria_id}/arquivar", dependencies=[Depends(exigir_token)])
def arquivar_memoria(memoria_id: str):
    if not memoria_storage.arquivar(_uuid_ou_400(memoria_id)):
        raise HTTPException(status_code=404, detail="Lembrança não encontrada.")
    return {"ok": True}


@app.delete("/memorias/{memoria_id}", dependencies=[Depends(exigir_token)])
def excluir_memoria(memoria_id: str):
    if not memoria_storage.excluir(_uuid_ou_400(memoria_id)):
        raise HTTPException(status_code=404, detail="Lembrança não encontrada.")
    return {"ok": True}
    
app.include_router(voz.router)

app.mount(
    "/",
    StaticFiles(directory="frontend", html=True),
    name="frontend"
)