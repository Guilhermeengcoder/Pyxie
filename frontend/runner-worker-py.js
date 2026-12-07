// frontend/runner-worker-py.js — Python via Pyodide, dentro de um Web Worker.
//
// Isolamento (melhor esforço): o worker não tem DOM nem acesso ao localStorage
// (onde fica o token). A rede é trocada por stubs enquanto o código do usuário
// roda; ela só é religada para baixar pacotes do próprio Pyodide.
// Loop infinito: o runner.js dá terminate() neste worker após o timeout.
"use strict";

// Confirme a última versão estável em https://pyodide.org e fixe aqui.
const PYODIDE_VERSION = "0.28.3";
const INDEX = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;

importScripts(INDEX + "pyodide.js");

const post = (m) => self.postMessage(m);

const reais = {
    fetch: self.fetch ? self.fetch.bind(self) : undefined,
    XMLHttpRequest: self.XMLHttpRequest,
    WebSocket: self.WebSocket,
    EventSource: self.EventSource
};

function bloqueado() {
    throw new Error("Rede desativada no runner.");
}

function rede(ligada) {
    self.fetch = ligada ? reais.fetch : bloqueado;
    self.XMLHttpRequest = ligada ? reais.XMLHttpRequest : undefined;
    self.WebSocket = ligada ? reais.WebSocket : undefined;
    self.EventSource = ligada ? reais.EventSource : undefined;
}

let pyodide = null;

const pronto = (async () => {
    pyodide = await loadPyodide({ indexURL: INDEX });
    rede(false);
})();

function limparTraceback(msg) {
    const i = msg.indexOf('File "<exec>"');
    return i > 0
        ? "Traceback (most recent call last):\n  " + msg.slice(i)
        : msg;
}

self.onmessage = async (ev) => {
    const { id, codigo, stdin } = ev.data || {};

    try {
        await pronto;
    } catch (e) {
        post({ tipo: "saida", id, canal: "stderr", texto: "Falha ao carregar o Pyodide: " + (e && e.message || e) + "\n" });
        post({ tipo: "fim", id, ok: false });
        return;
    }

    const linhas = stdin
        ? String(stdin).replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n")
        : [];

    pyodide.setStdin({ stdin: () => (linhas.length ? linhas.shift() : null) });
    pyodide.setStdout({ batched: (t) => post({ tipo: "saida", id, canal: "stdout", texto: t + "\n" }) });
    pyodide.setStderr({ batched: (t) => post({ tipo: "saida", id, canal: "stderr", texto: t + "\n" }) });

    // Pacotes do próprio Pyodide (numpy, pandas...): só aqui a rede fica ligada.
    try {
        rede(true);
        await pyodide.loadPackagesFromImports(codigo, {
            messageCallback: () => { },
            errorCallback: () => { }
        });
    } catch (_) {
        // sem o pacote, o import falha com erro claro na execução
    } finally {
        rede(false);
    }

    post({ tipo: "iniciou", id });

    const ns = pyodide.globals.get("dict")();   // namespace novo a cada execução
    try {
        await pyodide.runPythonAsync(codigo, { globals: ns });
        post({ tipo: "fim", id, ok: true });
    } catch (e) {
        const msg = limparTraceback(String((e && e.message) || e));
        post({ tipo: "saida", id, canal: "stderr", texto: msg.trimEnd() + "\n" });
        post({ tipo: "fim", id, ok: false });
    } finally {
        try { ns.destroy(); } catch (_) { }
    }
};