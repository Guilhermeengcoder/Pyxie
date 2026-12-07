// frontend/runner.js — Runner de código da PYXIE
//
// Python (Pyodide) e JavaScript rodam no navegador, cada um em Web Worker
// (sem DOM, sem localStorage/token, sem rede, com timeout por terminate()).
// Linguagens compiladas vão ao servidor (POST /executar) -> sandbox externo.
//
// API pública (global PyxieRunner):
//   suportada(ling) / ehRemota(ling) / normalizar(ling)
//   executar(ling, codigo, {stdin, aoSaida}) -> Promise<resultado>
//   criarConsole({oculto}) -> painel da interface
//   executarComConsole(painel, ling, codigo, stdin) -> resultado (nunca lança)
//
// resultado = {ok, stdout, stderr, codigo_saida, tempo_ms, motor, timeout, truncado}

const PyxieRunner = (() => {
    "use strict";

    const MAX_SAIDA = 20000;
    const MAX_CODIGO = 60000;
    const MAX_STDIN = 5000;
    const TIMEOUT_MS = 15000;        // só conta a execução, não o carregamento do Pyodide
    const CARGA_MAX_MS = 120000;     // primeiro carregamento do Pyodide (~10 MB)

    const ALIAS = {
        py: "python", python3: "python",
        js: "javascript", node: "javascript", mjs: "javascript",
        "c++": "cpp", cc: "cpp", "c#": "csharp", cs: "csharp",
        rs: "rust", golang: "go", sh: "bash", shell: "bash", zsh: "bash"
    };
    const NAVEGADOR = new Set(["python", "javascript"]);
    const REMOTAS = new Set(["c", "cpp", "java", "rust", "go", "csharp", "bash"]);
    const ROTULO_MOTOR = {
        pyodide: "Pyodide (navegador)",
        "worker-js": "JavaScript (navegador)",
        sandbox: "sandbox externo"
    };

    function normalizar(l) {
        const x = String(l || "").trim().toLowerCase();
        return ALIAS[x] || x;
    }
    const suportada = (l) => {
        const n = normalizar(l);
        return NAVEGADOR.has(n) || REMOTAS.has(n);
    };
    const ehRemota = (l) => REMOTAS.has(normalizar(l));

    // ---------------- execução em Web Worker ----------------

    let pyWorker = null;     // persistente: recarregar o Pyodide é lento
    let fila = Promise.resolve();
    let seq = 0;

    function rodarWorker(w, payload, motor, aoSaida, aoMorrer) {
        return new Promise((resolve) => {
            let stdout = "", stderr = "", truncado = false, timeout = false;
            let t0 = performance.now(), tCarga = null, tExec = null, fim = false;

            const total = () => stdout.length + stderr.length;

            const juntar = (canal, texto) => {
                let t = String(texto ?? "");
                const sobra = MAX_SAIDA - total();
                if (sobra <= 0) { truncado = true; return; }
                if (t.length > sobra) { t = t.slice(0, sobra); truncado = true; }
                if (canal === "stderr") stderr += t; else stdout += t;
                if (aoSaida) aoSaida(canal, t);
            };

            const finalizar = (ok) => {
                if (fim) return;
                fim = true;
                clearTimeout(tCarga);
                clearTimeout(tExec);
                w.removeEventListener("message", onMsg);
                w.removeEventListener("error", onErro);
                resolve({
                    ok, stdout, stderr, codigo_saida: null,
                    tempo_ms: Math.round(performance.now() - t0),
                    motor, timeout, truncado
                });
            };

            const matar = () => { try { w.terminate(); } catch (_) { } if (aoMorrer) aoMorrer(); };

            function onMsg(ev) {
                const m = ev.data || {};
                if (m.id !== payload.id) return;

                if (m.tipo === "iniciou") {
                    clearTimeout(tCarga);
                    t0 = performance.now();
                    tExec = setTimeout(() => {
                        timeout = true;
                        matar();
                        juntar("stderr", `\nTempo limite de ${TIMEOUT_MS / 1000}s excedido; execução interrompida.\n`);
                        finalizar(false);
                    }, TIMEOUT_MS);
                } else if (m.tipo === "saida") {
                    juntar(m.canal === "stderr" ? "stderr" : "stdout", m.texto);
                } else if (m.tipo === "fim") {
                    finalizar(!!m.ok);
                }
            }

            function onErro(ev) {
                matar();
                juntar("stderr", "Falha no worker: " + (ev.message || "erro desconhecido") + "\n");
                finalizar(false);
            }

            w.addEventListener("message", onMsg);
            w.addEventListener("error", onErro);

            tCarga = setTimeout(() => {
                matar();
                juntar("stderr", "O ambiente demorou demais para carregar.\n");
                finalizar(false);
            }, CARGA_MAX_MS);

            w.postMessage(payload);
        });
    }

    function executarPython(codigo, stdin, aoSaida) {
        if (!pyWorker) pyWorker = new Worker("runner-worker-py.js?v=1");
        const w = pyWorker;
        return rodarWorker(
            w, { tipo: "executar", id: ++seq, codigo, stdin },
            "pyodide", aoSaida,
            () => { if (pyWorker === w) pyWorker = null; }
        );
    }

    async function executarJs(codigo, stdin, aoSaida) {
        const w = new Worker("runner-worker-js.js?v=1");   // descartável
        try {
            return await rodarWorker(
                w, { tipo: "executar", id: ++seq, codigo, stdin },
                "worker-js", aoSaida, null
            );
        } finally {
            try { w.terminate(); } catch (_) { }
        }
    }

    // ---------------- execução remota (sandbox) ----------------

    async function executarRemoto(ling, codigo, stdin) {
        const resp = await apiFetch("/executar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ linguagem: ling, codigo, stdin })
        });

        let dados = {};
        try { dados = await resp.json(); } catch (_) { }

        if (!resp.ok) {
            throw new Error(dados.detail || `Erro HTTP ${resp.status}`);
        }
        return dados;
    }

    // ---------------- API ----------------

    function executar(linguagem, codigo, opcoes = {}) {
        const ling = normalizar(linguagem);
        const texto = String(codigo ?? "");
        const stdin = String(opcoes.stdin || "").slice(0, MAX_STDIN);

        if (!suportada(ling)) {
            return Promise.reject(new Error(`Não sei executar "${linguagem}".`));
        }
        if (!texto.trim()) {
            return Promise.reject(new Error("Não há código para executar."));
        }
        if (texto.length > MAX_CODIGO) {
            return Promise.reject(new Error("O código é grande demais para executar."));
        }

        if (REMOTAS.has(ling)) {
            return executarRemoto(ling, texto, stdin);
        }

        // Python e JS no navegador: uma execução por vez.
        const exec = fila.then(() =>
            ling === "python"
                ? executarPython(texto, stdin, opcoes.aoSaida)
                : executarJs(texto, stdin, opcoes.aoSaida)
        );
        fila = exec.catch(() => { });
        return exec;
    }

    // ---------------- interface ----------------

    function criarConsole({ oculto = false } = {}) {
        const el = document.createElement("div");
        el.className = "runner-console";
        el.hidden = oculto;

        const topo = document.createElement("div");
        topo.className = "runner-topo";

        const status = document.createElement("span");
        status.className = "runner-status";
        status.setAttribute("role", "status");
        status.textContent = "Pronto";

        const limparBtn = document.createElement("button");
        limparBtn.type = "button";
        limparBtn.className = "voz-codigo-btn";
        limparBtn.textContent = "Limpar";

        topo.append(status, limparBtn);

        const saida = document.createElement("pre");
        saida.className = "runner-saida";
        saida.setAttribute("aria-live", "polite");

        const entrada = document.createElement("details");
        entrada.className = "runner-entrada";
        const resumo = document.createElement("summary");
        resumo.textContent = "Entrada (stdin)";
        const campo = document.createElement("textarea");
        campo.rows = 2;
        campo.placeholder = "Uma linha por input()/scanf/readline";
        entrada.append(resumo, campo);

        el.append(topo, saida, entrada);

        const painel = {
            el,
            stdin: () => campo.value,
            definirStdin(v) { campo.value = v; if (v) entrada.open = true; },
            mostrar() { el.hidden = false; },
            limpar() { saida.textContent = ""; },
            status(texto) { painel.mostrar(); status.textContent = texto; },
            escrever(canal, texto) {
                if (!texto) return;
                painel.mostrar();
                const s = document.createElement("span");
                if (canal === "stderr") s.className = "runner-err";
                s.textContent = texto;
                saida.appendChild(s);
                saida.scrollTop = saida.scrollHeight;
            },
            finalizar(r) {
                if (!saida.textContent.trim()) {
                    const v = document.createElement("span");
                    v.className = "runner-vazio";
                    v.textContent = "(sem saída)";
                    saida.appendChild(v);
                }
                const partes = [r.ok ? "Concluído" : (r.timeout ? "Tempo esgotado" : "Falhou")];
                if (Number.isFinite(r.tempo_ms)) partes.push(r.tempo_ms + " ms");
                if (ROTULO_MOTOR[r.motor]) partes.push(ROTULO_MOTOR[r.motor]);
                if (r.truncado) partes.push("saída cortada");
                status.textContent = partes.join(" · ");
            },
            // Resultado que chegou pronto (sandbox): sem streaming.
            exibir(r) {
                painel.limpar();
                painel.escrever("stdout", r.stdout);
                painel.escrever("stderr", r.stderr);
                painel.finalizar(r);
            }
        };

        limparBtn.addEventListener("click", painel.limpar);
        return painel;
    }

    // Nunca lança: devolve sempre um resultado (a live precisa responder ao servidor).
        async function executarComConsole(painel, linguagem, codigo, stdin = "") {
        // Programa que lê o teclado e nenhuma entrada foi dada: pergunta antes.
        if (
            !String(stdin || "").trim() &&
            typeof precisaDeEntrada === "function" &&
            precisaDeEntrada(codigo)
        ) {
            const digitado = await pedirEntrada();
            if (digitado === null) {
                painel.status("Execução cancelada");
                return {
                    ok: false, stdout: "", stderr: "Execução cancelada pelo usuário.",
                    motor: "cancelado", timeout: false, truncado: false
                };
            }
            stdin = digitado;
            painel.definirStdin(digitado);
        }

        painel.limpar();
        const remota = ehRemota(linguagem);
        painel.status(remota ? "Compilando no sandbox externo…" : "Executando…");

        try {
            const r = await executar(linguagem, codigo, {
                stdin,
                aoSaida: (canal, texto) => painel.escrever(canal, texto)
            });

            if (r.motor === "sandbox") {
                painel.escrever("stdout", r.stdout);
                painel.escrever("stderr", r.stderr);
            }
            painel.finalizar(r);
            return r;
        } catch (e) {
            const msg = String((e && e.message) || e);
            painel.escrever("stderr", msg + "\n");
            painel.status("Erro");
            return { ok: false, stdout: "", stderr: msg, motor: "erro", timeout: false, truncado: false };
        }
    }

    return { suportada, ehRemota, normalizar, executar, criarConsole, executarComConsole };
})();

const PADRAO_ENTRADA =
    /\binput\s*\(|\bscanf\s*\(|\bcin\s*>>|\bgetline\s*\(|\bfgets\s*\(|\bScanner\b|\bBufferedReader\b|\breadline\b|\bsys\.stdin\b|\bos\.Stdin\b|\bread\s+-?\w/;

function precisaDeEntrada(codigo) {
    return PADRAO_ENTRADA.test(String(codigo || ""));
}

// Devolve uma Promise: o texto digitado (pode ser "") ou null se cancelar.
function pedirEntrada() {
    return new Promise(resolve => {
        const fundo = document.createElement("div");
        fundo.classList.add("editor-projeto-fundo");

        const painel = document.createElement("div");
        painel.classList.add("editor-projeto-painel");
        painel.setAttribute("role", "dialog");
        painel.setAttribute("aria-modal", "true");

        const titulo = document.createElement("h2");
        titulo.textContent = "Entrada do programa";

        const dica = document.createElement("p");
        dica.classList.add("editor-projeto-dica");
        dica.textContent =
            "Este programa lê dados do teclado. Digite cada valor em uma linha, " +
            "na ordem em que ele pede (ex.: 5, depois 3, depois +). " +
            "Se faltar algum valor, o programa termina com erro.";

        const campo = document.createElement("textarea");
        campo.rows = 5;
        campo.placeholder = "5\n3\n+";

        const acoes = document.createElement("div");
        acoes.classList.add("editor-projeto-acoes");

        const cancelar = document.createElement("button");
        cancelar.type = "button";
        cancelar.classList.add("camera-btn");
        cancelar.textContent = "Cancelar";

        const executar = document.createElement("button");
        executar.type = "button";
        executar.classList.add("camera-btn", "camera-btn-principal");
        executar.textContent = "Executar";

        function fechar(valor) {
            document.removeEventListener("keydown", tecla, true);
            fundo.remove();
            resolve(valor);
        }

        function tecla(e) {
            if (e.key === "Escape") { e.stopPropagation(); fechar(null); }
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) fechar(campo.value);
        }

        cancelar.addEventListener("click", () => fechar(null));
        executar.addEventListener("click", () => fechar(campo.value));
        fundo.addEventListener("click", e => { if (e.target === fundo) fechar(null); });
        document.addEventListener("keydown", tecla, true);

        acoes.append(cancelar, executar);
        painel.append(titulo, dica, campo, acoes);
        fundo.appendChild(painel);
        document.body.appendChild(fundo);
        campo.focus();
    });
}