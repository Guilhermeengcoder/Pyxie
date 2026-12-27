"""
Núcleo de observabilidade da PYXIE.

Este módulo registra atividades reais do processamento sem interferir nas
decisões do cérebro. Ele é independente do FastAPI e do transporte SSE.

Uso básico:

    from core.observability import (
        ObservabilitySession,
        bind_observability,
        activity,
    )

    observabilidade = ObservabilitySession(chat_id=chat_id)

    with bind_observability(observabilidade):
        with activity(
            "classificacao",
            "Analisando sua solicitação",
            details={"destino": "ollama"},
        ):
            ...

    observabilidade.finish()

A integração com a API deverá consumir observabilidade.next_event() e
transformar cada evento em uma mensagem SSE. Não execute finish() antes de
todas as atividades em segundo plano que devam pertencer a esta sessão.
"""

from __future__ import annotations

import contextvars
import queue
import threading
import time
import uuid

from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator, Mapping


# O contexto é local à execução. Para threads criadas manualmente, associe
# explicitamente a mesma sessão usando bind_observability().
_CURRENT_SESSION: contextvars.ContextVar["ObservabilitySession | None"] = (
    contextvars.ContextVar("pyxie_observability_session", default=None)
)


def _utc_now() -> str:
    """Timestamp UTC em formato ISO 8601."""
    return datetime.now(timezone.utc).isoformat()


def _safe_details(details: Mapping[str, Any] | None) -> dict[str, Any]:
    """
    Converte detalhes para um formato simples e serializável.

    Importante: esta função NÃO detecta segredos nem dados pessoais.
    Quem instrumenta o código deve enviar somente metadados seguros:
    nomes de serviços, destino, contagem de resultados, duração etc.
    Nunca envie prompts, tokens, chaves, conteúdo de memória ou arquivos.
    """
    if not details:
        return {}

    result: dict[str, Any] = {}
    for key, value in details.items():
        if not isinstance(key, str):
            continue

        if value is None or isinstance(value, (str, int, float, bool)):
            result[key] = value
        elif isinstance(value, (list, tuple)):
            result[key] = [
                item
                for item in value[:20]
                if item is None or isinstance(item, (str, int, float, bool))
            ]
        else:
            # Evita armazenar objetos arbitrários, que podem conter dados
            # sensíveis ou não ser serializáveis em JSON.
            result[key] = str(value)[:160]

    return result


class ObservabilitySession:
    """
    Sessão de eventos associada a uma única requisição/conversa.

    - publish(): publica eventos na fila consumida pelo stream.
    - next_event(): aguarda o próximo evento; retorna None ao finalizar.
    - snapshot(): devolve uma cópia dos eventos armazenados.
    - finish(): sinaliza que não haverá novos eventos.

    A fila e o histórico são protegidos para uso entre threads.
    """

    def __init__(
        self,
        chat_id: str | None = None,
        *,
        history_limit: int = 300,
        queue_limit: int = 500,
    ) -> None:
        self.session_id = str(uuid.uuid4())
        self.chat_id = str(chat_id) if chat_id is not None else None

        self._history_limit = max(1, int(history_limit))
        self._events: list[dict[str, Any]] = []
        self._events_lock = threading.Lock()

        self._queue: queue.Queue[dict[str, Any] | None] = queue.Queue(
            maxsize=max(1, int(queue_limit))
        )
        self._finished = threading.Event()
        self._dropped_events = 0

    @property
    def finished(self) -> bool:
        return self._finished.is_set()

    @property
    def dropped_events(self) -> int:
        return self._dropped_events

    def publish(
        self,
        *,
        event_id: str | None = None,
        activity_id: str | None = None,
        category: str,
        description: str,
        status: str,
        details: Mapping[str, Any] | None = None,
        started_at: str | None = None,
        duration_ms: int | None = None,
    ) -> dict[str, Any]:
        """
        Registra e enfileira um evento.

        Status previstos:
          - running
          - completed
          - failed
          - skipped

        A mesma activity_id deve ser usada nos eventos de início e término
        de uma atividade, permitindo que a interface atualize a mesma linha.
        """
        if self.finished:
            return {}

        now = _utc_now()
        event = {
            "id": event_id or str(uuid.uuid4()),
            "activity_id": activity_id,
            "session_id": self.session_id,
            "chat_id": self.chat_id,
            "category": str(category)[:80],
            "description": str(description)[:180],
            "status": str(status)[:24],
            "timestamp": now,
            "started_at": started_at,
            "duration_ms": (
                max(0, int(duration_ms)) if duration_ms is not None else None
            ),
            "details": _safe_details(details),
        }

        with self._events_lock:
            self._events.append(event)
            if len(self._events) > self._history_limit:
                del self._events[: len(self._events) - self._history_limit]

        self._enqueue(event)
        return dict(event)

    def _enqueue(self, event: dict[str, Any] | None) -> None:
        """Enfileira sem bloquear indefinidamente o processamento principal."""
        try:
            self._queue.put_nowait(event)
            return
        except queue.Full:
            pass

        # Sob pressão, descarta o evento mais antigo da fila para preservar
        # a execução da PYXIE. O histórico limitado continua disponível.
        try:
            self._queue.get_nowait()
        except queue.Empty:
            pass

        self._dropped_events += 1
        try:
            self._queue.put_nowait(event)
        except queue.Full:
            self._dropped_events += 1

    def next_event(self, timeout: float = 0.5) -> dict[str, Any] | None:
        """
        Aguarda um evento.

        Retorna None quando a sessão foi finalizada e a fila está vazia.
        Durante o processamento, None significa apenas que o timeout venceu;
        o consumidor deve verificar finished antes de encerrar o stream.
        """
        try:
            item = self._queue.get(timeout=max(0.01, timeout))
        except queue.Empty:
            return None

        if item is None:
            return None
        return item

    def snapshot(self) -> list[dict[str, Any]]:
        """Retorna uma cópia do histórico desta sessão."""
        with self._events_lock:
            return [dict(event) for event in self._events]

    def finish(self) -> None:
        """Sinaliza o fim da requisição e acorda um consumidor aguardando."""
        if self._finished.is_set():
            return

        self._finished.set()
        self._enqueue(None)


@contextmanager
def bind_observability(
    session: ObservabilitySession,
) -> Iterator[ObservabilitySession]:
    """
    Associa uma sessão ao contexto atual e restaura o contexto anterior.

    Para uma thread criada manualmente, use:
        with bind_observability(session):
            executar_trabalho()
    """
    token = _CURRENT_SESSION.set(session)
    try:
        yield session
    finally:
        _CURRENT_SESSION.reset(token)


def current_observability() -> ObservabilitySession | None:
    """Devolve a sessão associada ao contexto atual, se existir."""
    return _CURRENT_SESSION.get()


def emit_event(
    category: str,
    description: str,
    *,
    status: str = "completed",
    details: Mapping[str, Any] | None = None,
) -> dict[str, Any] | None:
    """
    Publica um evento pontual na sessão atual.

    Se não houver sessão ativa, não faz nada. Assim, a instrumentação pode
    ser adicionada gradualmente sem quebrar chamadas antigas ou testes.
    """
    session = current_observability()
    if session is None:
        return None

    return session.publish(
        category=category,
        description=description,
        status=status,
        details=details,
    )


@contextmanager
def activity(
    category: str,
    description: str,
    *,
    details: Mapping[str, Any] | None = None,
) -> Iterator[str]:
    """
    Registra início e término de uma atividade.

    Em caso de exceção, publica status='failed' e propaga a exceção original.
    A exceção não é incluída nos detalhes para evitar vazamento de dados.
    """
    session = current_observability()
    if session is None:
        yield ""
        return

    activity_id = str(uuid.uuid4())
    started_at = _utc_now()
    started_perf = time.perf_counter()

    session.publish(
        activity_id=activity_id,
        category=category,
        description=description,
        status="running",
        details=details,
        started_at=started_at,
    )

    try:
        yield activity_id
    except Exception as exc:
        duration_ms = round((time.perf_counter() - started_perf) * 1000)
        session.publish(
            activity_id=activity_id,
            category=category,
            description=description,
            status="failed",
            details={
                **_safe_details(details),
                "erro_tipo": type(exc).__name__,
            },
            started_at=started_at,
            duration_ms=duration_ms,
        )
        raise
    else:
        duration_ms = round((time.perf_counter() - started_perf) * 1000)
        session.publish(
            activity_id=activity_id,
            category=category,
            description=description,
            status="completed",
            details=details,
            started_at=started_at,
            duration_ms=duration_ms,
        )


def mark_skipped(
    category: str,
    description: str,
    *,
    reason: str | None = None,
) -> dict[str, Any] | None:
    """Registra uma etapa deliberadamente não executada."""
    details = {"motivo": reason} if reason else None
    return emit_event(
        category,
        description,
        status="skipped",
        details=details,
    )
