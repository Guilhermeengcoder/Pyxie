# =============================================================
# core/sandbox.py — Execução de linguagens compiladas em sandbox EXTERNO
#
# Provedores (SANDBOX_PROVIDER no .env):
#   judge0 -> JUDGE0_URL (+ SANDBOX_HEADERS, JSON, p.ex. chave do RapidAPI)
#   piston -> PISTON_URL
# O código sai do servidor: passa pelo filtro de segredos, tem limite diário
# (SANDBOX_MAX_DIA, padrão 50) e é contado em usage_servicos ("sandbox").
#
# Erros de uso (linguagem, tamanho, segredo, sem configuração) -> ValueError.
# Falhas do serviço -> ErroCota / ErroIndisponivel / ErroLLM.
# =============================================================

import json
import os
import time

import requests
from dotenv import load_dotenv

from core import usage_servicos
from core.filtro_segredos import detectar_segredos
from core.llm_erros import ErroLLM, ErroCota, ErroIndisponivel

load_dotenv()

MAX_CODIGO = 60_000
MAX_STDIN = 5_000
MAX_SAIDA = 20_000
TIMEOUT_HTTP = 30
ESPERA_MAX_S = 25

# Confirme os ids do Judge0 em GET {JUDGE0_URL}/languages (variam por versão)
# ou sobrescreva com SANDBOX_JUDGE0_IDS='{"c": 50, "java": 62}'.
LINGUAGENS = {
    "c":      {"judge0": 50, "piston": "c"},
    "cpp":    {"judge0": 54, "piston": "c++"},
    "java":   {"judge0": 62, "piston": "java", "arquivo": "Main.java"},
    "rust":   {"judge0": 73, "piston": "rust"},
    "go":     {"judge0": 60, "piston": "go"},
    "csharp": {"judge0": 51, "piston": "csharp"},
    "bash":   {"judge0": 46, "piston": "bash"},
}

ALIASES = {
    "c++": "cpp", "cc": "cpp", "c#": "csharp", "cs": "csharp",
    "rs": "rust", "golang": "go", "sh": "bash", "shell": "bash",
}


def _provedor() -> str:
    return (os.getenv("SANDBOX_PROVIDER") or "").strip().lower()


def disponivel() -> bool:
    p = _provedor()
    if p == "judge0":
        return bool((os.getenv("JUDGE0_URL") or "").strip())
    if p == "piston":
        return bool((os.getenv("PISTON_URL") or "").strip())
    return False


def _max_dia() -> int:
    try:
        return max(0, int(os.getenv("SANDBOX_MAX_DIA", "50")))
    except ValueError:
        return 50


def _headers() -> dict:
    h = {"Content-Type": "application/json"}
    extra = (os.getenv("SANDBOX_HEADERS") or "").strip()
    if extra:
        try:
            h.update({str(k): str(v) for k, v in json.loads(extra).items()})
        except (ValueError, AttributeError):
            print("[sandbox] SANDBOX_HEADERS inválido (esperado um objeto JSON)")
    return h


def _checar_http(r):
    if r.status_code == 429:
        raise ErroCota("sandbox", "HTTP 429")
    if r.status_code >= 500:
        raise ErroIndisponivel("sandbox", f"HTTP {r.status_code}")
    if r.status_code not in (200, 201):
        raise ErroLLM("sandbox", f"HTTP {r.status_code}: {r.text[:150]}")


def _requisitar(metodo, url, **kw):
    try:
        r = requests.request(
            metodo, url, headers=_headers(), timeout=TIMEOUT_HTTP, **kw
        )
    except (requests.Timeout, requests.ConnectionError) as e:
        raise ErroIndisponivel("sandbox", str(e)[:200]) from e
    except requests.RequestException as e:
        raise ErroLLM("sandbox", str(e)[:200]) from e
    _checar_http(r)
    try:
        return r.json()
    except ValueError as e:
        raise ErroLLM("sandbox", "resposta não é JSON") from e


def _cortar(texto):
    texto = str(texto or "")
    return texto[:MAX_SAIDA], len(texto) > MAX_SAIDA


# ---------------- Judge0 ----------------

def _id_judge0(ling: str) -> int:
    try:
        custom = json.loads(os.getenv("SANDBOX_JUDGE0_IDS") or "{}")
        if ling in custom:
            return int(custom[ling])
    except (ValueError, TypeError):
        pass
    return LINGUAGENS[ling]["judge0"]


def _judge0(ling, codigo, stdin):
    base = (os.getenv("JUDGE0_URL") or "").strip().rstrip("/")
    corpo = {
        "source_code": codigo,
        "language_id": _id_judge0(ling),
        "stdin": stdin,
        "cpu_time_limit": 5,
        "wall_time_limit": 10,
        "memory_limit": 128000,
    }
    criado = _requisitar(
        "POST", f"{base}/submissions?base64_encoded=false&wait=false", json=corpo
    )
    token = criado.get("token")
    if not token:
        raise ErroLLM("sandbox", "o Judge0 não devolveu token")

    limite = time.time() + ESPERA_MAX_S
    while True:
        d = _requisitar(
            "GET", f"{base}/submissions/{token}?base64_encoded=false&fields=*"
        )
        sid = (d.get("status") or {}).get("id")
        if sid not in (1, 2):          # 1 = na fila, 2 = processando
            break
        if time.time() > limite:
            raise ErroIndisponivel("sandbox", "tempo de espera esgotado")
        time.sleep(1)

    st = d.get("status") or {}
    stderr = (d.get("stderr") or "").strip()
    compilacao = (d.get("compile_output") or "").strip()
    if compilacao:
        stderr = (compilacao + "\n" + stderr).strip()
    if sid != 3 and not stderr:
        stderr = str(st.get("description") or d.get("message") or "")

    return {
        "ok": sid == 3,
        "stdout": d.get("stdout") or "",
        "stderr": stderr,
        "codigo_saida": d.get("exit_code"),
        "tempo_ms": int(float(d.get("time") or 0) * 1000),
        "timeout": sid == 5,
    }


# ---------------- Piston ----------------

def _piston(ling, codigo, stdin):
    base = (os.getenv("PISTON_URL") or "").strip().rstrip("/")
    cfg = LINGUAGENS[ling]
    arquivo = {"content": codigo}
    if cfg.get("arquivo"):
        arquivo["name"] = cfg["arquivo"]

    corpo = {
        "language": cfg["piston"],
        "version": "*",
        "files": [arquivo],
        "stdin": stdin,
        "compile_timeout": 10000,
        "run_timeout": 5000,
    }

    inicio = time.perf_counter()
    d = _requisitar("POST", f"{base}/api/v2/execute", json=corpo)
    tempo = int((time.perf_counter() - inicio) * 1000)

    comp = d.get("compile") or {}
    run = d.get("run") or {}

    if comp and comp.get("code") not in (None, 0):
        return {
            "ok": False, "stdout": "",
            "stderr": comp.get("stderr") or comp.get("output") or "Erro de compilação.",
            "codigo_saida": comp.get("code"), "tempo_ms": tempo, "timeout": False,
        }

    codigo_saida = run.get("code")
    return {
        "ok": codigo_saida == 0 and not run.get("signal"),
        "stdout": run.get("stdout") or "",
        "stderr": run.get("stderr") or "",
        "codigo_saida": codigo_saida,
        "tempo_ms": tempo,
        "timeout": False,
    }


# ---------------- interface pública ----------------

def executar(linguagem, codigo, stdin="") -> dict:
    ling = str(linguagem or "").strip().lower()
    ling = ALIASES.get(ling, ling)

    if ling not in LINGUAGENS:
        raise ValueError(f"linguagem não suportada no sandbox: {ling or '?'}")

    codigo = str(codigo or "")
    stdin = str(stdin or "")[:MAX_STDIN]

    if not codigo.strip():
        raise ValueError("não há código para executar")
    if len(codigo) > MAX_CODIGO:
        raise ValueError("o código é grande demais")

    # O código vai para um serviço externo: nada de senha ou chave.
    achados = detectar_segredos(codigo + "\n" + stdin)
    if achados:
        raise ValueError(
            "o código parece ter senha ou chave (" + ", ".join(achados)
            + "); remova esse trecho"
        )

    if not disponivel():
        raise ValueError(
            "sandbox não configurado (defina SANDBOX_PROVIDER e a URL do provedor)"
        )

    if usage_servicos.obter("sandbox")["pedidos"] >= _max_dia():
        raise ErroCota("sandbox", "limite diário de execuções da PYXIE atingido")

    if _provedor() == "judge0":
        r = _judge0(ling, codigo, stdin)
    else:
        r = _piston(ling, codigo, stdin)

    usage_servicos.registrar("sandbox", 1)

    stdout, cortou1 = _cortar(r["stdout"])
    stderr, cortou2 = _cortar(r["stderr"])

    return {
        "ok": bool(r["ok"]),
        "stdout": stdout,
        "stderr": stderr,
        "codigo_saida": r.get("codigo_saida"),
        "tempo_ms": r.get("tempo_ms"),
        "motor": "sandbox",
        "timeout": bool(r.get("timeout")),
        "truncado": cortou1 or cortou2,
    }