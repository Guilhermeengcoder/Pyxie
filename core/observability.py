"""Registro passivo de atividades do processamento da PYXIE."""
from __future__ import annotations

import contextvars
import queue
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator, Mapping

_CURRENT_SESSION: contextvars.ContextVar["ObservabilitySession | None"] = (
    contextvars.ContextVar("pyxie_observability_session", default=None)
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _details(values: Mapping[str, Any] | None) -> dict[str, Any]:
    """Aceita somente metadados simples; nunca serializa objetos arbitrários."""
    result: dict[str, Any] = {}
    for key, value in (values or {}).items():
        if not isinstance(key, str):
            continue
        if value is None or isinstance(value, (str, int, float, bool)):
            result[key] = value
        elif isinstance(value, (list, tuple)):
            result[key] = [
                item for item in value[:20]
                if item is None or isinstance(item, (str, int, float, bool))
            ]
    return result


class ObservabilitySession:
    """Fila de eventos em tempo real e histórico limitado de uma requisição."""

    def __init__(
        self, chat_id: str | None = None, *,
        history_limit: int = 300, queue_limit: int = 500,
    ) -> None:
        self.session_id = str(uuid.uuid4())
        self.chat_id = str(chat_id) if chat_id is not None else None
        self._history_limit = max(1, int(history_limit))
        self._events: list[dict[str, Any]] = []
        self._lock = threading.Lock()
        self._queue: queue.Queue[dict[str, Any] | None] = queue.Queue(
            maxsize=max(1, int(queue_limit))
        )
        self._finished = False
        self._dropped_events = 0

    @property
    def finished(self) -> bool:
        with self._lock:
            return self._finished

    @property
    def dropped_events(self) -> int:
        with self._lock:
            return self._dropped_events

    def _put(self, event: dict[str, Any] | None) -> None:
        try:
            self._queue.put_nowait(event)
        except queue.Full:
            try:
                self._queue.get_nowait()
                self._dropped_events += 1
            except queue.Empty:
                pass
            try:
                self._queue.put_nowait(event)
            except queue.Full:
                self._dropped_events += 1

    def publish(
        self, *, event_id: str | None = None, activity_id: str | None = None,
        category: str, description: str, status: str,
        details: Mapping[str, Any] | None = None,
        started_at: str | None = None, duration_ms: int | None = None,
    ) -> dict[str, Any]:
        event = {
            "id": event_id or str(uuid.uuid4()),
            "activity_id": activity_id,
            "session_id": self.session_id,
            "chat_id": self.chat_id,
            "category": str(category)[:80],
            "description": str(description)[:180],
            "status": str(status)[:24],
            "timestamp": _now(),
            "started_at": started_at,
            "duration_ms": max(0, int(duration_ms)) if duration_ms is not None else None,
            "details": _details(details),
        }
        with self._lock:
            if self._finished:
                return {}
            self._events.append(event)
            if len(self._events) > self._history_limit:
                del self._events[:len(self._events) - self._history_limit]
            self._put(event)
        return dict(event)

    def next_event(self, timeout: float = 0.5) -> dict[str, Any] | None:
        try:
            return self._queue.get(timeout=max(0.01, timeout))
        except queue.Empty:
            return None

    def snapshot(self) -> list[dict[str, Any]]:
        with self._lock:
            return [dict(event) for event in self._events]

    def finish(self) -> None:
        with self._lock:
            if self._finished:
                return
            self._finished = True
            self._put(None)


@contextmanager
def bind_observability(session: ObservabilitySession) -> Iterator[ObservabilitySession]:
    token = _CURRENT_SESSION.set(session)
    try:
        yield session
    finally:
        _CURRENT_SESSION.reset(token)


def current_observability() -> ObservabilitySession | None:
    return _CURRENT_SESSION.get()


def emit_event(
    category: str, description: str, *, status: str = "completed",
    details: Mapping[str, Any] | None = None,
) -> dict[str, Any] | None:
    session = current_observability()
    if session is None:
        return None
    return session.publish(
        category=category, description=description, status=status, details=details
    )


@contextmanager
def activity(
    category: str, description: str, *,
    details: Mapping[str, Any] | None = None,
) -> Iterator[str]:
    session = current_observability()
    if session is None:
        yield ""
        return

    activity_id = str(uuid.uuid4())
    started_at = _now()
    started = time.perf_counter()
    session.publish(
        activity_id=activity_id, category=category, description=description,
        status="running", details=details, started_at=started_at,
    )
    try:
        yield activity_id
    except Exception as exc:
        session.publish(
            activity_id=activity_id, category=category, description=description,
            status="failed",
            details={**_details(details), "erro_tipo": type(exc).__name__},
            started_at=started_at,
            duration_ms=round((time.perf_counter() - started) * 1000),
        )
        raise
    else:
        session.publish(
            activity_id=activity_id, category=category, description=description,
            status="completed", details=details, started_at=started_at,
            duration_ms=round((time.perf_counter() - started) * 1000),
        )
