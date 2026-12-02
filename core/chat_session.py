import time
import threading

from core.context import Context
from core.memory.short_term import ShortTermMemory, apagar_historico


MAX_TELAS = 8

class ChatSession:
    """Tudo que pertence a UM chat: STM + contexto. Nada é compartilhado."""

    def __init__(self, chat_id: str):
        self.stm = ShortTermMemory(chat_id=chat_id)
        self.chat_id   = chat_id
        self.context   = Context()
        self.context_anterior = None
        self.ultima_pergunta = None
        self.last_used = time.time()
        self.imagem_pendente = None   # id da imagem gerada nesta resposta
        self.ultima_imagem_id = None   # imagem mais recente (enviada, gerada ou editada)               
        self.restrito = False   # canal de voz: sem memória fixa
        self.memoria_pendente = None   # {"op": dict, "ate": timestamp}
        self.busca_pendente = None   # {"pergunta", "resposta", "ate"}
        self.lock = threading.RLock()   # texto e voz não rodam o brain ao mesmo tempo
        self.telas = {}                 # {numero: {"pedido","texto","imagem_id","criada_em"}}
        self.proxima_tela = 1

        # Última descrição usada para gerar imagem (permite refinar:
        # "deixa as asas mais claras" reaproveita o pedido anterior).
        self.ultima_descricao_imagem = None

        # Dados necessários para regenerar uma resposta da IA.
        self.regeneracao_pergunta = None
        self.regeneracao_contexto = None
        self.regeneracao_memoria_fixa = ""
        self.regeneracao_leve = False
        self.regeneracao_tarefa = "conversa"

    def touch(self):
        self.last_used = time.time()
        
    def criar_tela(self, pedido, texto, imagem_id=None) -> int:
        n = self.proxima_tela
        self.proxima_tela += 1
        self.telas[n] = {
            "pedido": pedido,
            "texto": texto,
            "imagem_id": imagem_id,
            "criada_em": time.time(),
        }
        while len(self.telas) > MAX_TELAS:
            del self.telas[min(self.telas)]
        return n

    def reiniciar_telas(self):
        self.telas.clear()
        self.proxima_tela = 1


class SessionManager:

    def __init__(self, ttl_minutes: int = 30, max_sessions: int = 100):
        self._sessions: dict[str, ChatSession] = {}
        self._lock         = threading.Lock()
        self._ttl_seconds  = ttl_minutes * 60
        self._max_sessions = max_sessions

    def get(self, chat_id: str) -> ChatSession:
        chat_id = (chat_id or "default").strip()

        with self._lock:
            self._purge()

            sessao = self._sessions.get(chat_id)
            if sessao is None:
                sessao = ChatSession(chat_id)
                self._sessions[chat_id] = sessao

            sessao.touch()
            return sessao

    def delete(self, chat_id: str) -> bool:
        with self._lock:
            existia = self._sessions.pop(chat_id, None) is not None
        apagar_historico(chat_id)
        return existia

    def _purge(self):
        agora = time.time()

        # remove sessões inativas
        expiradas = [
            cid for cid, s in self._sessions.items()
            if agora - s.last_used > self._ttl_seconds
        ]
        for cid in expiradas:
            del self._sessions[cid]

        # limite de segurança: remove as mais antigas
        while len(self._sessions) > self._max_sessions:
            mais_antiga = min(self._sessions, key=lambda c: self._sessions[c].last_used)
            del self._sessions[mais_antiga]
            
    def criar_tela(self, pedido, texto, imagem_id=None) -> int:
        n = self.proxima_tela
        self.proxima_tela += 1          # o número nunca é reaproveitado
        self.telas[n] = {
            "pedido": pedido,
            "texto": texto,
            "imagem_id": imagem_id,
            "criada_em": time.time(),
        }
        while len(self.telas) > MAX_TELAS:
            del self.telas[min(self.telas)]
        return n

    def reiniciar_telas(self):
        self.telas.clear()
        self.proxima_tela = 1