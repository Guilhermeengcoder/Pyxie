
# =============================================================
# core/memory/models.py — Modelos da memória inteligente
#
# Define a estrutura padronizada das lembranças da PYXIE.
# Independente do banco de dados e do provedor de IA.
# =============================================================

from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any
from uuid import uuid4


# =============================================================
# ENUMERAÇÕES
# =============================================================

class MemoryCategory(str, Enum):
    """
    Classificação do conteúdo de uma lembrança.
    """

    PROFILE = "profile"
    PREFERENCE = "preference"
    PERSONAL_CONTEXT = "personal_context"
    PROJECT = "project"
    TECHNICAL_INTEREST = "technical_interest"
    EVENT = "event"
    RELATIONSHIP = "relationship"
    DECISION = "decision"
    OTHER = "other"


class MemoryOrigin(str, Enum):
    """
    Origem da informação armazenada.
    """

    EXPLICIT_USER = "explicit_user"
    CONVERSATION = "conversation"
    PROJECT = "project"
    IMPORTED = "imported"


class MemoryStatus(str, Enum):
    """
    Estado atual de uma lembrança.
    """

    ACTIVE = "active"
    SUPERSEDED = "superseded"
    ARCHIVED = "archived"


# =============================================================
# UTILITÁRIOS
# =============================================================

def agora_utc() -> datetime:
    """
    Retorna a data e hora atual em UTC.
    """

    return datetime.now(timezone.utc)


def _validar_datetime(valor: datetime | str | None) -> datetime | None:
    """
    Converte uma data ISO 8601 para datetime.
    """

    if valor is None:
        return None

    if isinstance(valor, datetime):
        resultado = valor
    elif isinstance(valor, str):
        try:
            resultado = datetime.fromisoformat(valor)
        except ValueError as erro:
            raise ValueError(
                f"Data inválida: {valor}"
            ) from erro
    else:
        raise TypeError("A data precisa ser datetime, string ou None.")

    # Garante que datas sem fuso sejam interpretadas como UTC.
    if resultado.tzinfo is None:
        resultado = resultado.replace(tzinfo=timezone.utc)

    return resultado


# =============================================================
# MODELO PRINCIPAL
# =============================================================

@dataclass
class Memory:
    """
    Representa uma lembrança individual da memória inteligente.

    O modelo não realiza armazenamento nem processamento por IA.
    Sua responsabilidade é padronizar e validar os dados.
    """

    content: str

    category: MemoryCategory = MemoryCategory.OTHER
    origin: MemoryOrigin = MemoryOrigin.CONVERSATION
    confidence: float = 0.8
    importance: int = 3

    id: str = field(default_factory=lambda: str(uuid4()))

    source_id: str | None = None

    status: MemoryStatus = MemoryStatus.ACTIVE

    created_at: datetime = field(default_factory=agora_utc)
    updated_at: datetime = field(default_factory=agora_utc)
    last_accessed_at: datetime | None = None

    tags: list[str] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)

    supersedes_id: str | None = None

    def __post_init__(self):
        """
        Normaliza e valida os campos da lembrança.
        """

        if not isinstance(self.content, str):
            raise TypeError("O conteúdo da lembrança precisa ser texto.")

        self.content = self.content.strip()

        if not self.content:
            raise ValueError("Uma lembrança não pode ter conteúdo vazio.")

        if not isinstance(self.id, str) or not self.id.strip():
            raise ValueError("O identificador da lembrança é inválido.")

        self.id = self.id.strip()

        # Normaliza enumerações recebidas como strings.
        self.category = MemoryCategory(self.category)
        self.origin = MemoryOrigin(self.origin)
        self.status = MemoryStatus(self.status)

        # Valida confiança.
        if isinstance(self.confidence, bool) or not isinstance(
            self.confidence, (int, float)
        ):
            raise TypeError("A confiança precisa ser numérica.")

        self.confidence = float(self.confidence)

        if not 0.0 <= self.confidence <= 1.0:
            raise ValueError("A confiança precisa estar entre 0 e 1.")

        # Valida importância.
        if isinstance(self.importance, bool) or not isinstance(
            self.importance, int
        ):
            raise TypeError("A importância precisa ser um número inteiro.")

        if not 1 <= self.importance <= 5:
            raise ValueError("A importância precisa estar entre 1 e 5.")

        # Normaliza datas.
        self.created_at = _validar_datetime(self.created_at)
        self.updated_at = _validar_datetime(self.updated_at)
        self.last_accessed_at = _validar_datetime(self.last_accessed_at)

        # Valida campos auxiliares.
        if self.source_id is not None and not isinstance(self.source_id, str):
            raise TypeError("source_id precisa ser uma string ou None.")

        if self.supersedes_id is not None and not isinstance(
            self.supersedes_id, str
        ):
            raise TypeError("supersedes_id precisa ser uma string ou None.")

        if not isinstance(self.tags, list):
            raise TypeError("tags precisa ser uma lista.")

        self.tags = [
            tag.strip()
            for tag in self.tags
            if isinstance(tag, str) and tag.strip()
        ]

        if not isinstance(self.metadata, dict):
            raise TypeError("metadata precisa ser um dicionário.")

    # ---------------------------------------------------------
    # SERIALIZAÇÃO
    # ---------------------------------------------------------

    def to_dict(self) -> dict[str, Any]:
        """
        Converte a lembrança em um dicionário serializável.
        """

        return {
            "id": self.id,
            "content": self.content,
            "category": self.category.value,
            "origin": self.origin.value,
            "source_id": self.source_id,
            "confidence": self.confidence,
            "importance": self.importance,
            "status": self.status.value,
            "created_at": self.created_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
            "last_accessed_at": (
                self.last_accessed_at.isoformat()
                if self.last_accessed_at
                else None
            ),
            "tags": list(self.tags),
            "metadata": dict(self.metadata),
            "supersedes_id": self.supersedes_id,
        }

    # ---------------------------------------------------------
    # DESSERIALIZAÇÃO
    # ---------------------------------------------------------

    @classmethod
    def from_dict(cls, dados: dict[str, Any]) -> "Memory":
        """
        Reconstrói uma lembrança a partir de um dicionário.
        """

        if not isinstance(dados, dict):
            raise TypeError("Os dados da lembrança precisam ser um dicionário.")

        campos_obrigatorios = {"content"}

        if not campos_obrigatorios.issubset(dados):
            raise ValueError("A lembrança não possui o campo content.")

        return cls(
            id=dados.get("id", str(uuid4())),
            content=dados["content"],
            category=dados.get("category", MemoryCategory.OTHER),
            origin=dados.get("origin", MemoryOrigin.CONVERSATION),
            source_id=dados.get("source_id"),
            confidence=dados.get("confidence", 0.8),
            importance=dados.get("importance", 3),
            status=dados.get("status", MemoryStatus.ACTIVE),
            created_at=dados.get("created_at", agora_utc()),
            updated_at=dados.get("updated_at", agora_utc()),
            last_accessed_at=dados.get("last_accessed_at"),
            tags=dados.get("tags", []),
            metadata=dados.get("metadata", {}),
            supersedes_id=dados.get("supersedes_id"),
        )

    # ---------------------------------------------------------
    # ATUALIZAÇÃO
    # ---------------------------------------------------------

    def registrar_acesso(self) -> None:
        """
        Atualiza o momento em que a lembrança foi recuperada.
        """

        self.last_accessed_at = agora_utc()

    def registrar_atualizacao(self) -> None:
        """
        Atualiza a data de modificação da lembrança.
        """

        self.updated_at = agora_utc()
