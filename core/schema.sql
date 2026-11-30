-- Registro de cada geração de imagem
CREATE TABLE IF NOT EXISTS geracoes_imagem (
    id               BIGSERIAL PRIMARY KEY,
    imagem_id        CHAR(32) UNIQUE NOT NULL,
    chat_id          TEXT,
    projeto_id       BIGINT,
    criada_em        TIMESTAMPTZ NOT NULL DEFAULT now(),
    servico          TEXT NOT NULL DEFAULT 'cloudflare',
    modelo           TEXT NOT NULL,
    operacao         TEXT NOT NULL DEFAULT 'texto_para_imagem',
    prompt_original  TEXT,
    prompt_enviado   TEXT,
    resultado        TEXT NOT NULL,          -- 'ok' ou 'erro'
    erro             TEXT,
    etapas           INT,                    -- num_steps
    largura          INT,
    altura           INT,
    neuronios        NUMERIC,                -- NULL quando não confirmado
    custo_usd        NUMERIC,                -- NULL quando não confirmado
    arquivo_chave    TEXT                    -- chave no R2
);

CREATE INDEX IF NOT EXISTS idx_geracoes_criada ON geracoes_imagem (criada_em DESC);

-- Projetos (abas permanentes com memória contínua)
CREATE TABLE IF NOT EXISTS projetos (
    id           BIGSERIAL PRIMARY KEY,
    nome         TEXT NOT NULL,
    instrucoes   TEXT NOT NULL DEFAULT '',
    criado_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS projeto_mensagens (
    id          BIGSERIAL PRIMARY KEY,
    projeto_id  BIGINT NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
    papel       TEXT NOT NULL CHECK (papel IN ('user','assistant')),
    conteudo    TEXT NOT NULL,
    criada_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_msgs_projeto ON projeto_mensagens (projeto_id, id);


CREATE TABLE IF NOT EXISTS projeto_arquivos (
    id           BIGSERIAL PRIMARY KEY,
    projeto_id   BIGINT NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
    nome         TEXT NOT NULL,
    conteudo     TEXT NOT NULL,
    criado_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT uq_projeto_arquivo_nome UNIQUE (projeto_id, nome)
);

ALTER TABLE projeto_arquivos ADD COLUMN IF NOT EXISTS resumo TEXT;

CREATE TABLE IF NOT EXISTS galeria (
    id          BIGSERIAL PRIMARY KEY,
    imagem_id   CHAR(32) UNIQUE NOT NULL,
    origem      TEXT NOT NULL,             -- gerada, editada, web, grafico, enviada
    descricao   TEXT,
    chat_id     TEXT,
    formato     TEXT NOT NULL,
    tamanho     INT,
    criada_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    miniatura   BYTEA,
    dados       BYTEA NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_galeria_criada ON galeria (criada_em DESC);


-- =============================================================
-- MEMÓRIA INTELIGENTE DA PYXIE
-- =============================================================

CREATE TABLE IF NOT EXISTS memory_records (
    id UUID PRIMARY KEY,

    content TEXT NOT NULL
        CHECK (length(trim(content)) > 0),

    category TEXT NOT NULL DEFAULT 'other'
        CHECK (category IN (
            'profile',
            'preference',
            'personal_context',
            'project',
            'technical_interest',
            'event',
            'relationship',
            'decision',
            'other'
        )),

    origin TEXT NOT NULL DEFAULT 'conversation'
        CHECK (origin IN (
            'explicit_user',
            'conversation',
            'project',
            'imported'
        )),

    source_id TEXT,

    confidence DOUBLE PRECISION NOT NULL DEFAULT 0.8
        CHECK (confidence >= 0 AND confidence <= 1),

    importance SMALLINT NOT NULL DEFAULT 3
        CHECK (importance BETWEEN 1 AND 5),

    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN (
            'active',
            'superseded',
            'archived'
        )),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_accessed_at TIMESTAMPTZ,

    tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],

    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,

    supersedes_id UUID REFERENCES memory_records(id)
        ON DELETE SET NULL
);

-- Índice para filtrar lembranças por estado e categoria.
CREATE INDEX IF NOT EXISTS idx_memory_records_status_category
ON memory_records (status, category);

-- Índice para recuperar lembranças relevantes por importância.
CREATE INDEX IF NOT EXISTS idx_memory_records_importance
ON memory_records (importance DESC, updated_at DESC);

-- Índice para pesquisas por palavras no conteúdo.
CREATE INDEX IF NOT EXISTS idx_memory_records_content_search
ON memory_records
USING GIN (to_tsvector('simple', content));

-- Índice para pesquisas por etiquetas.
CREATE INDEX IF NOT EXISTS idx_memory_records_tags
ON memory_records
USING GIN (tags);

CREATE TABLE IF NOT EXISTS memory_records (
    id               UUID PRIMARY KEY,
    content          TEXT NOT NULL,
    category         TEXT NOT NULL,
    origin           TEXT NOT NULL,
    source_id        TEXT,
    confidence       DOUBLE PRECISION NOT NULL,
    importance       INT NOT NULL CHECK (importance BETWEEN 1 AND 5),
    status           TEXT NOT NULL DEFAULT 'active',
    created_at       TIMESTAMPTZ NOT NULL,
    updated_at       TIMESTAMPTZ NOT NULL,
    last_accessed_at TIMESTAMPTZ,
    tags             TEXT[] NOT NULL DEFAULT '{}',
    metadata         JSONB NOT NULL DEFAULT '{}'::jsonb,
    supersedes_id    UUID REFERENCES memory_records(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_tags ON memory_records USING GIN (tags);
CREATE INDEX IF NOT EXISTS idx_memory_texto ON memory_records USING GIN (to_tsvector('simple', content));
CREATE INDEX IF NOT EXISTS idx_memory_status ON memory_records (status, importance DESC);