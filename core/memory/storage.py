
# =============================================================
# core/memory/storage.py — Armazenamento da memória inteligente
#
# Responsável pelo CRUD das lembranças no PostgreSQL.
# Utiliza a conexão já existente em core/db.py.
# =============================================================

import json
import re

from core import db
from core.memory.models import (
    Memory,
    MemoryCategory,
    MemoryStatus,
)


_IGNORAR = {"para", "com", "como", "sobre", "isso", "esse", "essa", "usuario",
            "projeto", "quando", "onde", "porque", "tambem", "muito"}


def _consulta_or(texto: str, maximo: int = 12) -> str:
    termos = []
    for t in re.findall(r"\w{4,}", str(texto or "").lower()):
        if t not in _IGNORAR and t not in termos:
            termos.append(t)
    return " | ".join(termos[:maximo])

# =============================================================
# AUXILIARES
# =============================================================

_COLUNAS = """
    id,
    content,
    category,
    origin,
    source_id,
    confidence,
    importance,
    status,
    created_at,
    updated_at,
    last_accessed_at,
    tags,
    metadata,
    supersedes_id
"""



def _reconstruir_memoria(registro):
    """
    Converte um registro do PostgreSQL em objeto Memory.

    Normaliza os campos UUID para strings antes de
    reconstruir o objeto.
    """

    if not registro:
        return None

    dados = dict(registro)

    # PostgreSQL/Psycopg pode retornar UUID como objeto uuid.UUID.
    if dados.get("id") is not None:
        dados["id"] = str(dados["id"])

    if dados.get("supersedes_id") is not None:
        dados["supersedes_id"] = str(dados["supersedes_id"])

    return Memory.from_dict(dados)



def _normalizar_categoria(categoria):
    if categoria is None:
        return None

    return MemoryCategory(categoria).value


def _normalizar_status(status):
    if status is None:
        return None

    return MemoryStatus(status).value


# =============================================================
# CRIAÇÃO E ATUALIZAÇÃO
# =============================================================

def salvar(memoria: Memory) -> Memory:
    """
    Insere uma lembrança ou atualiza um registro existente.

    O identificador é preservado durante atualizações.
    """

    if not isinstance(memoria, Memory):
        raise TypeError("É necessário fornecer um objeto Memory.")

    dados = memoria.to_dict()

    sql = f"""
        INSERT INTO memory_records (
            {_COLUNAS}
        )
        VALUES (
            %s::uuid,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s::jsonb,
            %s::uuid
        )
        ON CONFLICT (id)
        DO UPDATE SET
            content = EXCLUDED.content,
            category = EXCLUDED.category,
            origin = EXCLUDED.origin,
            source_id = EXCLUDED.source_id,
            confidence = EXCLUDED.confidence,
            importance = EXCLUDED.importance,
            status = EXCLUDED.status,
            updated_at = EXCLUDED.updated_at,
            last_accessed_at = EXCLUDED.last_accessed_at,
            tags = EXCLUDED.tags,
            metadata = EXCLUDED.metadata,
            supersedes_id = EXCLUDED.supersedes_id
        RETURNING {_COLUNAS}
    """

    parametros = (
        dados["id"],
        dados["content"],
        dados["category"],
        dados["origin"],
        dados["source_id"],
        dados["confidence"],
        dados["importance"],
        dados["status"],
        dados["created_at"],
        dados["updated_at"],
        dados["last_accessed_at"],
        dados["tags"],
        json.dumps(dados["metadata"], ensure_ascii=False),
        dados["supersedes_id"],
    )

    registros = db.executar(sql, parametros)

    if not registros:
        raise RuntimeError("O PostgreSQL não retornou a lembrança salva.")

    return _reconstruir_memoria(registros[0])


# =============================================================
# CONSULTA POR IDENTIFICADOR
# =============================================================

def buscar_por_id(memory_id: str) -> Memory | None:
    """
    Recupera uma lembrança pelo identificador.
    """

    sql = f"""
        SELECT {_COLUNAS}
        FROM memory_records
        WHERE id = %s::uuid
    """

    registros = db.executar(sql, (memory_id,))

    if not registros:
        return None

    memoria = _reconstruir_memoria(registros[0])

    registrar_acesso(memory_id)

    return memoria


# =============================================================
# LISTAGEM
# =============================================================


def listar(
    categoria=None,
    status=MemoryStatus.ACTIVE,
    limite=None,
    offset=0,
) -> list[Memory]:
    """
    Lista lembranças com filtros opcionais.

    limite=None significa que não existe limite de registros.
    """

    if limite is not None and (
        isinstance(limite, bool)
        or not isinstance(limite, int)
        or limite < 1
    ):
        raise ValueError("O limite precisa ser um inteiro positivo ou None.")

    if isinstance(offset, bool) or not isinstance(offset, int) or offset < 0:
        raise ValueError("O offset precisa ser um inteiro não negativo.")

    categoria = _normalizar_categoria(categoria)
    status = _normalizar_status(status)

    condicoes = []
    parametros = []

    if categoria is not None:
        condicoes.append("category = %s")
        parametros.append(categoria)

    if status is not None:
        condicoes.append("status = %s")
        parametros.append(status)

    sql = f"""
        SELECT {_COLUNAS}
        FROM memory_records
    """

    if condicoes:
        sql += " WHERE " + " AND ".join(condicoes)

    sql += """
        ORDER BY importance DESC, updated_at DESC
        LIMIT %s
        OFFSET %s
    """

    parametros.extend([limite, offset])

    registros = db.executar(sql, tuple(parametros))

    return [
        _reconstruir_memoria(registro)
        for registro in registros
    ]
    
# =============================================================
# BUSCA TEXTUAL
# =============================================================

def buscar_por_texto(
    termo: str,
    categoria=None,
    status=MemoryStatus.ACTIVE,
    limite: int = 20,
) -> list[Memory]:
    """
    Busca memórias pelo conteúdo utilizando o índice
    de texto completo do PostgreSQL.

    Retorna possíveis correspondências ordenadas por relevância.
    """

    termo = str(termo or "").strip()

    if not termo:
        return []
    
    consulta_txt = _consulta_or(termo)

    if not consulta_txt:
        return []

    if (
        isinstance(limite, bool)
        or not isinstance(limite, int)
        or limite < 1
    ):
        raise ValueError("O limite precisa ser um inteiro positivo.")

    categoria = _normalizar_categoria(categoria)
    status = _normalizar_status(status)

    condicoes = [
        """
        to_tsvector('simple', content) @@ consulta.termo
        """
    ]

    parametros = [consulta_txt]

    if categoria is not None:
        condicoes.append("category = %s")
        parametros.append(categoria)

    if status is not None:
        condicoes.append("status = %s")
        parametros.append(status)

    sql = f"""
        WITH consulta AS (
            SELECT to_tsquery('simple', %s) AS termo
        )
        SELECT {_COLUNAS}
        FROM memory_records, consulta
        WHERE {" AND ".join(condicoes)}
        ORDER BY
            ts_rank(
                to_tsvector('simple', content),
                consulta.termo
            ) DESC,
            importance DESC,
            updated_at DESC
        LIMIT %s
    """

    parametros.append(limite)

    registros = db.executar(sql, tuple(parametros))

    return [
        _reconstruir_memoria(registro)
        for registro in (registros or [])
    ]
    
    

# =============================================================
# BUSCA POR TAG
# =============================================================

def buscar_por_tag(
    tag: str,
    categoria=None,
    status=MemoryStatus.ACTIVE,
    limite: int = 20,
) -> list[Memory]:
    """
    Busca memórias que possuam uma tag específica.

    Utiliza o operador de contenção do PostgreSQL,
    permitindo aproveitar o índice GIN da coluna tags.
    """

    tag = str(tag or "").strip()

    if not tag:
        return []

    if (
        isinstance(limite, bool)
        or not isinstance(limite, int)
        or limite < 1
    ):
        raise ValueError("O limite precisa ser um inteiro positivo.")

    categoria = _normalizar_categoria(categoria)
    status = _normalizar_status(status)

    condicoes = ["tags @> ARRAY[%s]::TEXT[]"]
    parametros = [tag]

    if categoria is not None:
        condicoes.append("category = %s")
        parametros.append(categoria)

    if status is not None:
        condicoes.append("status = %s")
        parametros.append(status)

    sql = f"""
        SELECT {_COLUNAS}
        FROM memory_records
        WHERE {" AND ".join(condicoes)}
        ORDER BY importance DESC, updated_at DESC
        LIMIT %s
    """

    parametros.append(limite)

    registros = db.executar(sql, tuple(parametros))

    return [
        _reconstruir_memoria(registro)
        for registro in (registros or [])
    ]



# =============================================================
# REGISTRO DE ACESSO
# =============================================================

def registrar_acesso(memory_id: str) -> bool:
    """
    Atualiza a data da última recuperação de uma lembrança.
    """

    sql = """
        UPDATE memory_records
        SET last_accessed_at = NOW()
        WHERE id = %s::uuid
        RETURNING id
    """

    registros = db.executar(sql, (memory_id,))

    return bool(registros)


# =============================================================
# ARQUIVAMENTO
# =============================================================

def arquivar(memory_id: str) -> bool:
    """
    Arquiva uma lembrança sem apagar seu conteúdo.
    """

    sql = """
        UPDATE memory_records
        SET
            status = 'archived',
            updated_at = NOW()
        WHERE id = %s::uuid
        RETURNING id
    """

    registros = db.executar(sql, (memory_id,))

    return bool(registros)


# =============================================================
# EXCLUSÃO DEFINITIVA
# =============================================================

def excluir(memory_id: str) -> bool:
    """
    Exclui definitivamente uma lembrança pelo identificador.
    """

    sql = """
        DELETE FROM memory_records
        WHERE id = %s::uuid
        RETURNING id
    """

    registros = db.executar(sql, (memory_id,))

    return bool(registros)


# =============================================================
# CONTAGEM
# =============================================================


def contar(categoria=None, status=MemoryStatus.ACTIVE) -> int:
    """
    Conta lembranças com filtros opcionais.
    """

    categoria = _normalizar_categoria(categoria)
    status = _normalizar_status(status)

    condicoes = []
    parametros = []

    if categoria is not None:
        condicoes.append("category = %s")
        parametros.append(categoria)

    if status is not None:
        condicoes.append("status = %s")
        parametros.append(status)

    sql = """
        SELECT COUNT(*) AS total
        FROM memory_records
    """

    if condicoes:
        sql += " WHERE " + " AND ".join(condicoes)

    registros = db.executar(sql, tuple(parametros))

    return registros[0]["total"] if registros else 0



# =============================================================
# SUBSTITUIÇÃO TRANSACIONAL
# =============================================================

def substituir(
    memory_id_antiga: str,
    memoria_nova: Memory,
) -> Memory:
    """
    Substitui uma memória por outra em uma única transação.

    A memória antiga recebe status SUPERSEDED.
    A nova memória recebe supersedes_id apontando
    para o identificador da memória antiga.

    Se alguma operação falhar, toda a transação
    será revertida.
    """

    if not isinstance(memoria_nova, Memory):
        raise TypeError("É necessário fornecer um objeto Memory.")

    if memoria_nova.id == memory_id_antiga:
        raise ValueError(
            "A memória nova precisa ter um identificador diferente."
        )

    dados = memoria_nova.to_dict()

    dados["supersedes_id"] = memory_id_antiga
    dados["status"] = MemoryStatus.ACTIVE.value

    sql_inserir = f"""
        INSERT INTO memory_records (
            {_COLUNAS}
        )
        VALUES (
            %s::uuid,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s,
            %s::jsonb,
            %s::uuid
        )
        RETURNING {_COLUNAS}
    """

    parametros = (
        dados["id"],
        dados["content"],
        dados["category"],
        dados["origin"],
        dados["source_id"],
        dados["confidence"],
        dados["importance"],
        dados["status"],
        dados["created_at"],
        dados["updated_at"],
        dados["last_accessed_at"],
        dados["tags"],
        json.dumps(dados["metadata"], ensure_ascii=False),
        dados["supersedes_id"],
    )

    sql_substituir = """
        UPDATE memory_records
        SET
            status = %s,
            updated_at = NOW()
        WHERE id = %s::uuid
          AND status = %s
        RETURNING id
    """

    # Uma única conexão e uma única transação.
    with db.conexao() as con:

        # Primeiro confirma que a memória antiga existe
        # e ainda está ativa.
        registros_antigos = con.execute(
            f"""
            SELECT {_COLUNAS}
            FROM memory_records
            WHERE id = %s::uuid
              AND status = %s
            FOR UPDATE
            """,
            (
                memory_id_antiga,
                MemoryStatus.ACTIVE.value,
            ),
        ).fetchall()

        if not registros_antigos:
            raise ValueError(
                "A memória antiga não existe ou não está ativa."
            )

        # Insere a nova memória.
        registros_novos = con.execute(
            sql_inserir,
            parametros,
        ).fetchall()

        if not registros_novos:
            raise RuntimeError(
                "Não foi possível inserir a nova memória."
            )

        # Marca a memória antiga como substituída.
        resultado = con.execute(
            sql_substituir,
            (
                MemoryStatus.SUPERSEDED.value,
                memory_id_antiga,
                MemoryStatus.ACTIVE.value,
            ),
        ).fetchall()

        if not resultado:
            raise RuntimeError(
                "Não foi possível atualizar a memória antiga."
            )

        memoria_salva = _reconstruir_memoria(
            registros_novos[0]
        )

    return memoria_salva
