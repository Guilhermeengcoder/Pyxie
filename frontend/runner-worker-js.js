// frontend/runner-worker-js.js — JavaScript do usuário em Worker descartável.
// Sem DOM, sem localStorage/token, rede bloqueada. O runner.js dá terminate()
// ao fim (ou no timeout). Top-level await funciona. Para ler entrada: readline().
"use strict";

const post = (m) => self.postMessage(m);
const AsyncFunction = Object.getPrototypeOf(async function () { }).constructor;

function bloquear(nome) {
    try {
        Object.defineProperty(self, nome, {
            value: undefined, writable: false, configurable: false
        });
    } catch (_) { }
}

function bloqueado() {
    throw new Error("Rede desativada no runner.");
}

self.onmessage = async (ev) => {
    const { id, codigo, stdin } = ev.data || {};

    try {
        Object.defineProperty(self, "fetch", {
            value: bloqueado, writable: false, configurable: false
        });
        Object.defineProperty(self, "importScripts", {
            value: bloqueado, writable: false, configurable: false
        });
    } catch (_) { }
    ["XMLHttpRequest", "WebSocket", "EventSource", "Worker", "SharedWorker"].forEach(bloquear);

    const fmt = (v) => {
        if (typeof v === "string") return v;
        try {
            return typeof v === "object" && v !== null ? JSON.stringify(v) : String(v);
        } catch (_) {
            return String(v);
        }
    };
    const canal = (nome) => (...a) =>
        post({ tipo: "saida", id, canal: nome, texto: a.map(fmt).join(" ") + "\n" });

    self.console = {
        log: canal("stdout"), info: canal("stdout"), debug: canal("stdout"),
        warn: canal("stderr"), error: canal("stderr")
    };

    const linhas = stdin
        ? String(stdin).replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n")
        : [];
    self.readline = () => (linhas.length ? linhas.shift() : null);

    post({ tipo: "iniciou", id });

    try {
        await new AsyncFunction(codigo)();
        // Dá uma folga para setTimeout curtos terminarem antes do terminate().
        await new Promise((r) => setTimeout(r, 300));
        post({ tipo: "fim", id, ok: true });
    } catch (e) {
        const txt = (e && e.stack ? String(e.stack) : String(e)).split("\n").slice(0, 6).join("\n");
        post({ tipo: "saida", id, canal: "stderr", texto: txt + "\n" });
        post({ tipo: "fim", id, ok: false });
    }
};