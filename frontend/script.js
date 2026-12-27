// ========================================
// ELEMENTOS
// ========================================

const chat = document.getElementById("chat");
const input = document.getElementById("mensagem");
const botao = document.getElementById("enviar");
const containerChat = document.querySelector(".chat-container");

const lista = document.getElementById("lista-conversas");
const botaoNova = document.getElementById("nova-conversa");
const botaoLimpar = document.getElementById("limpar-tudo");
const botaoMenu = document.getElementById("menu");
const overlay = document.getElementById("overlay");


// ========================================
// ELEMENTOS DOS PROJETOS
// ========================================

const botaoAbrirProjetos = document.getElementById("abrir-projetos");
const painelProjetos = document.getElementById("painel-projetos");
const listaProjetos = document.getElementById("lista-projetos");
const projetosVazio = document.getElementById("projetos-vazio");
const botaoNovoProjeto = document.getElementById("novo-projeto");
const botaoVoltarConversas = document.getElementById("voltar-conversas");

let projetos = [];


// Imagem, câmera e microfone
const botaoAnexar = document.getElementById("anexar");
const botaoCamera = document.getElementById("camera");
const botaoMic = document.getElementById("microfone");
const inputArquivo = document.getElementById("arquivo");
const inputArquivoCamera = document.getElementById("arquivo-camera");
const previa = document.getElementById("previa");
const previaImg = document.getElementById("previa-img");
const previaRemover = document.getElementById("previa-remover");
const aviso = document.getElementById("aviso");

const cameraModal = document.getElementById("camera-modal");
const cameraVideo = document.getElementById("camera-video");
const cameraErro = document.getElementById("camera-erro");
const cameraCancelar = document.getElementById("camera-cancelar");
const cameraVirar = document.getElementById("camera-virar");
const cameraCapturar = document.getElementById("camera-capturar");
const cameraZoom = document.getElementById("camera-zoom");
const cameraExp = document.getElementById("camera-exp");
const cameraExpLinha = document.getElementById("camera-exp-linha");
const cameraLanterna = document.getElementById("camera-lanterna");

let zoomDigital = 1;      // usado só quando o aparelho não tem zoom real
let zoomReal = false;
let lanternaLigada = false;

function aplicarRestricao(avancada) {
    const faixa = streamCamera && streamCamera.getVideoTracks()[0];
    if (!faixa) return;
    faixa.applyConstraints({ advanced: [avancada] }).catch(e => {
        console.warn("Câmera recusou o ajuste:", e);
    });
}

function configurarControlesCamera() {
    if (!cameraZoom || !cameraExp || !cameraExpLinha || !cameraLanterna) return;
    const faixa = streamCamera.getVideoTracks()[0];
    const caps = faixa.getCapabilities ? faixa.getCapabilities() : {};

    zoomDigital = 1;
    lanternaLigada = false;
    cameraVideo.style.removeProperty("--zoom");

    // Zoom: real se o aparelho tem, senão digital.
    zoomReal = !!caps.zoom;
    cameraZoom.min = zoomReal ? caps.zoom.min : 1;
    cameraZoom.max = zoomReal ? Math.min(caps.zoom.max, 8) : 4;
    cameraZoom.step = zoomReal ? (caps.zoom.step || 0.1) : 0.1;
    cameraZoom.value = cameraZoom.min;

    // Luz (compensação de exposição)
    const temExp = !!caps.exposureCompensation;
    cameraExpLinha.hidden = !temExp;
    if (temExp) {
        cameraExp.min = caps.exposureCompensation.min;
        cameraExp.max = caps.exposureCompensation.max;
        cameraExp.step = caps.exposureCompensation.step || 0.1;
        cameraExp.value = 0;
    }

    // Lanterna
    cameraLanterna.hidden = !caps.torch;
}

if (cameraZoom) {
    cameraZoom.addEventListener("input", () => {
        const v = parseFloat(cameraZoom.value);
        if (zoomReal) {
            aplicarRestricao({ zoom: v });
        } else {
            zoomDigital = v;
            cameraVideo.style.setProperty("--zoom", v);
        }
    });
}

if (cameraExp) {
    cameraExp.addEventListener("input", () => {
        aplicarRestricao({ exposureCompensation: parseFloat(cameraExp.value) });
    });
}

if (cameraLanterna) {
    cameraLanterna.addEventListener("click", () => {
        lanternaLigada = !lanternaLigada;
        aplicarRestricao({ torch: lanternaLigada });
    });
}

// Zoom por pinça (dois dedos) e roda do mouse
const quadroCamera = document.querySelector(".camera-quadro");
const toquesCamera = new Map();
let pincaDistInicial = 0;
let pincaZoomInicial = 1;

function definirZoomCamera(valor) {
    if (!cameraZoom) return;
    const min = parseFloat(cameraZoom.min);
    const max = parseFloat(cameraZoom.max);
    cameraZoom.value = Math.max(min, Math.min(max, valor));
    cameraZoom.dispatchEvent(new Event("input"));
}

function distanciaDosToques() {
    const [a, b] = [...toquesCamera.values()];
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

if (quadroCamera && cameraZoom) {
    quadroCamera.addEventListener("pointerdown", (e) => {
        toquesCamera.set(e.pointerId, e);

        if (toquesCamera.size === 2) {
            pincaDistInicial = distanciaDosToques();
            pincaZoomInicial = parseFloat(cameraZoom.value);
        }
    });

    quadroCamera.addEventListener("pointermove", (e) => {
        if (!toquesCamera.has(e.pointerId)) return;

        toquesCamera.set(e.pointerId, e);

        if (toquesCamera.size === 2 && pincaDistInicial > 0) {
            definirZoomCamera(
                pincaZoomInicial * (distanciaDosToques() / pincaDistInicial)
            );
        }
    });

    const soltar = (e) => {
        toquesCamera.delete(e.pointerId);
        pincaDistInicial = 0;
    };

    quadroCamera.addEventListener("pointerup", soltar);
    quadroCamera.addEventListener("pointercancel", soltar);
    quadroCamera.addEventListener("pointerleave", soltar);

    // Desktop: roda do mouse
    quadroCamera.addEventListener("wheel", (e) => {
        e.preventDefault();
        definirZoomCamera(parseFloat(cameraZoom.value) - e.deltaY * 0.005);
    }, { passive: false });
}

function gerarChatId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "chat-" + Date.now() + "-" + Math.random().toString(36).slice(2);
}

let chatId = gerarChatId(); // reload da página = chat novo

// ========================================
// TOKEN DA API
// ========================================

const CHAVE_TOKEN = "pyxie_token";

function obterToken() {
    let token = "";

    try {
        token = localStorage.getItem(CHAVE_TOKEN) || "";
    } catch (_) { }

    if (!token) {
        token = (prompt("Digite o token de acesso da PYXIE:") || "").trim();

        if (token) {
            try {
                localStorage.setItem(CHAVE_TOKEN, token);
            } catch (_) { }
        }
    }

    return token;
}

// Igual ao fetch, mas envia o token. Em 401, apaga o token salvo
// para pedir de novo na próxima chamada.
async function apiFetch(url, opcoes = {}) {
    const headers = new Headers(opcoes.headers || {});
    headers.set("X-Pyxie-Token", obterToken());

    const resposta = await fetch(url, { ...opcoes, headers });

    if (resposta.status === 401) {
        try {
            localStorage.removeItem(CHAVE_TOKEN);
        } catch (_) { }
    }

    return resposta;
}

// ========================================
// STREAMING E OBSERVABILIDADE
// ========================================

const atividadesPendentes = new Map();

let intervaloCronometroIndicador = null;
let inicioCronometroIndicador = null;

function formatarDuracao(ms) {
    const segundos = Math.max(0, Math.ceil(ms / 1000));
    return `${segundos} ${segundos === 1 ? "segundo" : "segundos"}`;
}

function atualizarCronometroIndicador() {
    const indicador = document.getElementById("indicador");
    const tempo = indicador?.querySelector(".indicador-tempo");

    if (!tempo || !inicioCronometroIndicador) return;

    const decorrido = Date.now() - inicioCronometroIndicador;
    const segundos = Math.floor(decorrido / 1000);

    const minutos = Math.floor(segundos / 60);
    const restante = segundos % 60;

    tempo.textContent = minutos > 0
        ? `${String(minutos).padStart(2, "0")}:${String(restante).padStart(2, "0")}`
        : `00:${String(restante).padStart(2, "0")}`;
}

function iniciarCronometroIndicador(inicio) {
    pararCronometroIndicador();

    inicioCronometroIndicador = inicio;

    atualizarCronometroIndicador();

    intervaloCronometroIndicador = setInterval(
        atualizarCronometroIndicador,
        1000
    );
}

function pararCronometroIndicador() {
    if (intervaloCronometroIndicador !== null) {
        clearInterval(intervaloCronometroIndicador);
        intervaloCronometroIndicador = null;
    }

    inicioCronometroIndicador = null;
}

const CAMPOS_ATIVIDADE_PERMITIDOS = new Set([
    "servico",
    "quantidade_urls",
    "acao",
    "busca",
    "destino",
    "regra",
    "confianca",
    "motivo",
    "conteudo_extenso",
    "memoria_fixa_encontrada",
    "provedor_confiavel"
]);

const CATEGORIAS_ATIVIDADES_VISIVEIS = new Set([
    "pesquisa_web",
    "leitura_web",
    "leitura_link",
    "tarefas"
]);

function normalizarAtividadeSSE(evento) {
    if (!evento || typeof evento !== "object") {
        return null;
    }

    const categoria = String(evento.category || "atividade");
    const status = String(evento.status || "completed");

    // Oculta etapas internas e eventos que não representam trabalho executado.
    if (!CATEGORIAS_ATIVIDADES_VISIVEIS.has(categoria)) {
        return null;
    }

    if (status === "skipped") {
        return null;
    }

    // O evento pontual de tarefas complementa a atividade principal.
    // Evitamos contá-lo como uma segunda atividade independente.
    if (categoria === "tarefas" && !evento.activity_id) {
        return null;
    }

    const detalhes = {};

    if (evento.details && typeof evento.details === "object") {
        for (const [chave, valor] of Object.entries(evento.details)) {
            if (
                CAMPOS_ATIVIDADE_PERMITIDOS.has(chave) &&
                ["string", "number", "boolean"].includes(typeof valor)
            ) {
                detalhes[chave] = valor;
            }
        }
    }

    return {
        id: String(evento.id || ""),
        activity_id: String(evento.activity_id || ""),
        category: categoria.slice(0, 80),
        description: String(
            evento.description || "Atividade da PYXIE"
        ).slice(0, 160),
        status,
        timestamp: evento.timestamp || null,
        details: detalhes
    };
}

function atualizarEtapaIndicador(atividade, quantidade) {
    const indicador = document.getElementById("indicador");

    if (!indicador || !atividade) return;

    const etapa = indicador.querySelector(".indicador-etapa");

    if (!etapa) return;

    const rotulos = {
        pesquisa_web: "Pesquisando na web...",
        leitura_web: "Acessando e lendo páginas...",
        leitura_link: "Lendo o link enviado...",
        tarefas: "Organizando a solicitação..."
    };

    const rotulo = rotulos[atividade.category];

    if (!rotulo) return;

    // Só atualiza a etapa quando um processo começa.
    if (atividade.status !== "running") return;

    etapa.textContent = `${rotulo}(${quantidade})`;
}

function registrarAtividadePendente(chatId, evento) {
    const atividade = normalizarAtividadeSSE(evento);

    if (!atividade) return;

    const chave = atividade.activity_id ||
        atividade.id ||
        `${atividade.category}:${Date.now()}`;

    let atividades = atividadesPendentes.get(chatId) || [];

    const indice = atividades.findIndex(item =>
        (item.activity_id || item.id) === chave
    );

    if (indice >= 0) {
        atividades[indice] = {
            ...atividades[indice],
            ...atividade
        };
    } else {
        atividades.push(atividade);
    }

    // Limita o histórico de atividades por mensagem.
    if (atividades.length > 100) {
        atividades = atividades.slice(-100);
    }

    atividadesPendentes.set(chatId, atividades);

    atualizarEtapaIndicador(atividade, atividades.length);

    if (pendenteId === chatId) {
        atualizarPainelIndicador(atividades);
    }
}

function criarPainelAtividades(atividades, duracaoMs) {
    if (!Array.isArray(atividades) || atividades.length === 0) {
        return null;
    }

    const processos = new Set(
        atividades.map(item => item.activity_id || item.id)
    );

    const quantidade = processos.size;

    const painel = document.createElement("details");
    painel.className = "painel-atividades";

    painel.style.cssText =
        "margin:0 0 12px;padding:0;" +
        "font-size:0.88rem;";

    const resumo = document.createElement("summary");

    const duracao = formatarDuracao(duracaoMs || 0);

    resumo.textContent =
        `Trabalhou por ${duracao} · Processos (${quantidade})`;

    resumo.style.cssText =
        "cursor:pointer;font-weight:500;" +
        "opacity:0.8;";

    const lista = document.createElement("div");

    lista.style.cssText =
        "display:flex;flex-direction:column;" +
        "gap:9px;margin-top:12px;padding:4px 0 4px 10px;";

    const rotulosStatus = {
        running: "Em andamento",
        completed: "Concluída",
        failed: "Falhou",
        skipped: "Ignorada"
    };

    for (const atividade of atividades) {
        const item = document.createElement("div");

        item.style.cssText =
            "display:flex;flex-direction:column;gap:3px;" +
            "padding-left:10px;" +
            "border-left:2px solid var(--borda, #777);";

        const descricao = document.createElement("span");

        descricao.textContent =
            atividade.description || "Atividade da PYXIE";

        descricao.style.fontWeight = "500";

        const status = document.createElement("span");

        status.textContent =
            rotulosStatus[atividade.status] ||
            atividade.status ||
            "Concluída";

        status.style.cssText =
            "opacity:0.7;font-size:0.8rem;";

        item.append(descricao, status);

        const detalhes = atividade.details || {};
        const valores = Object.entries(detalhes);

        if (valores.length) {
            const metadados = document.createElement("span");

            metadados.textContent = valores
                .map(([chave, valor]) => `${chave}: ${String(valor)}`)
                .join(" · ");

            metadados.style.cssText =
                "opacity:0.65;font-size:0.76rem;" +
                "overflow-wrap:anywhere;";

            item.appendChild(metadados);
        }

        lista.appendChild(item);
    }

    painel.append(resumo, lista);

    return painel;
}

function atualizarPainelIndicador(atividades) {
    const indicador = document.getElementById("indicador");

    if (!indicador) return;

    const tempo = indicador.querySelector(".indicador-tempo");

    if (!tempo) return;

    const quantidade = Array.isArray(atividades)
        ? atividades.length
        : 0;

    tempo.hidden = quantidade === 0;

    if (quantidade > 0) {
        atualizarCronometroIndicador();
    }
}

async function consumirFluxoSSE(resposta, aoReceberAtividade) {
    const contentType = resposta.headers.get("content-type") || "";

    if (!contentType.includes("text/event-stream")) {
        throw new Error("A API não retornou um fluxo de atividades válido.");
    }

    if (!resposta.body) {
        throw new Error("A resposta da API não possui um fluxo de leitura.");
    }

    const leitor = resposta.body.getReader();
    const decoder = new TextDecoder("utf-8");

    let buffer = "";
    let resultado = null;

    function processarEvento(bloco) {
        let nomeEvento = "message";
        const linhasDados = [];

        for (const linha of bloco.split(/\r?\n/)) {
            if (!linha || linha.startsWith(":")) {
                continue;
            }

            if (linha.startsWith("event:")) {
                nomeEvento = linha.slice(6).trim();
            } else if (linha.startsWith("data:")) {
                linhasDados.push(linha.slice(5).replace(/^ /, ""));
            }
        }

        if (!linhasDados.length) return;

        let dados;

        try {
            dados = JSON.parse(linhasDados.join("\n"));
        } catch (_) {
            throw new Error("A API enviou um evento em formato inválido.");
        }

        if (nomeEvento === "activity") {
            if (typeof aoReceberAtividade === "function") {
                aoReceberAtividade(dados);
            }
        } else if (nomeEvento === "result") {
            resultado = dados;
        } else if (nomeEvento === "error") {
            throw new Error(
                dados.detail ||
                dados.message ||
                "A PYXIE encontrou um erro durante o processamento."
            );
        }
    }

    try {
        while (true) {
            const { value, done } = await leitor.read();

            if (done) {
                buffer += decoder.decode();
                break;
            }

            buffer += decoder.decode(value, { stream: true });

            const blocos = buffer.split(/\r?\n\r?\n/);
            buffer = blocos.pop() || "";

            for (const bloco of blocos) {
                processarEvento(bloco);
            }
        }

        if (buffer.trim()) {
            processarEvento(buffer);
        }


        } catch (erro) {
        try {
            await leitor.cancel();
        } catch (_) { }

        throw erro;
    } finally {
        leitor.releaseLock();
    }

    if (!resultado || !resultado.resposta) {
        throw new Error("O fluxo terminou sem uma resposta válida da PYXIE.");
    }

    return resultado;
}

// ========================================
// CONFIGURAÇÕES
// ========================================

const CHAVE_STORAGE = "pyxie_conversas_v1";

const CHAVE_SAUDACAO_DIA = "pyxie_saudacao_dia";

function obterDataLocal() {
    const agora = new Date();
    const ano = agora.getFullYear();
    const mes = String(agora.getMonth() + 1).padStart(2, "0");
    const dia = String(agora.getDate()).padStart(2, "0");

    return `${ano}-${mes}-${dia}`;
}




function prepararTelaInicial(conversa) {
    if (!conversa || conversa.mensagens.length > 0) {
        return;
    }

    if (!conversa.fraseTelaInicial || !conversa.tituloTelaInicial) {
        const saudacao = obterSaudacao();

        conversa.tituloTelaInicial = saudacao.titulo;
        conversa.fraseTelaInicial = saudacao.frase;
    }

    if (!conversa.diaTelaInicial) {
        conversa.diaTelaInicial = obterDataLocal();
    }
}



function obterSaudacao() {
    const hora = new Date().getHours();

    let saudacao;

    if (hora >= 5 && hora < 12) {
        saudacao = "Bom dia, Guilherme!";
    } else if (hora >= 12 && hora < 18) {
        saudacao = "Boa tarde, Guilherme!";
    } else {
        saudacao = "Boa noite, Guilherme!";
    }

    const frases = [
        "O que vamos criar hoje?",
        "Qual ideia vamos tirar do papel?",
        "Vamos aprender algo novo?",
        "Em que posso facilitar seu dia?",
        "Tem algum desafio para resolvermos?",
        "Que tal transformar uma ideia em realidade?",
        "Por onde começamos hoje?",
        "Estou pronta para mais um projeto. E você?",
        "O que está passando pela sua cabeça?",
        "Vamos construir algo incrível?",
        "Qual é a missão de hoje?",
        "Me conta o que você está planejando.",
        "Bora resolver aquele problema?",
        "Que tal explorar uma ideia diferente?",
        "Seu próximo projeto começa por onde?"
    ];

    const indice = Math.floor(Math.random() * frases.length);
    const frase = frases[indice];

    return {
        titulo: saudacao,
        frase: frase
    };
}

// Quantas mensagens anteriores vão junto a cada pedido.
const MENSAGENS_DE_CONTEXTO = 6;

const MAX_CONVERSAS = 50;

// Imagens
const MAX_ARQUIVO_MB = 15;
const IMAGEM_LADO_MAX = 1280;
const IMAGEM_QUALIDADE = 0.85;
const MINIATURA_LADO_MAX = 320;
const MINIATURA_QUALIDADE = 0.6;

const PLACEHOLDER_PADRAO = input.placeholder;
const PLACEHOLDER_COM_IMAGEM = "Pergunte algo sobre a imagem (opcional)";


// ========================================
// ESTADO
// ========================================

let estado = {
    conversas: [],
    ativa: null
};

// ID da conversa que está aguardando resposta da API
let pendenteId = null;

// Imagem anexada, ainda não enviada
let imagemPendente = null;

// Câmera
let streamCamera = null;
let cameraFrontal = false;

let timerAviso = null;

let respostaRecemChegada = false;

let memoriaCandidataId = null;   // id da conversa cuja última resposta pode ser guardada


// ========================================
// ARMAZENAMENTO LOCAL
// ========================================

function carregarEstado() {
    try {
        const bruto = localStorage.getItem(CHAVE_STORAGE);

        if (!bruto) {
            return;
        }

        const dados = JSON.parse(bruto);

        if (dados && Array.isArray(dados.conversas)) {
            estado = {
                conversas: dados.conversas,
                ativa: dados.ativa || null
            };
        }
    } catch (erro) {
        console.warn("Não foi possível ler o histórico salvo:", erro);
    }
}

function salvarEstado() {
    try {
        localStorage.setItem(CHAVE_STORAGE, JSON.stringify(estado));
    } catch (erro) {
        console.warn("Não foi possível salvar o histórico:", erro);
    }
}


// ========================================
// CONVERSAS
// ========================================

function criarId() {
    if (window.crypto && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }

    // Fallback para acesso via HTTP fora de localhost
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function ordenarConversas() {
    estado.conversas.sort((a, b) => b.atualizadaEm - a.atualizadaEm);
}

function conversaAtiva() {
    return estado.conversas.find(c => c.id === estado.ativa) || null;
}

function novaConversa() {
    // Reaproveita uma conversa vazia em vez de empilhar várias
    const vazia = estado.conversas.find(
        c => c.mensagens.length === 0 && !c.projetoId
    );

    if (vazia) {
        vazia.atualizadaEm = Date.now(); 

        prepararTelaInicial(vazia);

        salvarEstado();
        abrirConversa(vazia.id);
        return;
    }

    const agora = Date.now();

    const conversa = {
        id: criarId(),
        titulo: "Nova conversa",
        criadaEm: agora,
        atualizadaEm: agora,
        mensagens: [],
        diaTelaInicial: null
    };

    prepararTelaInicial(conversa);

    estado.conversas.unshift(conversa);

    ordenarConversas();

    if (estado.conversas.length > MAX_CONVERSAS) {
        estado.conversas = estado.conversas.slice(0, MAX_CONVERSAS);
    }

    abrirConversa(estado.conversas[0].id);
}

const VOZ_TELA_CODIGO = 0;        // o servidor numera as telas a partir de 1
let vozCodigoModo = "previa";     // "previa" ou "codigo"
let vozConsoleAtual = null;

const EXT_CODIGO = {
    html: "html", javascript: "js", python: "py", css: "css",
    java: "java", c: "c", cpp: "cpp", sql: "sql", bash: "sh",
    rust: "rs", go: "go", csharp: "cs"
};

// Bloqueia toda rede dentro da prévia: o código gerado não envia nada para fora.
const CSP_PREVIA =
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; " +
    "img-src data: blob:; media-src data: blob:; font-src data:; " +
    "style-src 'unsafe-inline'; script-src 'unsafe-inline'\">";

function montarSrcdocPrevia(html) {
    if (/<head[^>]*>/i.test(html)) {
        return html.replace(/<head[^>]*>/i, m => m + CSP_PREVIA);
    }
    return CSP_PREVIA + html;
}

function abrirConversa(id) {
    estado.ativa = id;

    salvarEstado();
    renderizarMensagens();
    renderizarLista();

    // No celular, focar abriria o teclado sem o usuário pedir
    if (!estaNoCelular()) {
        input.focus();
    }
}

function apagarConversa(id) {
    if (!confirm("Apagar esta conversa?")) {
        return;
    }

    apiFetch(`/chat/${encodeURIComponent(id)}`, {
        method: "DELETE"
    }).catch(() => { });

    estado.conversas = estado.conversas.filter(c => c.id !== id);

    if (estado.ativa === id) {
        estado.ativa = null;

        ordenarConversas();

        if (estado.conversas.length > 0) {
            abrirConversa(estado.conversas[0].id);
        } else {
            novaConversa();
        }

        return;
    }

    salvarEstado();
    renderizarLista();
}

const arquivosEmMemoria = new WeakMap();
const LIMITE_ARQUIVO_PERSISTIDO = 150000;

function registrarMensagem(conversa, tipo, texto, miniatura, imagemId, arquivo, atividades, duracaoMs) {
    const registro = { tipo: tipo, texto: texto };

    if (miniatura) registro.miniatura = miniatura;
    if (imagemId) registro.imagemId = imagemId;
    if (Array.isArray(atividades) && atividades.length) {
        registro.atividades = atividades
            .slice(-100)
            .map(normalizarAtividadeSSE)
            .filter(Boolean);
}

if (
    tipo === "pyxie" &&
    Array.isArray(atividades) &&
    atividades.length &&
    Number.isFinite(duracaoMs)
) {
    registro.duracaoMs = Math.max(0, duracaoMs);
}

    if (arquivo && arquivo.conteudo) {
        if (arquivo.conteudo.length <= LIMITE_ARQUIVO_PERSISTIDO) {
            registro.arquivo = arquivo;
        } else {
            arquivosEmMemoria.set(registro, arquivo);
        }
    }

    conversa.mensagens.push(registro);
    conversa.atualizadaEm = Date.now();

    if (tipo === "usuario" && conversa.titulo === "Nova conversa") {
        const base = texto || "Imagem";
        conversa.titulo = base.length > 40 ? base.slice(0, 40).trim() + "…" : base;
    }

    salvarEstado();
    renderizarLista();
    return registro;
}


// ========================================
// LISTA LATERAL (HISTÓRICO)
// ========================================

function rotuloDoGrupo(timestamp) {
    const dia = 24 * 60 * 60 * 1000;

    const inicioHoje = new Date().setHours(0, 0, 0, 0);
    const inicioDaConversa = new Date(timestamp).setHours(0, 0, 0, 0);

    const diferenca = inicioHoje - inicioDaConversa;

    if (diferenca <= 0) return "Hoje";
    if (diferenca <= dia) return "Ontem";
    if (diferenca <= 7 * dia) return "Últimos 7 dias";

    return "Mais antigas";
}

function renderizarLista() {
    ordenarConversas();

    lista.innerHTML = "";

    let grupoAtual = null;

    estado.conversas.filter(c => !c.projetoId).forEach(conversa => {
        const grupo = rotuloDoGrupo(conversa.atualizadaEm);

        if (grupo !== grupoAtual) {
            grupoAtual = grupo;

            const titulo = document.createElement("div");
            titulo.classList.add("grupo-titulo");
            titulo.textContent = grupo;

            lista.appendChild(titulo);
        }

        const item = document.createElement("div");
        item.classList.add("item-conversa");

        if (conversa.id === estado.ativa) {
            item.classList.add("ativa");
        }

        const abrir = document.createElement("button");
        abrir.type = "button";
        abrir.classList.add("item-titulo");
        abrir.title = conversa.titulo;

        abrir.addEventListener("click", () => {
            abrirConversa(conversa.id);
            fecharSidebarNoCelular();
        });

        const icone = criarIcone(
            grupo === "Hoje" || grupo === "Ontem" ? "chat" : "relogio"
        );
        icone.classList.add("item-icone");

        const rotuloTitulo = document.createElement("span");
        rotuloTitulo.classList.add("item-titulo-texto");
        rotuloTitulo.textContent = conversa.titulo;

        abrir.append(icone, rotuloTitulo);

        const apagar = document.createElement("button");
        apagar.type = "button";
        apagar.classList.add("item-apagar");
        apagar.textContent = "×";
        apagar.title = "Apagar conversa";
        apagar.setAttribute("aria-label", "Apagar conversa: " + conversa.titulo);

        apagar.addEventListener("click", () => {
            apagarConversa(conversa.id);
        });

        item.appendChild(abrir);
        item.appendChild(apagar);

        lista.appendChild(item);
    });
}


 // ========================================
 // PROJETOS — CARREGAMENTO E LISTAGEM
 // ========================================

async function carregarProjetos() {
    try {
        const resposta = await apiFetch("/projetos");

        if (!resposta.ok) {
            throw new Error(
                `Erro HTTP ${resposta.status} ao carregar projetos.`
            );
        }

        const dados = await resposta.json();

        console.log("Projetos recebidos da API:", dados);

        if (!Array.isArray(dados)) {
            throw new Error("A API retornou uma lista de projetos inválida.");
        }

        projetos = dados;
        renderizarProjetos();

    } catch (erro) {
        console.error("Erro ao carregar projetos:", erro);
        mostrarAviso("Não foi possível carregar os projetos.");
    }
}


function renderizarProjetos() {
    listaProjetos.innerHTML = "";

    projetosVazio.hidden = projetos.length > 0;

    projetos.forEach(projeto => {
        const nome = String(projeto.nome || "Projeto sem nome");

        const linha = document.createElement("div");
        linha.classList.add("linha-projeto");

        const abrir = document.createElement("button");
        abrir.type = "button";
        abrir.classList.add("item-projeto");
        abrir.textContent = nome;
        abrir.title = nome;
        abrir.dataset.projetoId = projeto.id;
        abrir.addEventListener("click", () => abrirProjeto(projeto));

        const editar = document.createElement("button");
        editar.type = "button";
        editar.classList.add("projeto-acao");
        editar.textContent = "✎";
        editar.title = "Editar projeto";
        editar.setAttribute("aria-label", "Editar projeto: " + nome);
        editar.addEventListener("click", () => abrirEditorProjeto(projeto));

        const apagar = document.createElement("button");
        apagar.type = "button";
        apagar.classList.add("projeto-acao", "projeto-acao-apagar");
        apagar.textContent = "×";
        apagar.title = "Excluir projeto";
        apagar.setAttribute("aria-label", "Excluir projeto: " + nome);
        apagar.addEventListener("click", () => excluirProjeto(projeto));

        linha.append(abrir, editar, apagar);
        listaProjetos.appendChild(linha);
    });
}


async function abrirProjeto(projeto) {
    if (pendenteId) {
        return;
    }

    try {
        const resposta = await apiFetch(
            `/projetos/${projeto.id}/mensagens?limite=100`
        );

        if (!resposta.ok) {
            throw new Error(`Erro HTTP ${resposta.status}`);
        }

        const registros = await resposta.json();

        let conversa = estado.conversas.find(c => c.projetoId === projeto.id);

        if (!conversa) {
            const agora = Date.now();

            conversa = {
                id: criarId(),
                titulo: projeto.nome,
                criadaEm: agora,
                atualizadaEm: agora,
                mensagens: [],
                diaTelaInicial: null,
                projetoId: projeto.id
            };

            estado.conversas.unshift(conversa);
        }

        conversa.titulo = projeto.nome;

        // O banco é a fonte da verdade do histórico do projeto.
        conversa.mensagens = registros.map(m => ({
            tipo: m.papel === "user" ? "usuario" : "pyxie",
            texto: m.conteudo
        }));

        abrirConversa(conversa.id);
        fecharSidebarNoCelular();

    } catch (erro) {
        console.error("Erro ao abrir projeto:", erro);
        mostrarAviso("Não foi possível abrir o projeto.");
    }
}


// ========================================
// PROJETOS — EDITAR E EXCLUIR
// ========================================

function fecharEditorProjeto() {
    const modal = document.getElementById("editor-projeto");

    if (modal) {
        modal.remove();
    }

    document.removeEventListener("keydown", tratarTeclaEditorProjeto);
}

function tratarTeclaEditorProjeto(evento) {
    if (evento.key === "Escape") {
        fecharEditorProjeto();
    }
}

function abrirEditorProjeto(projeto) {
    fecharEditorProjeto();

    const fundo = document.createElement("div");
    fundo.id = "editor-projeto";
    fundo.classList.add("editor-projeto-fundo");

    const painel = document.createElement("div");
    painel.classList.add("editor-projeto-painel");
    painel.setAttribute("role", "dialog");
    painel.setAttribute("aria-modal", "true");
    painel.setAttribute("aria-labelledby", "editor-projeto-titulo");

    const titulo = document.createElement("h2");
    titulo.id = "editor-projeto-titulo";
    titulo.textContent = "Editar projeto";

    const rotuloNome = document.createElement("label");
    rotuloNome.textContent = "Nome";
    rotuloNome.htmlFor = "editor-projeto-nome";

    const campoNome = document.createElement("input");
    campoNome.id = "editor-projeto-nome";
    campoNome.type = "text";
    campoNome.maxLength = 80;
    campoNome.value = projeto.nome || "";

    const rotuloInstrucoes = document.createElement("label");
    rotuloInstrucoes.textContent = "Instruções da PYXIE neste projeto";
    rotuloInstrucoes.htmlFor = "editor-projeto-instrucoes";

    const campoInstrucoes = document.createElement("textarea");
    campoInstrucoes.id = "editor-projeto-instrucoes";
    campoInstrucoes.rows = 8;
    campoInstrucoes.maxLength = 4000;
    campoInstrucoes.placeholder =
        "Ex.: Responda como professor de matemática, com exemplos curtos.";
    campoInstrucoes.value = projeto.instrucoes || "";

    const dica = document.createElement("p");
    dica.classList.add("editor-projeto-dica");
    dica.textContent =
        "Estas instruções vão em toda mensagem do projeto e gastam tokens. " +
        "Quanto mais curtas, mais mensagens cabem na cota do dia.";

        // ----- Arquivos de conhecimento -----
    const rotuloArquivos = document.createElement("label");
    rotuloArquivos.textContent = "Arquivos de conhecimento";

    const listaArquivos = document.createElement("div");
    listaArquivos.classList.add("editor-arquivos");

    const inputArquivos = document.createElement("input");
    inputArquivos.type = "file";
    inputArquivos.multiple = true;
    inputArquivos.accept = ".txt,.md,.py,.js,.json,.csv,.html,.css,.sql,.yml,.yaml,.ini,.log";
    inputArquivos.hidden = true;

    const botaoEnviar = document.createElement("button");
    botaoEnviar.type = "button";
    botaoEnviar.classList.add("camera-btn");
    botaoEnviar.textContent = "+ Adicionar arquivos";
    botaoEnviar.addEventListener("click", () => inputArquivos.click());

    const avisoArquivos = document.createElement("p");
    avisoArquivos.classList.add("editor-projeto-dica");
    avisoArquivos.textContent =
        "Só texto e código (até 500 KB cada). A PYXIE lê os primeiros 3.000 " +
        "caracteres de cada arquivo, até 8.000 no total.";

    async function carregarArquivosDoProjeto() {
        try {
            const r = await apiFetch(`/projetos/${projeto.id}/arquivos`);
            if (!r.ok) throw new Error(`Erro HTTP ${r.status}`);
            desenharArquivos(await r.json());
        } catch (e) {
            listaArquivos.textContent = "Não foi possível listar os arquivos.";
        }
    }

    function desenharArquivos(arquivos) {
        listaArquivos.innerHTML = "";

        if (!arquivos.length) {
            const vazio = document.createElement("p");
            vazio.classList.add("editor-projeto-dica");
            vazio.textContent = "Nenhum arquivo ainda.";
            listaArquivos.appendChild(vazio);
            return;
        }

        arquivos.forEach(arq => {
            const linha = document.createElement("div");
            linha.classList.add("editor-arquivo-linha");

            const nomeArq = document.createElement("span");
            nomeArq.textContent = arq.nome;
            nomeArq.title = arq.nome;

            const remover = document.createElement("button");
            remover.type = "button";
            remover.classList.add("projeto-acao", "projeto-acao-apagar");
            remover.textContent = "×";
            remover.title = "Remover arquivo";
            remover.setAttribute("aria-label", "Remover " + arq.nome);
            remover.style.opacity = "1";

            remover.addEventListener("click", async () => {
                if (!confirm(`Remover "${arq.nome}" do projeto?`)) return;

                try {
                    const r = await apiFetch(
                        `/projetos/${projeto.id}/arquivos/${encodeURIComponent(arq.nome)}`,
                        { method: "DELETE" }
                    );
                    if (!r.ok) throw new Error(`Erro HTTP ${r.status}`);
                    carregarArquivosDoProjeto();
                } catch (e) {
                    erro.textContent = e.message || "Não foi possível remover.";
                    erro.hidden = false;
                }
            });

            linha.append(nomeArq, remover);
            listaArquivos.appendChild(linha);
        });
    }

    inputArquivos.addEventListener("change", async () => {
        const escolhidos = Array.from(inputArquivos.files);
        inputArquivos.value = "";
        erro.hidden = true;

        const problemas = [];

        for (const arquivo of escolhidos) {
            if (arquivo.size > 500 * 1024) {
                problemas.push(`${arquivo.name}: passa de 500 KB.`);
                continue;
            }

            try {
                const conteudo = await arquivo.text();

                // Arquivo binário vira caracteres de substituição.
                if (conteudo.includes("\uFFFD") || conteudo.includes("\u0000")) {
                    problemas.push(`${arquivo.name}: não parece ser texto.`);
                    continue;
                }

                const r = await apiFetch(`/projetos/${projeto.id}/arquivos`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ nome: arquivo.name, conteudo })
                });

                if (!r.ok) {
                    let detalhe = "";
                    try { detalhe = (await r.json()).detail || ""; } catch (_) { }
                    problemas.push(`${arquivo.name}: ${detalhe || "erro " + r.status}`);
                }
            } catch (e) {
                problemas.push(`${arquivo.name}: falha ao ler.`);
            }
        }

        if (problemas.length) {
            erro.textContent = problemas.join(" ");
            erro.hidden = false;
        }

        carregarArquivosDoProjeto();
    });

    carregarArquivosDoProjeto();    

    const erro = document.createElement("p");
    erro.classList.add("editor-projeto-erro");
    erro.hidden = true;

    const acoes = document.createElement("div");
    acoes.classList.add("editor-projeto-acoes");

    const cancelar = document.createElement("button");
    cancelar.type = "button";
    cancelar.classList.add("camera-btn");
    cancelar.textContent = "Cancelar";
    cancelar.addEventListener("click", fecharEditorProjeto);

    const salvar = document.createElement("button");
    salvar.type = "button";
    salvar.classList.add("camera-btn", "camera-btn-principal");
    salvar.textContent = "Salvar";

    salvar.addEventListener("click", async () => {
        const nome = campoNome.value.trim();

        if (!nome) {
            erro.textContent = "O nome não pode ficar vazio.";
            erro.hidden = false;
            campoNome.focus();
            return;
        }

        salvar.disabled = true;
        salvar.textContent = "Salvando...";
        erro.hidden = true;

        try {
            const resposta = await apiFetch(`/projetos/${projeto.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    nome: nome,
                    instrucoes: campoInstrucoes.value
                })
            });

            let dados = {};
            try { dados = await resposta.json(); } catch (_) { }

            if (!resposta.ok) {
                throw new Error(
                    dados.detail || `Erro HTTP ${resposta.status}`
                );
            }

            // Atualiza a lista local e o título da conversa do projeto.
            const indice = projetos.findIndex(p => p.id === projeto.id);
            if (indice >= 0) {
                projetos[indice] = dados;
            }

            const conversa = estado.conversas.find(
                c => c.projetoId === projeto.id
            );
            if (conversa) {
                conversa.titulo = dados.nome;
                salvarEstado();
            }

            renderizarProjetos();
            renderizarLista();
            fecharEditorProjeto();
            mostrarAviso("Projeto atualizado!", 3000, "info");

        } catch (e) {
            console.error("Erro ao salvar projeto:", e);
            erro.textContent = e.message || "Não foi possível salvar.";
            erro.hidden = false;
            salvar.disabled = false;
            salvar.textContent = "Salvar";
        }
    });

    acoes.append(cancelar, salvar);

    painel.append(
        titulo,
        rotuloNome, campoNome,
        rotuloInstrucoes, campoInstrucoes,
        dica,
        rotuloArquivos, listaArquivos, botaoEnviar, inputArquivos, avisoArquivos,
        erro, acoes
    );

    fundo.appendChild(painel);

    fundo.addEventListener("click", evento => {
        if (evento.target === fundo) {
            fecharEditorProjeto();
        }
    });

    document.body.appendChild(fundo);
    document.addEventListener("keydown", tratarTeclaEditorProjeto);

    campoNome.focus();
}


async function excluirProjeto(projeto) {
    if (pendenteId) {
        mostrarAviso("Aguarde a resposta terminar antes de excluir.");
        return;
    }

    const nome = String(projeto.nome || "Projeto sem nome");

    if (!confirm(
        `Excluir o projeto "${nome}"?\n\n` +
        "O histórico e os arquivos dele serão apagados do banco. " +
        "Não dá para desfazer."
    )) {
        return;
    }

    try {
        const resposta = await apiFetch(`/projetos/${projeto.id}`, {
            method: "DELETE"
        });

        if (!resposta.ok) {
            let detalhe = "";
            try { detalhe = (await resposta.json()).detail || ""; } catch (_) { }
            throw new Error(detalhe || `Erro HTTP ${resposta.status}`);
        }

        projetos = projetos.filter(p => p.id !== projeto.id);

        const ativaEraDoProjeto = estado.conversas.some(
            c => c.projetoId === projeto.id && c.id === estado.ativa
        );

        estado.conversas = estado.conversas.filter(
            c => c.projetoId !== projeto.id
        );

        renderizarProjetos();

        if (ativaEraDoProjeto) {
            estado.ativa = null;

            const outra = estado.conversas.find(c => !c.projetoId);

            if (outra) {
                abrirConversa(outra.id);
            } else {
                novaConversa();
            }
        } else {
            salvarEstado();
            renderizarLista();
        }

        mostrarAviso("Projeto excluído.", 3000, "info");

    } catch (erro) {
        console.error("Erro ao excluir projeto:", erro);
        mostrarAviso(erro.message || "Não foi possível excluir o projeto.");
    }
}


async function criarProjeto() {
    const nome = prompt("Qual será o nome do projeto?");

    if (nome === null) {
        return;
    }

    const nomeLimpo = nome.trim();

    if (!nomeLimpo) {
        mostrarAviso("Digite um nome para o projeto.");
        return;
    }

    try {
        const resposta = await apiFetch("/projetos", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                nome: nomeLimpo,
                instrucoes: ""
            })
        });

        let dados = {};

        try {
            dados = await resposta.json();
        } catch (_) {
            dados = {};
        }

        if (!resposta.ok) {
            throw new Error(
                dados.detail ||
                dados.erro ||
                `Erro HTTP ${resposta.status} ao criar projeto.`
            );
        }

        mostrarAviso("Projeto criado com sucesso!");

        await carregarProjetos();

    } catch (erro) {
        console.error("Erro ao criar projeto:", erro);
        mostrarAviso(
            erro.message || "Não foi possível criar o projeto."
        );
    }
}




// ========================================
// SIDEBAR (ABRIR / FECHAR)
// ========================================

function estaNoCelular() {
    return window.matchMedia("(max-width: 800px)").matches;
}


 // ========================================
 // NAVEGAÇÃO ENTRE CONVERSAS E PROJETOS
 // ========================================

function abrirPainelProjetos() {
    painelProjetos.hidden = false;
    lista.hidden = true;

    botaoAbrirProjetos.setAttribute("aria-expanded", "true");

    carregarProjetos();
}

function voltarParaConversas() {
    painelProjetos.hidden = true;
    lista.hidden = false;

    botaoAbrirProjetos.setAttribute("aria-expanded", "false");
}

botaoAbrirProjetos.addEventListener("click", () => {
    abrirPainelProjetos();
});

botaoVoltarConversas.addEventListener("click", () => {
    voltarParaConversas();
});

botaoNovoProjeto.addEventListener("click", () => {
    criarProjeto();
});


function alternarSidebar() {
    document.body.classList.toggle(
        estaNoCelular() ? "sidebar-aberta" : "sidebar-fechada"
    );
}

function fecharSidebarNoCelular() {
    document.body.classList.remove("sidebar-aberta");
}


// ========================================
// CÓPIA DE TEXTO
// ========================================

// Tenta usar a Clipboard API e oferece uma alternativa para navegadores
// que não permitem navigator.clipboard.writeText().
async function copiarTexto(texto) {
    if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(texto);
        return;
    }

    const temporario = document.createElement("textarea");

    temporario.value = texto;
    temporario.setAttribute("readonly", "");
    temporario.style.position = "fixed";
    temporario.style.left = "-9999px";
    temporario.style.top = "0";

    document.body.appendChild(temporario);
    temporario.select();

    let copiou = false;

    try {
        copiou = document.execCommand("copy");
    } finally {
        temporario.remove();
    }

    if (!copiou) {
        throw new Error("O navegador não permitiu copiar o texto.");
    }
}


// ========================================
// ÍCONES DAS AÇÕES DAS RESPOSTAS
// ========================================

// Cria SVGs diretamente pelo JavaScript, sem bibliotecas externas
// e sem inserir HTML recebido da IA.
function criarIcone(nome) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");

    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("icone-acao");

    const criarElemento = (tipo, atributos) => {
        const elemento = document.createElementNS(
            "http://www.w3.org/2000/svg",
            tipo
        );

        Object.entries(atributos).forEach(([chave, valor]) => {
            elemento.setAttribute(chave, valor);
        });

        return elemento;
    };

    if (nome === "copiar") {
        svg.append(
            criarElemento("rect", {
                x: "8",
                y: "8",
                width: "13",
                height: "13",
                rx: "2"
            }),
            criarElemento("path", {
                d: "M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"
            })
        );
    }

    if (nome === "regenerar") {
        svg.append(
            criarElemento("path", {
                d: "M20 7v5h-5"
            }),
            criarElemento("path", {
                d: "M4 17v-5h5"
            }),
            criarElemento("path", {
                d: "M5.5 9a7 7 0 0 1 11.6-2.6L20 12"
            }),
            criarElemento("path", {
                d: "M4 12l2.9 5.6A7 7 0 0 0 18.5 15"
            })
        );
    }

    if (nome === "compartilhar") {
        svg.append(
            criarElemento("circle", {
                cx: "18",
                cy: "5",
                r: "3"
            }),
            criarElemento("circle", {
                cx: "6",
                cy: "12",
                r: "3"
            }),
            criarElemento("circle", {
                cx: "18",
                cy: "19",
                r: "3"
            }),
            criarElemento("path", {
                d: "m8.7 10.5 6.6-4"
            }),
            criarElemento("path", {
                d: "m8.7 13.5 6.6 4"
            })
        );
    }

    // Ícone de leitura em voz alta
    if (nome === "ouvir") {
        svg.append(
            criarElemento("polygon", {
                points: "11 5 6 9 2 9 2 15 6 15 11 19 11 5"
            }),
            criarElemento("path", {
                d: "M19.07 4.93a10 10 0 0 1 0 14.14"
            }),
            criarElemento("path", {
                d: "M15.54 8.46a5 5 0 0 1 0 7.07"
            })
        );
    }

        if (nome === "info") {
        svg.append(
            criarElemento("circle", { cx: "12", cy: "12", r: "10" }),
            criarElemento("path", { d: "M12 16v-4" }),
            criarElemento("path", { d: "M12 8h.01" })
        );
    }

    if (nome === "chat") {
        svg.append(
            criarElemento("path", {
                d: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
            })
        );
    }

    if (nome === "relogio") {
        svg.append(
            criarElemento("circle", { cx: "12", cy: "12", r: "10" }),
            criarElemento("polyline", { points: "12 6 12 12 16 14" })
        );
    }

    if (nome === "guardar") {
        svg.append(
            criarElemento("path", {
                d: "M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"
            })
        );
    }

    return svg;
}

// Botão somente com ícone, mantendo nome acessível e dica ao passar o mouse.
function criarBotaoAcao(nomeIcone, descricao, classeAdicional = "") {
    const botaoAcao = document.createElement("button");

    botaoAcao.type = "button";
    botaoAcao.classList.add("copy-button", "message-action-button");

    if (classeAdicional) {
        botaoAcao.classList.add(classeAdicional);
    }

    botaoAcao.setAttribute("aria-label", descricao);
    botaoAcao.title = descricao;

    botaoAcao.appendChild(criarIcone(nomeIcone));

    return botaoAcao;
}

let sandboxConfirmado = false;

function criarBotaoExecutar(bloco, codigo, linguagem) {
    const botaoExec = document.createElement("button");
    botaoExec.type = "button";
    botaoExec.classList.add("copy-button", "code-copy-button");
    botaoExec.textContent = "▶ Executar";
    botaoExec.title = "Executar este código";

    let painel = null;

    botaoExec.addEventListener("click", async () => {
        if (PyxieRunner.ehRemota(linguagem) && !sandboxConfirmado) {
            if (!confirm(
                "Este código será enviado a um sandbox externo para ser " +
                "compilado e executado. Continuar?"
            )) return;
            sandboxConfirmado = true;
        }

        if (!painel) {
            painel = PyxieRunner.criarConsole();
            bloco.appendChild(painel.el);
        }

        botaoExec.disabled = true;
        try {
            await PyxieRunner.executarComConsole(painel, linguagem, codigo, painel.stdin());
        } finally {
            botaoExec.disabled = false;
        }
    });

    return botaoExec;
}


/**
 * BLOCOS DE CÓDIGO NAS RESPOSTAS
 * Renderização segura de código e Markdown.
 */

// Cria um botão de cópia para cada bloco de código.
const EXEC_LINGUAGENS = new Set([
    "python", "py", "javascript", "js", "node", "typescript", "ts",
    "c", "cpp", "c++", "java", "bash", "sh", "go", "rust", "php", "ruby", "sql"
]);

function mostrarSaidaExecucao(alvo, r) {
    alvo.innerHTML = "";
    alvo.hidden = false;
    alvo.classList.toggle("code-saida-erro", !r.ok);

    const tempo = typeof r.tempo === "number" ? ` em ${r.tempo.toFixed(2)}s` : "";
    const cab = document.createElement("div");
    cab.classList.add("code-saida-topo");
    cab.textContent = (r.ok ? "✅ " : "❌ ") + (r.status || "Sem status") + tempo;
    alvo.appendChild(cab);

    [["Compilação", r.compilacao], ["Saída", r.saida], ["Erros", r.erros]].forEach(([nome, texto]) => {
        if (!texto) return;
        const rotulo = document.createElement("div");
        rotulo.classList.add("code-saida-rotulo");
        rotulo.textContent = nome;
        const pre = document.createElement("pre");
        pre.textContent = texto;   // nunca HTML
        alvo.append(rotulo, pre);
    });

    if (r.ok && !r.saida && !r.erros) {
        const vazio = document.createElement("div");
        vazio.classList.add("code-saida-rotulo");
        vazio.textContent = "(o programa não imprimiu nada)";
        alvo.appendChild(vazio);
    }
}

function criarBlocoCodigo(codigo, linguagem) {
    const bloco = document.createElement("div");
    bloco.classList.add("code-block");

    const cabecalho = document.createElement("div");
    cabecalho.classList.add("code-block-header");

    const nomeLinguagem = document.createElement("span");
    nomeLinguagem.classList.add("code-block-language");
    nomeLinguagem.textContent = linguagem || "código";

    const acoes = document.createElement("div");
    acoes.classList.add("code-block-acoes");

    const saida = document.createElement("div");
    saida.classList.add("code-saida");
    saida.hidden = true;

    if (linguagem && EXEC_LINGUAGENS.has(linguagem.toLowerCase())) {
        const executar = document.createElement("button");
        executar.type = "button";
        executar.classList.add("copy-button", "code-copy-button", "code-run-button");
        executar.textContent = "▶ Executar";
        executar.title = "Executa em uma sandbox externa (o código sai do servidor)";

        executar.addEventListener("click", async () => {
            executar.disabled = true;
            executar.textContent = "Executando...";
            try {
                const resp = await apiFetch("/executar", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ codigo: codigo, linguagem: linguagem })
                });
                let dados = {};
                try { dados = await resp.json(); } catch (_) { }
                if (!resp.ok) throw new Error(dados.detail || `Erro HTTP ${resp.status}`);
                mostrarSaidaExecucao(saida, dados);
            } catch (erro) {
                mostrarSaidaExecucao(saida, {
                    ok: false, status: "Erro", erros: erro.message || "Não consegui executar."
                });
            } finally {
                executar.disabled = false;
                executar.textContent = "▶ Executar";
            }
        });

        acoes.appendChild(executar);
    }

    const copiar = document.createElement("button");
    copiar.type = "button";
    copiar.classList.add("copy-button", "code-copy-button");
    copiar.textContent = "Copiar código";
    copiar.title = "Copiar este bloco de código";

    copiar.addEventListener("click", async () => {
        try {
            await copiarTexto(codigo);
            copiar.textContent = "Copiado!";
            setTimeout(() => { copiar.textContent = "Copiar código"; }, 1500);
        } catch (erro) {
            console.error("Não foi possível copiar o código:", erro);
            mostrarAviso("Não foi possível copiar o código.");
        }
    });

    acoes.appendChild(copiar);
    cabecalho.append(nomeLinguagem, acoes);

    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = codigo;   // o conteúdo da IA nunca é interpretado como HTML
    if (linguagem) code.classList.add("language-" + linguagem);

    pre.appendChild(code);
    bloco.append(cabecalho, pre, saida);
    return bloco;
}


/**
 * Renderiza Markdown inline sem inserir HTML recebido da IA.
 * Suporta negrito, itálico, código inline, links e URLs.
 */
function renderizarMarkdownInline(texto, destino) {
    const conteudo = String(texto ?? "");

    const padrao =
        /`([^`\n]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|__(.+?)__|\*(?!\s)(.+?)(?<!\s)\*|(?<!\w)_(?!\s)(.+?)(?<!\s)_(?!\w)|(https?:\/\/[^\s<]+)/g;

    let posicao = 0;
    let resultado;

    while ((resultado = padrao.exec(conteudo)) !== null) {
        if (resultado.index > posicao) {
            destino.appendChild(
                document.createTextNode(
                    conteudo.slice(posicao, resultado.index)
                )
            );
        }

        const trecho = resultado[0];

        if (resultado[1] !== undefined) {
            const codigo = document.createElement("code");
            codigo.textContent = resultado[1];
            destino.appendChild(codigo);
        } else if (
            resultado[2] !== undefined &&
            resultado[3] !== undefined
        ) {
            adicionarLinkSeguro(resultado[3], resultado[2], destino);
        } else if (
            resultado[4] !== undefined ||
            resultado[5] !== undefined
        ) {
            const negrito = document.createElement("strong");
            negrito.textContent = resultado[4] ?? resultado[5];
            destino.appendChild(negrito);
        } else if (
            resultado[6] !== undefined ||
            resultado[7] !== undefined
        ) {
            const italico = document.createElement("em");
            italico.textContent = resultado[6] ?? resultado[7];
            destino.appendChild(italico);
        } else if (resultado[8] !== undefined) {
            adicionarLinkSeguro(trecho, trecho, destino);
        }

        posicao = padrao.lastIndex;
    }

    if (posicao < conteudo.length) {
        destino.appendChild(
            document.createTextNode(conteudo.slice(posicao))
        );
    }
}


/**
 * Só cria links HTTP/HTTPS válidos.
 */
function adicionarLinkSeguro(url, rotulo, destino) {
    try {
        const endereco = new URL(url);

        if (!["http:", "https:"].includes(endereco.protocol)) {
            destino.appendChild(document.createTextNode(rotulo));
            return;
        }

        const link = document.createElement("a");
        link.href = endereco.href;
        link.textContent = rotulo;
        link.target = "_blank";
        link.rel = "noopener noreferrer";

        destino.appendChild(link);
    } catch (_) {
        destino.appendChild(document.createTextNode(rotulo));
    }
}


/**
 * Renderiza Markdown, listas, títulos e blocos de código.
 */

function renderizarTextoComCodigo(conteudo, destino) {
    const texto = String(conteudo ?? "");
    const linhas = texto.split(/\r?\n/);

    let blocoCodigo = false;
    let linguagemCodigo = "";
    let linhasCodigo = [];
    let paragrafo = [];
    let listaAtual = null;
    let tabelaAtual = null;
    let citacaoAtual = null;

    function fecharCitacao() {
        if (!citacaoAtual) return;
        destino.appendChild(citacaoAtual);
        citacaoAtual = null;
    }

    function fecharParagrafo() {
        if (!paragrafo.length) return;

        const elemento = document.createElement("div");
        elemento.classList.add("texto-resposta");

        paragrafo.forEach((linha, indice) => {
            if (indice > 0) {
                elemento.appendChild(document.createElement("br"));
            }

            renderizarMarkdownInline(linha, elemento);
        });

        destino.appendChild(elemento);
        paragrafo = [];
    }

    function fecharLista() {
        if (!listaAtual) return;

        destino.appendChild(listaAtual);
        listaAtual = null;
    }

    function fecharTabela() {
        if (!tabelaAtual) return;

        destino.appendChild(tabelaAtual);
        tabelaAtual = null;
    }

    function fecharBlocosTexto() {
        fecharParagrafo();
        fecharLista();
        fecharTabela();
        fecharCitacao();    
    }

        function adicionarLinhaNaLista(linha, numerada, numero) {
        fecharParagrafo();
        fecharTabela();

        const tag = numerada ? "ol" : "ul";

        if (
            listaAtual &&
            listaAtual.tagName.toLowerCase() !== tag
        ) {
            fecharLista();
        }

        if (!listaAtual) {
            listaAtual = document.createElement(tag);
            listaAtual.classList.add("lista-resposta");
        }

        const item = document.createElement("li");

        if (numerada && numero) {
            item.dataset.n = numero;
        }

        renderizarMarkdownInline(linha, item);
        listaAtual.appendChild(item);
    }

    function separarCelulas(linha) {
        let conteudoLinha = linha.trim();

        // Aceita tabelas com ou sem barras nas extremidades.
        if (conteudoLinha.startsWith("|")) {
            conteudoLinha = conteudoLinha.slice(1);
        }

        if (conteudoLinha.endsWith("|")) {
            conteudoLinha = conteudoLinha.slice(0, -1);
        }

        return conteudoLinha.split("|").map(
            celula => celula.trim()
        );
    }

    function ehSeparadorTabela(linha) {
        const celulas = separarCelulas(linha);

        return (
            celulas.length > 0 &&
            celulas.every(celula =>
                /^:?-{3,}:?$/.test(celula.replace(/\s/g, ""))
            )
        );
    }

    function ehLinhaTabela(linha) {
        return linha.includes("|");
    }

    function iniciarTabela(cabecalho) {
        fecharParagrafo();
        fecharLista();

        tabelaAtual = document.createElement("table");
        tabelaAtual.classList.add("tabela-resposta");

        const thead = document.createElement("thead");
        const tr = document.createElement("tr");

        separarCelulas(cabecalho).forEach(textoCelula => {
            const th = document.createElement("th");
            renderizarMarkdownInline(textoCelula, th);
            tr.appendChild(th);
        });

        thead.appendChild(tr);
        tabelaAtual.appendChild(thead);

        tabelaAtual.appendChild(document.createElement("tbody"));
    }

    function adicionarLinhaTabela(linha) {
        if (!tabelaAtual) return;

        const tbody = tabelaAtual.querySelector("tbody");
        const tr = document.createElement("tr");
        const cabecalhos = tabelaAtual.querySelectorAll("thead th");
        const celulas = separarCelulas(linha);

        cabecalhos.forEach((_, indice) => {
            const td = document.createElement("td");
            renderizarMarkdownInline(celulas[indice] ?? "", td);
            tr.appendChild(td);
        });

        tbody.appendChild(tr);
    }

    for (let i = 0; i < linhas.length; i++) {
        const linha = linhas[i];

        // Blocos de código
        const cerca = linha.match(/^\s*```\s*([^`]*)$/);

        if (cerca) {
            fecharBlocosTexto();

            if (!blocoCodigo) {
                blocoCodigo = true;
                linguagemCodigo =
                    cerca[1].trim().split(/\s+/)[0] || "";
                linhasCodigo = [];
            } else {
                destino.appendChild(
                    criarBlocoCodigo(
                        linhasCodigo.join("\n"),
                        linguagemCodigo
                    )
                );

                blocoCodigo = false;
                linguagemCodigo = "";
                linhasCodigo = [];
            }

            continue;
        }

        if (blocoCodigo) {
            linhasCodigo.push(linha);
            continue;
        }

                // Aviso / dica: linhas começando com ">"
        const citacao = linha.match(/^\s{0,3}>\s?(.*)$/);

        if (citacao) {
            fecharParagrafo();
            fecharLista();
            fecharTabela();

            if (!citacaoAtual) {
                citacaoAtual = document.createElement("div");
                citacaoAtual.classList.add("aviso-resposta");

                const corpo = document.createElement("div");
                corpo.classList.add("aviso-resposta-texto");

                citacaoAtual.append(criarIcone("info"), corpo);
            } else {
                citacaoAtual
                    .querySelector(".aviso-resposta-texto")
                    .appendChild(document.createElement("br"));
            }

            renderizarMarkdownInline(
                citacao[1],
                citacaoAtual.querySelector(".aviso-resposta-texto")
            );
            continue;
        }

        fecharCitacao();

        // Tabela Markdown: cabeçalho seguido por separador.
        if (
            ehLinhaTabela(linha) &&
            i + 1 < linhas.length &&
            ehSeparadorTabela(linhas[i + 1])
        ) {
            fecharBlocosTexto();
            iniciarTabela(linha);
            i++; // Ignora a linha de separação.
            continue;
        }

        // Linhas seguintes da tabela.
        if (tabelaAtual && ehLinhaTabela(linha)) {
            adicionarLinhaTabela(linha);
            continue;
        }

        fecharTabela();

        if (!linha.trim()) {
            fecharBlocosTexto();
            continue;
        }

        // Linha divisória: ---, ***, ___ ou com espaços.
        if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(linha)) {
            fecharBlocosTexto();
            destino.appendChild(document.createElement("hr"));
            continue;
        }

        // Títulos
        const titulo = linha.match(
            /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/
        );

        if (titulo) {
            fecharBlocosTexto();

            const nivel = titulo[1].length;
            const elemento = document.createElement("h" + nivel);
            elemento.classList.add("titulo-resposta");

            renderizarMarkdownInline(titulo[2], elemento);
            destino.appendChild(elemento);
            continue;
        }

        // Listas numeradas
        const itemNumerado = linha.match(
            /^\s{0,3}(\d+)[.)]\s+(.+)$/
        );

        if (itemNumerado) {
            adicionarLinhaNaLista(itemNumerado[2], true, itemNumerado[1]);
            continue;
        }

        // Listas com marcadores
        const itemMarcado = linha.match(
            /^\s{0,3}[-*+]\s+(.+)$/
        );

        if (itemMarcado) {
            adicionarLinhaNaLista(itemMarcado[1], false);
            continue;
        }

        fecharLista();
        paragrafo.push(linha);
    }

    fecharBlocosTexto();

    // Fecha um bloco de código que não tenha cerca final.
    if (blocoCodigo) {
        destino.appendChild(
            criarBlocoCodigo(
                linhasCodigo.join("\n"),
                linguagemCodigo
            )
        );
    }

    if (!texto) {
        const vazio = document.createElement("div");
        vazio.classList.add("texto-resposta");
        destino.appendChild(vazio);
    }
}


// ========================================
// MENSAGENS NA TELA
// ========================================

function rolarParaOFim() {
    chat.scrollTop = chat.scrollHeight;
}

async function guardarNaMemoria(conversaId, botaoAcao) {
    botaoAcao.disabled = true;

    try {
        const resposta = await apiFetch(
            `/memoria/guardar/${encodeURIComponent(conversaId)}`,
            { method: "POST" }
        );

        let dados = {};
        try { dados = await resposta.json(); } catch (_) { }

        if (!resposta.ok) {
            throw new Error(dados.detail || `Erro HTTP ${resposta.status}`);
        }

        memoriaCandidataId = null;
        botaoAcao.remove();
        mostrarAviso(dados.mensagem || "Pronto.", 6000, "info");

    } catch (erro) {
        console.error("Erro ao guardar na memória:", erro);
        botaoAcao.disabled = false;
        mostrarAviso(erro.message || "Não consegui guardar agora.");
    }
}

function nomeEditado(nome) {
    const i = nome.lastIndexOf(".");
    return i > 0 ? nome.slice(0, i) + "-editado" + nome.slice(i) : nome + "-editado";
}

function baixarArquivo(nome, conteudo, base64 = false) {
    let blob;
    if (base64) {
        const bin = atob(conteudo);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const ext = (nome.split(".").pop() || "").toLowerCase();
        blob = new Blob([bytes], { type: MIME_POR_EXT[ext] || "application/octet-stream" });
    } else {
        blob = new Blob([conteudo], { type: "text/plain;charset=utf-8" });
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = nome;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function criarCartaoArquivo(arq) {
    const cartao = document.createElement("div");
    cartao.classList.add("cartao-arquivo");

    const rotulo = document.createElement("span");
    rotulo.classList.add("cartao-arquivo-nome");
    rotulo.textContent = "📎 " + nomeEditado(arq.nome);
    rotulo.title = arq.nome;

    const baixar = document.createElement("button");
    baixar.type = "button";
    baixar.classList.add("camera-btn", "camera-btn-principal");
    baixar.textContent = "Baixar";
    baixar.addEventListener("click", () =>
        baixarArquivo(nomeEditado(arq.nome), arq.conteudo, !!arq.base64)
    );

    const reeditar = document.createElement("button");
    reeditar.type = "button";
    reeditar.classList.add("camera-btn");
    reeditar.textContent = "Editar de novo";
    reeditar.addEventListener("click", () => {
        if (pendenteId) return;
        if (arq.base64) definirArquivoPendente(arq.nome, null, arq.conteudo);
        else definirArquivoPendente(arq.nome, arq.conteudo);
        input.focus();
    });

    cartao.append(rotulo, baixar, reeditar);
    return cartao;
}

function desenharMensagem(texto, tipo, miniatura, opcoes = {}) {
    const mensagem = document.createElement("div");

    mensagem.classList.add("message");

    if (tipo === "usuario") {
        mensagem.classList.add("user-message");

        if (miniatura) {
            const imagem = document.createElement("img");

            imagem.src = miniatura;
            imagem.alt = "Imagem enviada";
            imagem.classList.add("anexo");

            mensagem.appendChild(imagem);
        }

        if (texto) {
            const textoUsuario = document.createElement("div");

            textoUsuario.textContent = texto;

            mensagem.appendChild(textoUsuario);
        }
    } else {
        mensagem.classList.add("pyxie-message");

        // Resposta com suporte a blocos de código
        const textoMensagem = document.createElement("div");
        textoMensagem.classList.add("conteudo-resposta");

        if (opcoes.imagemId) {
            const figura = document.createElement("img");
            figura.classList.add("imagem-gerada");
            figura.alt = "Imagem gerada pela PYXIE";

            apiFetch(`/imagens/${encodeURIComponent(opcoes.imagemId)}`)
                .then(r => {
                    if (!r.ok) throw new Error(r.status);
                    return r.blob();
                })
                .then(blob => {
                    figura.src = URL.createObjectURL(blob);
                    figura.addEventListener("load", rolarParaOFim);
                })
                .catch(() => {
                    figura.remove();
                    const aviso404 = document.createElement("div");
                    aviso404.classList.add("texto-resposta");
                    aviso404.textContent = "(a imagem não está mais disponível)";
                    textoMensagem.appendChild(aviso404);
                });

            textoMensagem.appendChild(figura);
        }

        if (opcoes.arquivo) {
            textoMensagem.appendChild(criarCartaoArquivo(opcoes.arquivo));
        }

        renderizarTextoComCodigo(texto, textoMensagem);

        // Ações abaixo da resposta
        const acoes = document.createElement("div");
        acoes.classList.add("acoes");

        // Copiar a resposta inteira
        const copiar = criarBotaoAcao("copiar", "Copiar resposta");

        copiar.addEventListener("click", async () => {
            try {
                await copiarTexto(String(texto ?? ""));

                copiar.title = "Resposta copiada";
                copiar.setAttribute("aria-label", "Resposta copiada");

                mostrarAviso("Resposta copiada!");

                setTimeout(() => {
                    copiar.title = "Copiar resposta";
                    copiar.setAttribute("aria-label", "Copiar resposta");
                }, 1500);
            } catch (erro) {
                console.error("Não foi possível copiar:", erro);
                mostrarAviso("Não foi possível copiar a resposta.");
            }
        });

        acoes.appendChild(copiar);

        // Ler a resposta em voz alta (clicar de novo para parar)
        if ("speechSynthesis" in window) {
            const ouvir = criarBotaoAcao(
                "ouvir",
                "Ouvir resposta",
                "botao-ouvir"
            );

            ouvir._texto = String(texto ?? "");

            if (
                typeof textoFalando !== "undefined" &&
                textoFalando !== null &&
                ouvir._texto === textoFalando
            ) {
                ouvir.classList.add("falando");
            }

            ouvir.addEventListener("click", () => {
                if (textoFalando === ouvir._texto) {
                    pararLeitura();
                } else {
                    falar(ouvir._texto);
                }
            });

            acoes.appendChild(ouvir);
        }

        // Regenerar somente quando esta for a última resposta salva.
        if (opcoes.permitirRegenerar === true && opcoes.conversaId) {
            const regenerar = criarBotaoAcao(
                "regenerar",
                "Gerar outra resposta",
                "regenerate-button"
            );

            regenerar.addEventListener("click", () => {
                regenerarResposta(opcoes.conversaId);
            });

            acoes.appendChild(regenerar);
        }

        // Compartilhar esta resposta em redes sociais e aplicativos.
        if (opcoes.conversaId) {
            const compartilhar = criarBotaoAcao(
                "compartilhar",
                "Compartilhar resposta"
            );

            compartilhar.addEventListener("click", () => {
                abrirMenuCompartilhamento(String(texto ?? ""));
            });

            acoes.appendChild(compartilhar);
        }

            if (opcoes.permitirGuardar === true && opcoes.conversaId) {
            const guardar = criarBotaoAcao("guardar", "Guardar na memória");

            guardar.addEventListener("click", () => {
                guardarNaMemoria(opcoes.conversaId, guardar);
            });

            acoes.appendChild(guardar);
        }

        if (Array.isArray(opcoes.atividades) && opcoes.atividades.length) {
    const painelAtividades = criarPainelAtividades(
    opcoes.atividades,
    opcoes.duracaoMs
);

    if (painelAtividades) {
        painelAtividades.style.marginTop = "0";
        painelAtividades.style.marginBottom = "12px";
        mensagem.appendChild(painelAtividades);
    }
}

mensagem.appendChild(textoMensagem);
mensagem.appendChild(acoes);
    }

    chat.appendChild(mensagem);

    if (tipo !== "usuario" && opcoes.rolarParaTopo) {
        // Resposta nova: fica no começo dela, para ler de cima para baixo.
        mensagem.scrollIntoView({ block: "start" });
    } else {
        rolarParaOFim();
    }
}

function renderizarMensagens() {
    chat.innerHTML = "";

    const conversa = conversaAtiva();

    if (!conversa) {
        return;
    }

    // Tela inicial independente do histórico.
    if (conversa.mensagens.length === 0) {
        prepararTelaInicial(conversa);

        const tela = document.createElement("section");
        tela.className = "tela-inicial";

        const titulo = document.createElement("h2");
        titulo.className = "tela-inicial-titulo";
        titulo.textContent = conversa.tituloTelaInicial || "Olá!";

        const frase = document.createElement("p");
        frase.className = "tela-inicial-frase";
        frase.textContent =
            conversa.fraseTelaInicial || "O que vamos criar hoje?";

        const sugestoes = document.createElement("div");
        sugestoes.className = "sugestoes-iniciais";

        const opcoes = [
            {
                titulo: "💡 Explorar uma ideia",
                descricao: "Vamos transformar uma ideia em um plano.",
                mensagem: "Me ajude a desenvolver uma ideia criativa."
            },
            {
                titulo: "💻 Programar comigo",
                descricao: "Analisar código ou resolver um problema.",
                mensagem: "Quero ajuda para programar e resolver um problema."
            },
            {
                titulo: "📚 Aprender algo novo",
                descricao: "Entender um assunto passo a passo.",
                mensagem: "Quero aprender algo novo. Sugira um assunto interessante."
            },
            {
                titulo: "✍️ Criar ou escrever",
                descricao: "Organizar ideias e produzir um texto.",
                mensagem: "Me ajude a criar ou escrever algo. Podemos começar pelas ideias."
            }
        ];

        opcoes.forEach(opcao => {
            const botao = document.createElement("button");
            botao.type = "button";
            botao.className = "sugestao-inicial";

            const tituloOpcao = document.createElement("strong");
            tituloOpcao.textContent = opcao.titulo;

            const descricao = document.createElement("span");
            descricao.textContent = opcao.descricao;

            botao.append(tituloOpcao, descricao);

            botao.addEventListener("click", () => {
                if (pendenteId) {
                    return;
                }

                input.value = opcao.mensagem;
                ajustarAlturaInput();
                enviarMensagem();
            });

            sugestoes.appendChild(botao);
        });

        tela.append(titulo, frase, sugestoes);
        chat.appendChild(tela);
    }

        conversa.mensagens.forEach((m, indice) => {
        const ehUltimaMensagem =
            indice === conversa.mensagens.length - 1;

        const temPerguntaAnterior = conversa.mensagens
            .slice(0, indice)
            .some(anterior => anterior.tipo === "usuario");

        const permitirRegenerar =
            !conversa.projetoId &&
            ehUltimaMensagem &&
            m.tipo === "pyxie" &&
            !m.imagemId &&
            temPerguntaAnterior;

        const permitirGuardar =
            ehUltimaMensagem &&
            m.tipo === "pyxie" &&
            memoriaCandidataId === conversa.id;

        desenharMensagem(m.texto, m.tipo, m.miniatura, {
            permitirRegenerar: permitirRegenerar,
            permitirGuardar: permitirGuardar,
            conversaId: m.tipo === "pyxie" ? conversa.id : null,
            imagemId: m.imagemId || null,
            arquivo: m.arquivo || arquivosEmMemoria.get(m) || null,
            atividades: m.atividades || [],
            duracaoMs: m.duracaoMs || 0,
            rolarParaTopo: ehUltimaMensagem && m.tipo === "pyxie" && respostaRecemChegada
        });
    });

    if (pendenteId === conversa.id) {
        criarIndicador();
    }

    if (typeof atualizarBotoesOuvir === "function") {
        atualizarBotoesOuvir();
    }
}

// ========================================
// REGENERAR ÚLTIMA RESPOSTA
// ========================================

async function regenerarResposta(conversaId) {
    // Impede requisições simultâneas.
    if (pendenteId) {
        return;
    }

    const conversa = estado.conversas.find(c => c.id === conversaId);

    if (!conversa || !Array.isArray(conversa.mensagens)) {
        mostrarAviso("Não encontrei essa conversa.");
        return;
    }

    const ultimaMensagem = conversa.mensagens[conversa.mensagens.length - 1];

    // A última mensagem precisa ser uma resposta da PYXIE.
    if (!ultimaMensagem || ultimaMensagem.tipo !== "pyxie") {
        mostrarAviso("Não há uma resposta recente para regenerar.");
        return;
    }

    const temPergunta = conversa.mensagens
        .slice(0, -1)
        .some(m => m.tipo === "usuario");

    if (!temPergunta) {
        mostrarAviso("Não encontrei a pergunta que originou essa resposta.");
        return;
    }

    // Interrompe eventual leitura antes de regenerar a resposta.
    pararLeitura();

    pendenteId = conversa.id;
    definirCarregando(true);

    carregarUsoServicos();

    if (estado.ativa === conversa.id) {
        criarIndicador();
    }

    try {
        const resposta = await apiFetch(
            `/regenerar/${encodeURIComponent(conversa.id)}`,
            {
                method: "POST"
            }
        );

        let dados = {};

        try {
            dados = await resposta.json();
        } catch (_) {
            dados = {};
        }

        if (!resposta.ok) {
            throw new Error(
                dados.detail ||
                dados.erro ||
                `A API retornou o erro HTTP ${resposta.status}.`
            );
        }

        if (!dados.resposta || typeof dados.resposta !== "string") {
            throw new Error("A API não retornou uma resposta válida.");
        }

        // A conversa pode ter sido apagada durante a requisição.
        if (!estado.conversas.includes(conversa)) {
            mostrarAviso("A conversa foi removida antes de a resposta terminar.");
            return;
        }

        const ultimaAtual = conversa.mensagens[conversa.mensagens.length - 1];

        // Evita substituir uma mensagem que tenha mudado durante a requisição.
        if (ultimaAtual !== ultimaMensagem) {
            mostrarAviso("A conversa mudou durante a regeneração. Tente novamente.");
            return;
        }

        // Substitui a resposta anterior; não adiciona outra mensagem.
        ultimaMensagem.texto = dados.resposta;
        conversa.atualizadaEm = Date.now();

        salvarEstado();
        renderizarLista();

        if (dados.uso) {
            atualizarPainelUso(dados.uso);
        }

        if (dados.aviso) {
            mostrarAviso(dados.aviso, 12000, "info");
        }

    } catch (erro) {
        console.error("Erro ao regenerar a resposta:", erro);

        mostrarAviso(
            erro.message ||
            "Não foi possível regenerar a resposta."
        );
    } finally {
        pendenteId = null;

        removerIndicador();
        definirCarregando(false);

        // Atualiza a conversa que estiver aberta, sem trocar a seleção atual.
        if (conversaAtiva()) {
            respostaRecemChegada = true;
            memoriaCandidataId = null;
            renderizarMensagens();
            respostaRecemChegada = false;
        }
    }
}


// ========================================
// COMPARTILHAMENTO DE RESPOSTAS
// ========================================

function fecharMenuCompartilhamento() {
    const menu = document.getElementById("menu-compartilhamento-pyxie");

    if (menu) {
        menu.remove();
    }

    document.removeEventListener(
        "keydown",
        tratarTeclaMenuCompartilhamento
    );
}

function tratarTeclaMenuCompartilhamento(event) {
    if (event.key === "Escape") {
        fecharMenuCompartilhamento();
    }
}

function criarOpcaoCompartilhamento({
    nome,
    descricao,
    icone,
    cor,
    acao
}) {
    const botaoOpcao = document.createElement("button");

    botaoOpcao.type = "button";
    botaoOpcao.style.cssText = `
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        padding: 12px;
        border: 1px solid #2a2a2a;
        border-radius: 10px;
        background: #111;
        color: #ececec;
        text-align: left;
        cursor: pointer;
        font: inherit;
        transition: background .15s, border-color .15s;
    `;

    botaoOpcao.addEventListener("mouseenter", () => {
        botaoOpcao.style.background = "#202020";
        botaoOpcao.style.borderColor = "#444";
    });

    botaoOpcao.addEventListener("mouseleave", () => {
        botaoOpcao.style.background = "#111";
        botaoOpcao.style.borderColor = "#2a2a2a";
    });

    const simbolo = document.createElement("span");

    simbolo.textContent = icone;
    simbolo.style.cssText = `
        display: flex;
        align-items: center;
        justify-content: center;
        width: 38px;
        height: 38px;
        flex-shrink: 0;
        border-radius: 10px;
        background: ${cor};
        color: white;
        font-size: 18px;
        font-weight: 700;
    `;

    const textos = document.createElement("span");

    textos.style.cssText = `
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
    `;

    const titulo = document.createElement("strong");
    titulo.textContent = nome;
    titulo.style.cssText = "font-size: 14px; font-weight: 600;";

    const subtitulo = document.createElement("span");
    subtitulo.textContent = descricao;
    subtitulo.style.cssText = `
        color: #999;
        font-size: 12px;
        line-height: 1.4;
    `;

    textos.append(titulo, subtitulo);
    botaoOpcao.append(simbolo, textos);

    botaoOpcao.addEventListener("click", () => {
        fecharMenuCompartilhamento();
        acao();
    });

    return botaoOpcao;
}

function abrirDestinoCompartilhamento(url) {
    const novaJanela = window.open(
        url,
        "_blank",
        "noopener,noreferrer"
    );

    if (!novaJanela) {
        mostrarAviso(
            "O navegador bloqueou a janela. Permita pop-ups para este site e tente novamente."
        );
    }
}

async function compartilharTextoNativo(texto) {
    if (typeof navigator.share !== "function") {
        mostrarAviso(
            "O compartilhamento do dispositivo não está disponível neste navegador. Escolha WhatsApp ou Telegram, ou copie o texto."
        );
        return;
    }

    try {
        await navigator.share({
            title: "Resposta da PYXIE",
            text: texto
        });
    } catch (erro) {
        // O usuário pode fechar o menu nativo sem compartilhar.
        if (erro.name !== "AbortError") {
            console.error("Erro no compartilhamento:", erro);
            mostrarAviso("Não foi possível abrir o compartilhamento.");
        }
    }
}

async function copiarTextoCompartilhamento(texto) {
    try {
        await copiarTexto(texto);
        mostrarAviso("Resposta copiada!");
    } catch (erro) {
        console.error("Erro ao copiar resposta:", erro);
        mostrarAviso("Não foi possível copiar a resposta.");
    }
}

function abrirMenuCompartilhamento(texto) {
    fecharMenuCompartilhamento();

    const conteudo = String(texto || "").trim();

    if (!conteudo) {
        mostrarAviso("Não há conteúdo para compartilhar.");
        return;
    }

    const overlayMenu = document.createElement("div");
    overlayMenu.id = "menu-compartilhamento-pyxie";

    overlayMenu.style.cssText = `
        position: fixed;
        inset: 0;
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(0, 0, 0, .75);
        backdrop-filter: blur(4px);
    `;

    const painel = document.createElement("div");

    painel.setAttribute("role", "dialog");
    painel.setAttribute("aria-modal", "true");
    painel.setAttribute("aria-labelledby", "titulo-compartilhamento-pyxie");

    painel.style.cssText = `
        width: 100%;
        max-width: 420px;
        max-height: 85vh;
        overflow-y: auto;
        padding: 20px;
        border: 1px solid #333;
        border-radius: 16px;
        background: #080808;
        color: #ececec;
        box-shadow: 0 20px 60px rgba(0, 0, 0, .5);
    `;

    const cabecalho = document.createElement("div");

    cabecalho.style.cssText = `
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 8px;
    `;

    const titulo = document.createElement("h2");
    titulo.id = "titulo-compartilhamento-pyxie";
    titulo.textContent = "Compartilhar resposta";
    titulo.style.cssText = "font-size: 19px; font-weight: 650;";

    const fechar = document.createElement("button");

    fechar.type = "button";
    fechar.textContent = "×";
    fechar.title = "Fechar";
    fechar.setAttribute("aria-label", "Fechar compartilhamento");

    fechar.style.cssText = `
        width: 32px;
        height: 32px;
        flex-shrink: 0;
        border: none;
        border-radius: 8px;
        background: transparent;
        color: #aaa;
        font-size: 25px;
        cursor: pointer;
    `;

    fechar.addEventListener("click", fecharMenuCompartilhamento);

    cabecalho.append(titulo, fechar);

    const descricao = document.createElement("p");
    descricao.textContent = "Escolha onde deseja enviar o texto.";
    descricao.style.cssText = `
        margin-bottom: 16px;
        color: #999;
        font-size: 13px;
        line-height: 1.5;
    `;

    const opcoes = document.createElement("div");

    opcoes.style.cssText = `
        display: flex;
        flex-direction: column;
        gap: 8px;
    `;

    // WhatsApp: abre a seleção de contatos com o texto preparado.
    opcoes.appendChild(criarOpcaoCompartilhamento({
        nome: "WhatsApp",
        descricao: "Enviar para um contato ou grupo",
        icone: "W",
        cor: "#128C4A",
        acao: () => {
            const url =
                "https://wa.me/?text=" + encodeURIComponent(conteudo);

            abrirDestinoCompartilhamento(url);
        }
    }));

    // Telegram: abre o fluxo de compartilhamento com o texto.
    opcoes.appendChild(criarOpcaoCompartilhamento({
        nome: "Telegram",
        descricao: "Escolher uma conversa para enviar",
        icone: "➤",
        cor: "#229ED9",
        acao: () => {
            const url =
                "https://t.me/share/url?url=&text=" +
                encodeURIComponent(conteudo);

            abrirDestinoCompartilhamento(url);
        }
    }));

    // LinkedIn: o compartilhamento web oficial exige um URL.
    // Não existe um parâmetro universal para preencher uma publicação
    // apenas com texto. Por isso, copiamos o texto e abrimos o LinkedIn.
    opcoes.appendChild(criarOpcaoCompartilhamento({
        nome: "LinkedIn",
        descricao: "Copiar o texto e abrir o LinkedIn",
        icone: "in",
        cor: "#0A66C2",
        acao: async () => {
            try {
                await copiarTexto(conteudo);
                abrirDestinoCompartilhamento(
                    "https://www.linkedin.com/feed/"
                );
                mostrarAviso(
                    "Texto copiado. No LinkedIn, cole-o em uma publicação."
                );
            } catch (erro) {
                mostrarAviso(
                    "Não foi possível copiar o texto para o LinkedIn."
                );
            }
        }
    }));

    // Reddit: abre o formulário de publicação com título e texto.
    opcoes.appendChild(criarOpcaoCompartilhamento({
        nome: "Reddit",
        descricao: "Preparar uma publicação de texto",
        icone: "r/",
        cor: "#FF4500",
        acao: () => {
            const primeiraLinha = conteudo
                .split("\n")
                .map(linha => linha.trim())
                .find(Boolean) || "Resposta da PYXIE";

            const tituloReddit = primeiraLinha.length > 200
                ? primeiraLinha.slice(0, 197) + "..."
                : primeiraLinha;

            const parametros = new URLSearchParams({
                type: "TEXT",
                title: tituloReddit,
                text: conteudo
            });

            abrirDestinoCompartilhamento(
                "https://www.reddit.com/submit?" + parametros.toString()
            );
        }
    }));

    // O Instagram não permite preencher qualquer chat com texto
    // por um link web universal. O menu nativo pode oferecer o app
    // se o sistema e o navegador permitirem.
    opcoes.appendChild(criarOpcaoCompartilhamento({
        nome: "Instagram e outros aplicativos",
        descricao: "Abrir o menu de compartilhamento do dispositivo",
        icone: "↗",
        cor: "#C13584",
        acao: () => compartilharTextoNativo(conteudo)
    }));

    opcoes.appendChild(criarOpcaoCompartilhamento({
        nome: "Copiar texto",
        descricao: "Copiar a resposta para colar onde quiser",
        icone: "▢",
        cor: "#333333",
        acao: () => copiarTextoCompartilhamento(conteudo)
    }));

    painel.append(cabecalho, descricao, opcoes);
    overlayMenu.appendChild(painel);

    overlayMenu.addEventListener("click", event => {
        if (event.target === overlayMenu) {
            fecharMenuCompartilhamento();
        }
    });

    document.body.appendChild(overlayMenu);

    document.addEventListener(
        "keydown",
        tratarTeclaMenuCompartilhamento
    );

    fechar.focus();
}


// ========================================
// INDICADOR DE PROCESSAMENTO
// ========================================

function criarIndicador() {
    if (document.getElementById("indicador")) {
        return;
    }

    const indicador = document.createElement("div");

    indicador.classList.add(
        "message",
        "pyxie-message",
        "digitando"
    );

    indicador.id = "indicador";

    indicador.setAttribute("role", "status");
    indicador.setAttribute("aria-label", "PYXIE está pensando");

const cabecalho = document.createElement("div");

cabecalho.style.cssText =
    "display:flex;align-items:center;" +
    "justify-content:space-between;gap:16px;";

const etapa = document.createElement("div");

etapa.className = "indicador-etapa";
etapa.textContent = "Pensando...";

etapa.style.cssText =
    "font-size:0.85rem;opacity:0.75;";

const tempo = document.createElement("span");

tempo.className = "indicador-tempo";
tempo.hidden = true;

tempo.style.cssText =
    "font-size:0.8rem;opacity:0.6;" +
    "font-variant-numeric:tabular-nums;" +
    "white-space:nowrap;";

cabecalho.append(etapa, tempo);
indicador.appendChild(cabecalho);

const atividades = atividadesPendentes.get(pendenteId) || [];

    if (atividades.length) {
        const painel = criarPainelAtividades(atividades);

        if (painel) {
            indicador.appendChild(painel);
        }
    }

    chat.appendChild(indicador);

    rolarParaOFim();
}

function removerIndicador() {
    const indicador = document.getElementById("indicador");

    if (indicador) {
        indicador.remove();
    }
}


// ========================================
// AVISOS
// ========================================

function mostrarAviso(texto, duracao = 5000, tipo = "erro") {

    if (!aviso) {
        console.warn(texto);
        return;
    }

    aviso.textContent = texto;

    // "info" usa o tom azul-acinzentado; qualquer outro tipo volta ao vermelho.
    aviso.classList.toggle("aviso-info", tipo === "info");

    aviso.hidden = false;

    clearTimeout(timerAviso);

    timerAviso = setTimeout(() => {
        aviso.hidden = true;
    }, duracao);
}


// ========================================
// IMAGENS
// ========================================

// Abre um arquivo de imagem como elemento <img>
function carregarImagem(arquivo) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(arquivo);
        const imagem = new Image();

        imagem.onload = () => {
            URL.revokeObjectURL(url);
            resolve(imagem);
        };

        imagem.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error("Não foi possível decodificar a imagem."));
        };

        imagem.src = url;
    });
}

// Redimensiona imagem ou frame de vídeo e devolve JPEG em data URL
function reduzirImagem(fonte, largura, altura, ladoMaximo, qualidade) {
    const escala = Math.min(1, ladoMaximo / Math.max(largura, altura));

    const canvas = document.createElement("canvas");

    canvas.width = Math.max(1, Math.round(largura * escala));
    canvas.height = Math.max(1, Math.round(altura * escala));

    const ctx = canvas.getContext("2d");

    // PNG com transparência viraria fundo preto em JPEG
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.drawImage(fonte, 0, 0, canvas.width, canvas.height);

    return canvas.toDataURL("image/jpeg", qualidade);
}

function definirImagemPendente(fonte, largura, altura) {
    if (!largura || !altura) {
        mostrarAviso("Não consegui ler essa imagem.");
        return;
    }

    removerArquivoPendente();

    imagemPendente = {
        dataUrl: reduzirImagem(
            fonte,
            largura,
            altura,
            IMAGEM_LADO_MAX,
            IMAGEM_QUALIDADE
        ),
        miniatura: reduzirImagem(
            fonte,
            largura,
            altura,
            MINIATURA_LADO_MAX,
            MINIATURA_QUALIDADE
        )
    };

    renderizarPrevia();

    if (!estaNoCelular()) {
        input.focus();
    }
}

function renderizarPrevia() {
    if (imagemPendente) {
        previaImg.src = imagemPendente.miniatura;
        previa.hidden = false;

        input.placeholder = PLACEHOLDER_COM_IMAGEM;
    } else {
        previa.hidden = true;
        previaImg.removeAttribute("src");

        input.placeholder = PLACEHOLDER_PADRAO;
    }
}

function removerImagemPendente() {
    imagemPendente = null;

    renderizarPrevia();
}

// ----- Arquivo de texto anexado -----
const MAX_TEXTO_KB = 500;
const EXT_TEXTO = /\.(txt|md|py|js|json|csv|html|css|sql|ya?ml|ini|log)$/i;
let arquivoPendente = null;
const EXT_BINARIO = /\.(pdf|docx|xlsx|csv)$/i;
const MAX_BINARIO_MB = 8;
const MIME_POR_EXT = {
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    csv: "text/csv"
};

function arquivoParaBase64(arquivo) {
    return new Promise((resolve, reject) => {
        const leitor = new FileReader();
        leitor.onload = () => resolve(String(leitor.result).split(",")[1] || "");
        leitor.onerror = () => reject(leitor.error);
        leitor.readAsDataURL(arquivo);
    });
}

async function adicionarArquivoBinario(arquivo) {
    if (arquivo.size > MAX_BINARIO_MB * 1024 * 1024) {
        mostrarAviso(`O arquivo passa de ${MAX_BINARIO_MB} MB.`);
        return;
    }
    try {
        definirArquivoPendente(arquivo.name, null, await arquivoParaBase64(arquivo));
    } catch (_) {
        mostrarAviso("Não consegui ler esse arquivo.");
    }
}

function removerArquivoPendente() {
    arquivoPendente = null;
    const chip = document.getElementById("previa-arquivo");
    if (chip) chip.remove();
    input.placeholder = PLACEHOLDER_PADRAO;
}

async function adicionarArquivoTexto(arquivo) {
    if (EXT_BINARIO.test(arquivo.name)) {
        await adicionarArquivoBinario(arquivo);
        return;
    }

    if (!EXT_TEXTO.test(arquivo.name)) {
        mostrarAviso("Aceito imagens e arquivos de texto/código (.txt, .md, .py, .json, .csv...).");
        return;
    }

    if (arquivo.size > MAX_TEXTO_KB * 1024) {
        mostrarAviso(`O arquivo passa de ${MAX_TEXTO_KB} KB.`);
        return;
    }

    let conteudo;
    try {
        conteudo = await arquivo.text();
    } catch (_) {
        mostrarAviso("Não consegui ler esse arquivo.");
        return;
    }

    if (conteudo.includes("\uFFFD") || conteudo.includes("\u0000")) {
        mostrarAviso("Esse arquivo não parece ser texto.");
        return;
    }

    definirArquivoPendente(arquivo.name, conteudo);
}

function definirArquivoPendente(nome, conteudo, b64 = null) {
    removerImagemPendente();
    removerArquivoPendente();

    arquivoPendente = { nome, conteudo, b64 };

    const chip = document.createElement("div");
    chip.id = "previa-arquivo";
    chip.className = "previa-arquivo";

    const bytes = b64 ? b64.length * 0.75 : (conteudo || "").length;
    const rotulo = document.createElement("span");
    rotulo.textContent = "📎 " + nome + " (" + Math.max(1, Math.round(bytes / 1024)) + " KB)";

    const remover = document.createElement("button");
    remover.type = "button";
    remover.textContent = "×";
    remover.setAttribute("aria-label", "Remover arquivo");
    remover.addEventListener("click", removerArquivoPendente);

    chip.append(rotulo, remover);
    previa.insertAdjacentElement("afterend", chip);

    input.placeholder = "O que fazer neste arquivo? (ex.: resuma, verifique, adicione uma coluna)";
}

// Ponto de entrada comum: seletor de arquivo, colar, arrastar
async function adicionarArquivo(arquivo) {
    if (!arquivo) {
        return;
    }

    if (!arquivo.type.startsWith("image/")) {
        await adicionarArquivoTexto(arquivo);
        return;
    }

    if (arquivo.size > MAX_ARQUIVO_MB * 1024 * 1024) {
        mostrarAviso(`A imagem passa de ${MAX_ARQUIVO_MB} MB.`);
        return;
    }

    try {
        const imagem = await carregarImagem(arquivo);

        definirImagemPendente(
            imagem,
            imagem.naturalWidth,
            imagem.naturalHeight
        );
    } catch (erro) {
        console.error("Erro ao abrir imagem:", erro);

        mostrarAviso("Não consegui abrir essa imagem. Tente um arquivo JPG ou PNG.");
    }
}


// ========================================
// CÂMERA
// ========================================

function mensagemErroCamera(erro) {
    switch (erro && erro.name) {
        case "NotAllowedError":
        case "SecurityError":
            return "O acesso à câmera foi negado. Libere a câmera para este site nas configurações do navegador.";

        case "NotFoundError":
        case "OverconstrainedError":
            return "Nenhuma câmera foi encontrada neste dispositivo.";

        case "NotReadableError":
            return "A câmera está sendo usada por outro aplicativo.";

        default:
            return "Não foi possível abrir a câmera.";
    }
}

function pararCamera() {
    if (streamCamera) {
        streamCamera.getTracks().forEach(faixa => faixa.stop());

        streamCamera = null;
    }

    cameraVideo.srcObject = null;
}

async function iniciarCamera() {
    pararCamera();

    cameraErro.textContent = "";
    cameraCapturar.disabled = true;

    try {
        streamCamera = await navigator.mediaDevices.getUserMedia({
            video: {
                facingMode: cameraFrontal ? "user" : "environment",
                width: { ideal: 1920 },
                height: { ideal: 1080 }
            },
            audio: false
        });

        cameraVideo.srcObject = streamCamera;

        cameraVideo.srcObject = streamCamera;
        configurarControlesCamera();

        // Espelha só a prévia da câmera frontal / webcam.
        const config = streamCamera.getVideoTracks()[0].getSettings();

        cameraVideo.classList.toggle(
            "espelhado",
            config.facingMode !== "environment"
        );

        cameraCapturar.disabled = false;
    } catch (erro) {
        console.error("Erro ao abrir a câmera:", erro);

        cameraErro.textContent = mensagemErroCamera(erro);
    }
}

async function abrirCamera() {
    // Fallback para a câmera nativa do celular
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        inputArquivoCamera.click();
        return;
    }

    cameraModal.hidden = false;

    await iniciarCamera();

    cameraCapturar.focus();
}

function fecharCamera() {
    // Fecha o stream: a luz da câmera apaga assim que o painel fecha.
    pararCamera();

    cameraModal.hidden = true;
    cameraErro.textContent = "";

    botaoCamera.focus();
}

function capturarFoto() {
    const largura = cameraVideo.videoWidth;
    const altura = cameraVideo.videoHeight;

    if (!largura || !altura) {
        cameraErro.textContent = "A câmera ainda não está pronta. Tente de novo.";
        return;
    }

        if (!zoomReal && zoomDigital > 1) {
        const sw = largura / zoomDigital;
        const sh = altura / zoomDigital;
        const recorte = document.createElement("canvas");
        recorte.width = Math.round(sw);
        recorte.height = Math.round(sh);
        recorte.getContext("2d").drawImage(
            cameraVideo,
            (largura - sw) / 2, (altura - sh) / 2, sw, sh,
            0, 0, recorte.width, recorte.height
        );
        definirImagemPendente(recorte, recorte.width, recorte.height);
    } else {
        definirImagemPendente(cameraVideo, largura, altura);
    }

    fecharCamera();
}


// ========================================
// ENVIAR MENSAGEM
// ========================================

function definirCarregando(carregando) {
    input.disabled = carregando;
    botao.disabled = carregando;
    botaoAnexar.disabled = carregando;
    botaoCamera.disabled = carregando;

    if (botaoMic) {
        botaoMic.disabled = carregando;
    }
}




function gerarTituloConversa(texto) {
    let titulo = String(texto || "")
        .replace(/\s+/g, " ")
        .trim();

    if (!titulo) {
        return "Conversa com imagem";
    }

    // Remove saudações e pedidos genéricos no início.
    titulo = titulo.replace(
        /^(?:(?:oi|olá|ola|bom dia|boa tarde|boa noite)[,!.\s]*)+/i,
        ""
    );

    titulo = titulo.replace(
        /^(?:me ajude a|me ajuda a|pode me ajudar a|gostaria de|quero|preciso|como posso|como faço para|como fazer para)\s+/i,
        ""
    );

    // Se houver várias linhas ou parágrafos, prioriza o começo.
    titulo = titulo.split(/\n/)[0].trim();

    // Evita usar uma mensagem enorme como título.
    const limite = 42;

    if (titulo.length > limite) {
        titulo = titulo.slice(0, limite).trimEnd();

        // Evita terminar no meio de uma palavra.
        const ultimoEspaco = titulo.lastIndexOf(" ");

        if (ultimoEspaco > 20) {
            titulo = titulo.slice(0, ultimoEspaco);
        }

        titulo += "...";
    }

    return titulo
        ? titulo.charAt(0).toLocaleUpperCase("pt-BR") + titulo.slice(1)
        : "Nova conversa";
}


async function enviarMensagem() {
    const texto = input.value.trim();
    ajustarAlturaInput();

    const imagem = imagemPendente;
    const arquivo = arquivoPendente;                       

    if ((!texto && !imagem && !arquivo) || pendenteId) {   // condição alterada
        return;
    }

    const conversa = conversaAtiva();
    if (!conversa) return;

    if (arquivo && conversa.projetoId) {                   
        mostrarAviso("Em projetos, adicione arquivos pelo editor do projeto (✎).");
        return;
    }

    // Define o título apenas na primeira mensagem da conversa.
    if (
        conversa.mensagens.length === 0 &&
        conversa.titulo === "Nova conversa"
    ) {
        conversa.titulo = gerarTituloConversa(texto || "Conversa com imagem");
        renderizarLista();
        salvarEstado();
    }

    // Registra se esta mensagem foi iniciada pelo microfone.
    // A variável é consumida apenas quando existe uma mensagem válida para enviar.
    const porVoz = vozPendente;
    vozPendente = false;

    // Evita que uma leitura anterior continue durante o envio.
    pararLeitura();

    // Contexto: mensagens anteriores à atual.
    // Imagens antigas não são reenviadas: só o texto delas.
    const historico = conversa.mensagens
        .slice(-MENSAGENS_DE_CONTEXTO)
        .map(m => ({
            role: m.tipo === "usuario" ? "user" : "assistant",
            content: m.texto || "[imagem enviada]"
        }));

    const miniatura = imagem ? imagem.miniatura : null;

    const textoExibido = arquivo ? `📎 ${arquivo.nome}\n${texto}`.trim() : texto;

    registrarMensagem(conversa, "usuario", textoExibido, miniatura);
    desenharMensagem(textoExibido, "usuario", miniatura);

    memoriaCandidataId = null;

    // Limpa campo e anexo
    input.value = "";
    ajustarAlturaInput();
    removerArquivoPendente();
    removerImagemPendente();

    // Desativa controles enquanto processa
    const inicioProcessamentoMs = Date.now();

pendenteId = conversa.id;

definirCarregando(true);
criarIndicador();

iniciarCronometroIndicador(inicioProcessamentoMs);

    let respostaTexto = null;
    let deuErro = false;
    let detalheErro = "";
    let imagemIdResposta = null;   // declare junto de respostaTexto/deuErro
    let arquivoEditado = null;

    try {
        const usarStream = !conversa.projetoId;

        const url = conversa.projetoId
            ? `/projetos/${conversa.projetoId}/perguntar`
            : "/perguntar/stream";

        const corpo = conversa.projetoId
            ? { mensagem: texto, imagem: imagem ? imagem.dataUrl : null }
            : {
                mensagem: texto,
                chat_id: conversa.id,
                historico: historico,
                imagem: imagem ? imagem.dataUrl : null,
                arquivo: arquivo && !arquivo.b64 ? { nome: arquivo.nome, conteudo: arquivo.conteudo } : null,
                arquivo_bin: arquivo && arquivo.b64 ? { nome: arquivo.nome, dados: arquivo.b64 } : null
            };

        const resposta = await apiFetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(corpo)
        });

        if (!resposta.ok) {
    let detalhe = "";
    try {
        const d = (await resposta.json()).detail;
        detalhe = typeof d === "string" ? d : JSON.stringify(d);
    } catch (_) { }
    throw new Error(`HTTP ${resposta.status}: ${detalhe || resposta.statusText}`);
}

        const dados = usarStream
    ? await consumirFluxoSSE(
        resposta,
        evento => registrarAtividadePendente(conversa.id, evento)
    )
    : await resposta.json();

        if (!dados.resposta) {
            throw new Error("A API não retornou uma resposta válida.");
        }

        respostaTexto = dados.resposta;
        imagemIdResposta = dados.imagem_id || null;
        arquivoEditado = dados.arquivo_editado || null;
        memoriaCandidataId = dados.memoria_candidata ? conversa.id : null;

        if (dados.uso) {
            atualizarPainelUso(dados.uso);
            carregarUsoServicos();
        }

        if (dados.aviso) {
            mostrarAviso(dados.aviso, 12000, "info");
        }

    } catch (erro) {
        console.error("Erro ao conversar com a PYXIE:", erro);

        deuErro = true;
        detalheErro = `${erro.name}: ${erro.message}`;
    } finally {
        pendenteId = null;

pararCronometroIndicador();

removerIndicador();

        // Reativa controles
        definirCarregando(false);
    }

    const duracaoProcessamentoMs =
    Date.now() - inicioProcessamentoMs;

    const atividadesResposta =
        atividadesPendentes.get(conversa.id) || [];

    atividadesPendentes.delete(conversa.id);

    // A conversa pode ter sido apagada enquanto esperava.
    const aindaExiste = estado.conversas.includes(conversa);

    // Só desenha se o usuário ainda está olhando para essa conversa.
    const visivel = estado.ativa === conversa.id;

    if (deuErro) {
        // Erros aparecem na tela, mas não entram no histórico.
        if (visivel) {
            desenharMensagem(
            "Desculpe, ocorreu um erro ao tentar falar comigo.\n\n" + detalheErro,
            "pyxie"
        );
        }
        } else if (aindaExiste) {

registrarMensagem(
    conversa,
    "pyxie",
    respostaTexto,
    null,
    imagemIdResposta,
    arquivoEditado,
    atividadesResposta,
    duracaoProcessamentoMs
);

        if (visivel) {
            // Redesenha para habilitar o botão de regeneração na última resposta.
            respostaRecemChegada = true;
            renderizarMensagens();
            respostaRecemChegada = false;
        }
    }

    // Lê automaticamente somente as respostas de mensagens enviadas por voz,
    // desde que a resposta tenha sido recebida e a conversa continue visível.
    if (!deuErro && porVoz && visivel && aindaExiste && respostaTexto) {
        falar(respostaTexto);
    }

    // Volta o foco para o campo
    input.focus();
}


// ========================================
// PAINEL DE USO (GROQ)
// ========================================

const botaoUso = document.getElementById("uso-toggle");
const painelUso = document.getElementById("painel-uso");
const overlayUso = document.getElementById("overlay-uso");

function estaNoCelularUso() {
    return window.matchMedia("(max-width: 800px)").matches;
}

function alternarPainelUso() {
    document.body.classList.toggle(
        estaNoCelularUso() ? "uso-aberta" : "uso-fechada"
    );
}

function fecharPainelUsoNoCelular() {
    document.body.classList.remove("uso-aberta");
}

function formatarNumero(n) {
    if (n === null || n === undefined) return "—";
    return n.toLocaleString("pt-BR");
}

function atualizarBarra(barraEl, restante, limite) {
    if (
        limite === null ||
        limite === undefined ||
        limite === 0 ||
        restante === null
    ) {
        barraEl.style.width = "0%";
        return;
    }

    const pct = Math.max(0, Math.min(100, (restante / limite) * 100));

    barraEl.style.width = pct + "%";

    // Fica amarelo/vermelho quando o uso está baixo.
    barraEl.classList.toggle("barra-atencao", pct <= 25 && pct > 10);
    barraEl.classList.toggle("barra-critica", pct <= 10);
}

// ----- Contagem regressiva do reset de tokens -----

let resetPrazo = null;      // momento (ms) em que os tokens resetam
let resetLimite = null;     // limite total de tokens por minuto
let timerReset = null;

// Converte "28.327s", "1m30.5s", "250ms", "1h2m3s" em segundos.
function paraSegundos(texto) {
    if (!texto || typeof texto !== "string") return null;

    const regex = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
    const fator = { ms: 0.001, s: 1, m: 60, h: 3600 };

    let total = 0;
    let achou = false;
    let r;

    while ((r = regex.exec(texto)) !== null) {
        total += parseFloat(r[1]) * fator[r[2]];
        achou = true;
    }

    return achou ? total : null;
}

function formatarTempo(segundos) {
    const s = Math.ceil(segundos);
    if (s >= 60) {
        return Math.floor(s / 60) + "m" + String(s % 60).padStart(2, "0") + "s";
    }
    return s + "s";
}

function tickReset() {
    const elTexto = document.getElementById("uso-tokens-texto");
    const elBarra = document.getElementById("uso-tokens-barra");
    const elReset = document.getElementById("uso-tokens-reset");

    if (resetPrazo === null || !elReset) return;

    const restante = (resetPrazo - Date.now()) / 1000;

    if (restante <= 0) {
        // Chegou a zero: tokens por minuto totalmente restaurados.
        if (resetLimite) {
            if (elTexto) {
                elTexto.textContent =
                    formatarNumero(resetLimite) + " / " + formatarNumero(resetLimite);
            }
            if (elBarra) atualizarBarra(elBarra, resetLimite, resetLimite);
        }

        elReset.textContent = "tokens restaurados";

        clearInterval(timerReset);
        timerReset = null;
        resetPrazo = null;
        return;
    }

    elReset.textContent = "reseta em " + formatarTempo(restante);
}

function iniciarContagemReset(segundos, limite) {
    resetPrazo = Date.now() + segundos * 1000;
    resetLimite = limite;

    clearInterval(timerReset);
    timerReset = setInterval(tickReset, 250); // 250ms evita "pular" segundos

    tickReset();
}

// ----- Painel de uso: Groq e Gemini -----

// Timer do Gemini (reset diário). Separado do timer do Groq.
let geminiPrazo = null;      // momento (ms) em que o contador diário reinicia
let timerGemini = null;

function pararContagemResetGroq() {
    clearInterval(timerReset);
    timerReset = null;
    resetPrazo = null;
}

function pararContagemResetGemini() {
    clearInterval(timerGemini);
    timerGemini = null;
    geminiPrazo = null;
}

// 27120 s -> "reseta em 7h 32m"; 2400 s -> "reseta em 40m";
// 2600000 s -> "reseta em 30d 2h"
function formatarResetDiario(segundos) {
    if (segundos <= 0) return "contador reiniciado";
    if (segundos < 60) return "reseta em menos de 1m";

    const minutos = Math.ceil(segundos / 60);
    const d = Math.floor(minutos / 1440);
    const h = Math.floor((minutos % 1440) / 60);
    const m = minutos % 60;

    if (d > 0) {
        return "reseta em " + d + "d " + h + "h";
    }
    if (h > 0) {
        return "reseta em " + h + "h " + String(m).padStart(2, "0") + "m";
    }
    return "reseta em " + m + "m";
}

function tickResetGemini() {
    const elReset = document.getElementById("uso-gem-reset");

    if (geminiPrazo === null || !elReset) return;

    const restante = (geminiPrazo - Date.now()) / 1000;

    elReset.textContent = formatarResetDiario(restante);

    if (restante <= 0) {
        pararContagemResetGemini();
    }
}

function iniciarContagemResetGemini(segundos) {
    pararContagemResetGemini();

    geminiPrazo = Date.now() + segundos * 1000;
    timerGemini = setInterval(tickResetGemini, 60000); // minutos: não precisa de mais

    tickResetGemini();
}

function atualizarPainelGemini(uso) {
    const elModelo = document.getElementById("uso-gem-modelo");
    const elPedidosTexto = document.getElementById("uso-gem-pedidos-texto");
    const elPedidosBarra = document.getElementById("uso-gem-pedidos-barra");
    const elReset = document.getElementById("uso-gem-reset");
    const elTokensTexto = document.getElementById("uso-gem-tokens-texto");
    const elTokensFundo = document.getElementById("uso-gem-tokens-fundo");
    const elTokensBarra = document.getElementById("uso-gem-tokens-barra");

    if (elModelo) elModelo.textContent = uso.modelo || "—";

    // Pedidos: com limite mostra "usados / limite" e a barra do que resta;
    // sem limite mostra só o número usado e esconde a barra.
    const temLimitePedidos = Number.isFinite(uso.pedidos_limite) && uso.pedidos_limite > 0;
    const fundoPedidos = elPedidosBarra ? elPedidosBarra.parentElement : null;

    if (elPedidosTexto) {
        elPedidosTexto.textContent = temLimitePedidos
            ? formatarNumero(uso.pedidos_usados) + " / " + formatarNumero(uso.pedidos_limite)
            : formatarNumero(uso.pedidos_usados);
    }

    if (fundoPedidos) fundoPedidos.hidden = !temLimitePedidos;

    if (elPedidosBarra && temLimitePedidos) {
        atualizarBarra(
            elPedidosBarra,
            uso.pedidos_restantes,
            uso.pedidos_limite
        );
    }

    // Tokens: sempre o número usado; a barra só existe com limite configurado.
    if (elTokensTexto) {
        elTokensTexto.textContent = formatarNumero(uso.tokens_usados);
    }

    const temLimiteTokens = Number.isFinite(uso.tokens_limite) && uso.tokens_limite > 0;

    if (elTokensFundo) elTokensFundo.hidden = !temLimiteTokens;

    if (elTokensBarra && temLimiteTokens) {
        atualizarBarra(
            elTokensBarra,
            uso.tokens_restantes,
            uso.tokens_limite
        );
    }

    // Reset diário.
    if (Number.isFinite(uso.reset_s)) {
        iniciarContagemResetGemini(uso.reset_s);
    } else {
        pararContagemResetGemini();
        if (elReset) elReset.textContent = "";
    }
}

function atualizarPainelGroq(uso) {
    const elModelo = document.getElementById("uso-modelo");
    const elTokensTexto = document.getElementById("uso-tokens-texto");
    const elTokensBarra = document.getElementById("uso-tokens-barra");
    const elTokensReset = document.getElementById("uso-tokens-reset");
    const elPedidosTexto = document.getElementById("uso-pedidos-texto");
    const elPedidosBarra = document.getElementById("uso-pedidos-barra");

    if (elModelo) elModelo.textContent = uso.modelo;

    if (elTokensTexto) {
        elTokensTexto.textContent =
            formatarNumero(uso.tokens_restantes) +
            " / " +
            formatarNumero(uso.tokens_limite);
    }

    if (elTokensBarra) {
        atualizarBarra(
            elTokensBarra,
            uso.tokens_restantes,
            uso.tokens_limite
        );
    }

    const segReset = paraSegundos(uso.tokens_reset);

    if (segReset !== null) {
        const restante = Math.max(0, segReset - (uso.idade_s || 0));
        iniciarContagemReset(restante, uso.tokens_limite);
    } else if (elTokensReset) {
        elTokensReset.textContent = "";
    }

    if (elPedidosTexto) {
        elPedidosTexto.textContent =
            formatarNumero(uso.requests_restantes) +
            " / " +
            formatarNumero(uso.requests_limite);
    }

    if (elPedidosBarra) {
        atualizarBarra(
            elPedidosBarra,
            uso.requests_restantes,
            uso.requests_limite
        );
    }

    const elTokDiaTexto = document.getElementById("uso-tokdia-texto");
    const elTokDiaFundo = document.getElementById("uso-tokdia-fundo");
    const elTokDiaBarra = document.getElementById("uso-tokdia-barra");

    const temLimiteDia =
        Number.isFinite(uso.tokens_dia_limite) && uso.tokens_dia_limite > 0;

    if (elTokDiaTexto) {
        elTokDiaTexto.textContent = temLimiteDia
            ? formatarNumero(uso.tokens_dia_usados) + " / " +
              formatarNumero(uso.tokens_dia_limite)
            : formatarNumero(uso.tokens_dia_usados);
    }

    if (elTokDiaFundo) elTokDiaFundo.hidden = !temLimiteDia;

    if (elTokDiaBarra && temLimiteDia) {
        atualizarBarra(
            elTokDiaBarra,
            uso.tokens_dia_restantes,
            uso.tokens_dia_limite
        );
    }
}

function atualizarPainelUso(uso) {
    if (!uso || !painelUso) return;

    const elVazio = document.getElementById("uso-vazio");
    const elConteudo = document.getElementById("uso-conteudo");
    const elGrupoGroq = document.getElementById("uso-groq");
    const elGrupoGemini = document.getElementById("uso-gemini");

    const ehGemini = uso.provedor === "gemini";

    // O Groq só tem dados depois da primeira chamada; o Gemini sempre tem
    // (o contador local começa em zero).
    if (!ehGemini && !uso.modelo) {
        pararContagemResetGroq();
        pararContagemResetGemini();

        // Sem dados do Groq ainda: mostra só os serviços externos.
        if (elVazio) elVazio.hidden = true;
        if (elConteudo) elConteudo.hidden = false;
        if (elGrupoGroq) elGrupoGroq.hidden = true;
        if (elGrupoGemini) elGrupoGemini.hidden = true;
        return;
    }

    if (elVazio) elVazio.hidden = true;
    if (elConteudo) elConteudo.hidden = false;

    if (elGrupoGroq) elGrupoGroq.hidden = ehGemini;
    if (elGrupoGemini) elGrupoGemini.hidden = !ehGemini;

    // Só um timer vivo por vez: o do grupo que está escondido para.
    if (ehGemini) {
        pararContagemResetGroq();
        atualizarPainelGemini(uso);
    } else {
        pararContagemResetGemini();
        atualizarPainelGroq(uso);
        if (uso.gemini_uso) {
            if (elGrupoGemini) elGrupoGemini.hidden = false;
            atualizarPainelGemini(uso.gemini_uso);
        }
    }
}

async function carregarUsoInicial() {
    try {
        const resposta = await apiFetch("/uso");

        if (!resposta.ok) return;

        const dados = await resposta.json();

        atualizarPainelUso(dados);
        carregarUsoServicos();

    } catch (erro) {
        console.warn("Não foi possível carregar o uso inicial:", erro);
    }
}

if (botaoUso) {
    botaoUso.addEventListener("click", alternarPainelUso);
}

const botaoUsoFechar = document.getElementById("uso-fechar");

if (botaoUsoFechar) {
    botaoUsoFechar.addEventListener("click", alternarPainelUso);
}

if (overlayUso) {
    overlayUso.addEventListener("click", fecharPainelUsoNoCelular);
}

// ----- Serviços externos: Tavily, Firecrawl, Cloudflare -----

function preencherServico(prefixo, dados, rotuloUnidade) {
    const elTexto = document.getElementById(`uso-${prefixo}-texto`);
    const elBarra = document.getElementById(`uso-${prefixo}-barra`);

    if (!dados || !elTexto) return;

    const temLimite = Number.isFinite(dados.limite) && dados.limite > 0;

    // Com limite: "usadas / limite" e barra do que resta.
    // Sem limite: só o número usado, e a barra fica vazia.
    elTexto.textContent = temLimite
        ? formatarNumero(dados.usadas) + " / " + formatarNumero(dados.limite)
        : formatarNumero(dados.usadas) + " " + rotuloUnidade;

    if (elBarra) {
        const fundo = elBarra.parentElement;
        if (fundo) fundo.hidden = !temLimite;

        if (temLimite) {
            atualizarBarra(elBarra, dados.restantes, dados.limite);
        }
    }
}

function atualizarServicos(todos) {
    if (!todos) return;

    preencherServico("tav", todos.tavily, "créditos");
    preencherServico("fc", todos.firecrawl, "créditos");
    preencherServico("cf", todos.cloudflare, "neurônios");
    preencherServico("gl", todos.gemini_live, "tokens");

    const elGlReset = document.getElementById("uso-gl-reset");
    if (elGlReset && todos.gemini_live) {
        elGlReset.textContent = Number.isFinite(todos.gemini_live.reset_s)
            ? formatarResetDiario(todos.gemini_live.reset_s)
            : "";
    }

    const elTavReset = document.getElementById("uso-tav-reset");
    if (elTavReset && todos.tavily) {
        elTavReset.textContent = Number.isFinite(todos.tavily.reset_s)
            ? formatarResetDiario(todos.tavily.reset_s)
            : "";
    }

    const elFcReset = document.getElementById("uso-fc-reset");
    if (elFcReset && todos.firecrawl) {
        elFcReset.textContent = Number.isFinite(todos.firecrawl.reset_s)
            ? formatarResetDiario(todos.firecrawl.reset_s)
            : "";
    }

    // Imagens: o que importa é quantas foram geradas, não os neurônios.
    const cf = todos.cloudflare;
    const elCfTexto = document.getElementById("uso-cf-texto");
    const elCfLegenda = document.getElementById("uso-cf-legenda");

    if (cf && elCfTexto) {
        elCfTexto.textContent = formatarNumero(cf.pedidos) + " geradas";
    }

    if (cf && elCfLegenda) {
        const partes = [];

        if (cf.usadas > 0) {
            partes.push(formatarNumero(cf.usadas) + " neurônios (estimado)");
        }

        if (Number.isFinite(cf.reset_s)) {
            partes.push(formatarResetDiario(cf.reset_s));
        }

        elCfLegenda.textContent = partes.join(" · ");
    }
}

async function carregarUsoServicos() {
    try {
        const resposta = await apiFetch("/uso/servicos");

        if (!resposta.ok) return;

        atualizarServicos(await resposta.json());
    } catch (erro) {
        console.warn("Não foi possível carregar o uso dos serviços:", erro);
    }
}


// ========================================
// LEITURA EM VOZ ALTA
// ========================================

let textoFalando = null;   // texto que está sendo lido agora
let leituraId = 0;         // invalida callbacks de leituras antigas

// Tira o que não faz sentido ser falado (código, Markdown, links e emojis).
function limparParaFala(texto) {
    return String(texto || "")
        .replace(/```[\s\S]*?```/g, " trecho de código. ")
        .replace(/`([^`]*)`/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/https?:\/\/\S+/g, "link")
        .replace(/[*#>~]+/g, "")
        .replace(/\p{Extended_Pictographic}/gu, "")
        .replace(/\s+/g, " ")
        .trim();
}

// O Chrome pode interromper falas longas, então dividimos o texto em partes.
function dividirParaFala(texto, maximo = 180) {
    const frases = texto.split(/(?<=[.!?:;])\s+/);
    const partes = [];
    let atual = "";

    for (const frase of frases) {
        if (atual && (atual + " " + frase).length > maximo) {
            partes.push(atual);
            atual = frase;
        } else {
            atual = atual ? atual + " " + frase : frase;
        }
    }

    if (atual) {
        partes.push(atual);
    }

    return partes;
}

function escolherVoz() {
    const vozes = speechSynthesis.getVoices();

    return (
        vozes.find(v => v.lang === "pt-BR") ||
        vozes.find(v => v.lang && v.lang.toLowerCase().startsWith("pt")) ||
        null
    );
}

function atualizarBotoesOuvir() {
    document.querySelectorAll(".botao-ouvir").forEach(b => {
        const falandoEste =
            textoFalando !== null && b._texto === textoFalando;

        b.classList.toggle("falando", falandoEste);

        const descricao = falandoEste
            ? "Parar leitura"
            : "Ouvir resposta";

        b.title = descricao;
        b.setAttribute("aria-label", descricao);
    });
}

function pararLeitura() {
    leituraId++;
    textoFalando = null;

    if ("speechSynthesis" in window) {
        speechSynthesis.cancel();
    }

    atualizarBotoesOuvir();
}

function falar(texto) {
    if (!("speechSynthesis" in window)) {
        mostrarAviso("Este navegador não suporta leitura em voz alta.");
        return;
    }

    pararLeitura();

    const limpo = limparParaFala(texto);

    if (!limpo) {
        return;
    }

    const meuId = ++leituraId;
    const voz = escolherVoz();
    const partes = dividirParaFala(limpo);

    textoFalando = String(texto ?? "");

    partes.forEach((parte, i) => {
        const fala = new SpeechSynthesisUtterance(parte);

        fala.lang = "pt-BR";
        fala.rate = 1;

        if (voz) {
            fala.voice = voz;
        }

        if (i === partes.length - 1) {
            const terminou = () => {
                if (leituraId === meuId) {
                    textoFalando = null;
                    atualizarBotoesOuvir();
                }
            };

            fala.onend = terminou;
            fala.onerror = terminou;
        }

        speechSynthesis.speak(fala);
    });

    atualizarBotoesOuvir();
}

// Algumas vezes a lista de vozes só carrega depois.
if ("speechSynthesis" in window) {
    speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices();
}


// ========================================
// MICROFONE (VOZ PARA TEXTO)
// ========================================

const ReconhecimentoVoz =
    window.SpeechRecognition || window.webkitSpeechRecognition;

let reconhecimento = null;
let gravando = false;
let vozPendente = false;      // a próxima mensagem enviada veio do microfone
let erroDeVoz = false;

function mensagemErroVoz(codigo) {
    switch (codigo) {
        case "not-allowed":
        case "service-not-allowed":
            return "O acesso ao microfone foi negado. Libere o microfone para este site nas configurações do navegador.";

        case "no-speech":
            return "Não ouvi nada. Tente falar de novo.";

        case "audio-capture":
            return "Nenhum microfone foi encontrado.";

        case "network":
            return "O reconhecimento de voz precisa de internet.";

        default:
            return "Não foi possível usar o microfone.";
    }
}

function atualizarBotaoMic() {
    if (!botaoMic) {
        return;
    }

    botaoMic.classList.toggle("gravando", gravando);

    const descricao = gravando
        ? "Parar e enviar"
        : "Falar com a PYXIE";

    botaoMic.title = descricao;
    botaoMic.setAttribute("aria-label", descricao);
}

function iniciarMicrofone() {
    if (!ReconhecimentoVoz) {
        mostrarAviso("Este navegador não suporta reconhecimento de voz.");
        return;
    }

    // Evita que a PYXIE "se ouça" falando.
    pararLeitura();

    erroDeVoz = false;

    const rec = new ReconhecimentoVoz();

    rec.lang = "pt-BR";
    rec.interimResults = true;   // mostra o texto enquanto você fala
    rec.continuous = false;      // para sozinho quando você faz uma pausa
    rec.maxAlternatives = 1;

    let textoFinal = "";

    rec.onstart = () => {
        gravando = true;
        input.value = "";
        input.placeholder = "Ouvindo...";
        atualizarBotaoMic();
    };

    rec.onresult = (event) => {
        let parcial = "";

        for (let i = event.resultIndex; i < event.results.length; i++) {
            const trecho = event.results[i][0].transcript;

            if (event.results[i].isFinal) {
                textoFinal += trecho;
            } else {
                parcial += trecho;
            }
        }

        input.value = (textoFinal + parcial).trim();
    };

    rec.onerror = (event) => {
        // "aborted" acontece quando paramos de propósito.
        if (event.error === "aborted") {
            return;
        }

        erroDeVoz = true;
        mostrarAviso(mensagemErroVoz(event.error));
    };

    rec.onend = () => {
        gravando = false;
        reconhecimento = null;

        input.placeholder = imagemPendente
            ? PLACEHOLDER_COM_IMAGEM
            : PLACEHOLDER_PADRAO;

        atualizarBotaoMic();

        const falado = (textoFinal || input.value).trim();

        if (!erroDeVoz && falado) {
            input.value = falado;
            vozPendente = true;
            enviarMensagem();
        }
    };

    reconhecimento = rec;

    try {
        rec.start();
    } catch (erro) {
        console.error("Erro ao iniciar o microfone:", erro);

        reconhecimento = null;
        gravando = false;

        atualizarBotaoMic();

        input.placeholder = imagemPendente
            ? PLACEHOLDER_COM_IMAGEM
            : PLACEHOLDER_PADRAO;

        mostrarAviso("Não foi possível iniciar o microfone.");
    }
}

function alternarMicrofone() {
    if (gravando && reconhecimento) {
        reconhecimento.stop();   // finaliza e envia o que foi dito
        return;
    }

    iniciarMicrofone();
}

if (botaoMic) {
    if (!ReconhecimentoVoz) {
        // Firefox, por exemplo, não suporta reconhecimento de voz em todas as versões.
        botaoMic.hidden = true;
    } else {
        botaoMic.addEventListener("click", alternarMicrofone);
    }
}

function ajustarAlturaInput() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 200) + "px";
}

input.addEventListener("input", ajustarAlturaInput);

// ========================================
// EVENTOS
// ========================================

botao.addEventListener("click", enviarMensagem);

input.addEventListener("keydown", function (event) {
    // Enter envia
    if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();

        enviarMensagem();
    }
});

// Colar imagem (Ctrl+V / Cmd+V) no campo de texto
input.addEventListener("paste", function (event) {
    const itens = Array.from(
        (event.clipboardData && event.clipboardData.items) || []
    );

    const item = itens.find(i => i.type.startsWith("image/"));

    if (item) {
        event.preventDefault();

        adicionarArquivo(item.getAsFile());
    }
});

// Arrastar e soltar uma imagem na tela
containerChat.addEventListener("dragover", function (event) {
    event.preventDefault();

    containerChat.classList.add("arrastando");
});

containerChat.addEventListener("dragleave", function (event) {
    if (!event.relatedTarget || !containerChat.contains(event.relatedTarget)) {
        containerChat.classList.remove("arrastando");
    }
});

containerChat.addEventListener("drop", function (event) {
    event.preventDefault();

    containerChat.classList.remove("arrastando");

    if (pendenteId) {
        return;
    }

    const arquivo = event.dataTransfer && event.dataTransfer.files[0];

    adicionarArquivo(arquivo);
});

botaoAnexar.addEventListener("click", () => inputArquivo.click());

botaoCamera.addEventListener("click", abrirCamera);

function aoEscolherArquivo(event) {
    const arquivo = event.target.files[0];

    // Limpa para permitir escolher o mesmo arquivo de novo
    event.target.value = "";

    adicionarArquivo(arquivo);
}

inputArquivo.addEventListener("change", aoEscolherArquivo);
inputArquivoCamera.addEventListener("change", aoEscolherArquivo);

previaRemover.addEventListener("click", removerImagemPendente);

cameraCancelar.addEventListener("click", fecharCamera);
cameraCapturar.addEventListener("click", capturarFoto);

cameraVirar.addEventListener("click", () => {
    cameraFrontal = !cameraFrontal;

    iniciarCamera();
});

document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !cameraModal.hidden) {
        fecharCamera();
    }
});

// Por privacidade, a câmera não fica ligada com a aba em segundo plano.
document.addEventListener("visibilitychange", function () {
    if (document.hidden && !cameraModal.hidden) {
        fecharCamera();
    }
});

botaoNova.addEventListener("click", () => {
    novaConversa();
    fecharSidebarNoCelular();
});

botaoLimpar.addEventListener("click", () => {
    if (!confirm("Apagar todo o histórico de conversas deste navegador?")) {
        return;
    }

    estado.conversas.forEach(c =>
        apiFetch(`/chat/${encodeURIComponent(c.id)}`, {
            method: "DELETE"
        }).catch(() => { })
    );

    estado = {
        conversas: [],
        ativa: null
    };

    novaConversa();
    fecharSidebarNoCelular();
});

botaoMenu.addEventListener("click", alternarSidebar);

overlay.addEventListener("click", fecharSidebarNoCelular);

// ========================================
// SELETOR DE MODO (GROQ / GEMINI / AUTO)
// ========================================

const botoesModo = document.querySelectorAll(".modo-btn");
const elModoDescricao = document.getElementById("modo-descricao");

const DESCRICAO_MODO = {
    groq: "Groq: usa a memória fixa da PYXIE.",
    gemini:
        "Gemini: não recebe a memória fixa, mas recebe o histórico da conversa. " +
        "Evite assuntos pessoais.",
        auto:
        "Auto: usa o Groq; pedidos muito grandes (arquivos e códigos extensos) vão ao Gemini."
};

let modoAtual = null;
let trocandoModo = false;

function marcarModo(modo) {
    modoAtual = modo;

    botoesModo.forEach(b => {
        const ativo = b.dataset.modo === modo;

        b.setAttribute("aria-checked", ativo ? "true" : "false");
        b.tabIndex = ativo ? 0 : -1;
    });

    if (elModoDescricao) {
        elModoDescricao.textContent = DESCRICAO_MODO[modo] || "";
    }
}

async function carregarModo() {
    try {
        const resposta = await apiFetch("/modo");

        if (!resposta.ok) return;

        const dados = await resposta.json();

        if (dados && dados.modo) {
            marcarModo(dados.modo);
        }
    } catch (erro) {
        console.warn("Não foi possível carregar o modo:", erro);
    }
}

async function trocarModo(novo) {
    if (trocandoModo || novo === modoAtual) return;

    const anterior = modoAtual;

    trocandoModo = true;
    botoesModo.forEach(b => { b.disabled = true; });

    // Mostra a escolha já, e desfaz se o servidor recusar.
    marcarModo(novo);

    try {
        const resposta = await apiFetch("/modo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ modo: novo })
        });

        if (!resposta.ok) {
            throw new Error(`Erro HTTP: ${resposta.status}`);
        }

        const dados = await resposta.json();

        marcarModo(dados.modo);

        // O painel passa a mostrar o uso do provedor escolhido.
        await carregarUsoInicial();
    } catch (erro) {
        console.error("Erro ao trocar o modo:", erro);

        if (anterior) {
            marcarModo(anterior);
        }

        mostrarAviso("Não consegui trocar o modo. Tente de novo.");
    } finally {
        trocandoModo = false;
        botoesModo.forEach(b => { b.disabled = false; });
    }
}

botoesModo.forEach(b => {
    b.addEventListener("click", () => trocarModo(b.dataset.modo));
});


// ========================================
// INICIALIZAÇÃO
// ========================================

carregarEstado();

ordenarConversas();

if (conversaAtiva()) {
    abrirConversa(estado.ativa);
} else if (estado.conversas.length > 0) {
    abrirConversa(estado.conversas[0].id);
} else {
    novaConversa();
}

// No celular o histórico começa fechado.
fecharSidebarNoCelular();

// Mostra alguma coisa no painel de uso antes da primeira mensagem.
carregarUsoInicial();

// Marca no seletor o modo que o servidor está usando.
carregarModo();

// Carrega os projetos salvos no PostgreSQL.
carregarProjetos();


/* ========================================
   PYXIE 4.3 — COMPORTAMENTO DO MENU RÁPIDO
======================================== */

(() => {
    const botaoMenu = document.getElementById("menu-rapido-toggle");
    const menuRapido = document.getElementById("menu-rapido");
    const containerMenu = document.querySelector(".menu-rapido-container");

    if (!botaoMenu || !menuRapido || !containerMenu) {
        return;
    }

    const opcoesMenu = menuRapido.querySelectorAll(".menu-rapido-item");

    function definirMenuAberto(aberto) {
        menuRapido.hidden = !aberto;
        botaoMenu.setAttribute("aria-expanded", String(aberto));

        botaoMenu.setAttribute(
            "aria-label",
            aberto ? "Fechar menu rápido" : "Abrir menu rápido"
        );
    }

    function alternarMenu() {
        definirMenuAberto(menuRapido.hidden);
    }

    // Abre ou fecha pelo emblema da Fairy Tail.
    botaoMenu.addEventListener("click", alternarMenu);

    // Fecha ao clicar fora do menu e do botão.
    document.addEventListener("click", (evento) => {
        if (
            !menuRapido.hidden &&
            !containerMenu.contains(evento.target)
        ) {
            definirMenuAberto(false);
        }
    });

    // Fecha com Escape e devolve o foco ao botão.
    document.addEventListener("keydown", (evento) => {
        if (evento.key === "Escape" && !menuRapido.hidden) {
            definirMenuAberto(false);
            botaoMenu.focus();
        }
    });

    // Fecha após selecionar Arquivos, Câmera ou Voz.
    // Os onclick existentes dessas opções são preservados.
    opcoesMenu.forEach((opcao) => {
        opcao.addEventListener("click", () => {
            definirMenuAberto(false);
        });
    });

    // Mantém o estado inicial sincronizado com o HTML.
    definirMenuAberto(!menuRapido.hidden);
})();

// ========================================
// MODO CONVERSA (GEMINI LIVE)
// ========================================

const botaoVoz = document.getElementById("menu-rapido-voz");
const vozOverlay = document.getElementById("voz-overlay");
const vozStatus = document.getElementById("voz-status");
const vozLegendaVoce = document.getElementById("voz-legenda-voce");
const vozLegendaPyxie = document.getElementById("voz-legenda-pyxie");
const vozEncerrar = document.getElementById("voz-encerrar");
const vozResultados = document.getElementById("voz-resultados");
const vozResultadosLista = document.getElementById("voz-resultados-lista");
const vozResultadosFechar = document.getElementById("voz-resultados-fechar");

const vozAbas = document.getElementById("voz-abas");
const vozBotaoMudo = document.getElementById("voz-mudo");

const vozBotaoAlternar = document.getElementById("voz-alternar");

let vozPainel = "live";
let vozMudoPorVoz = false;
let vozRecRetomar = null;
let vozEncerrando = false;
let vozTimerEncerrar = null;

const VOZ_MAX_TELAS = 8;          // igual a MAX_TELAS no servidor
const vozTelas = new Map();       // numero -> { aba, cartao, urls }
let vozTelaAtiva = null;
let vozMudo = false;
let vozNovaSessao = true;

const VOZ_TAXA_SAIDA = 24000;
const VOZ_MAX_TENTATIVAS = 3;

let vozAtiva = false;
let vozWs = null;
let vozPronta = false;
let vozJaConectou = false;
let vozChatId = null;
let vozTentativas = 0;
let vozTimerReconexao = null;
let vozTurnoFechado = false;

let vozStream = null;
let vozCtxEntrada = null;
let vozFonte = null;
let vozNo = null;

let vozCtxSaida = null;
let vozProximo = 0;
let vozFontes = [];

function definirStatusVoz(texto) {
    if (vozMudo && texto === "Ouvindo...") {
        vozStatus.textContent = vozMudoPorVoz
            ? "Silenciada · diga “pyxie, volta”"
            : "Microfone silenciado";
        return;
    }
    vozStatus.textContent = texto;
}

function limparLegendasVoz() {
    vozLegendaVoce.textContent = "";
    vozLegendaPyxie.textContent = "";
    vozTurnoFechado = false;
}

function mensagemErroMicrofone(erro) {
    switch (erro && erro.name) {
        case "NotAllowedError":
        case "SecurityError":
            return "O acesso ao microfone foi negado. Libere o microfone para este site nas configurações do navegador.";

        case "NotFoundError":
            return "Nenhum microfone foi encontrado.";

        case "NotReadableError":
            return "O microfone está sendo usado por outro aplicativo.";

        default:
            return "Não foi possível iniciar o modo conversa.";
    }
}

// ----- Reprodução (PCM16 24 kHz vindo do servidor) -----

function pararReproducaoVoz() {
    vozFontes.forEach(f => {
        try { f.stop(); } catch (_) { }
    });

    vozFontes = [];
    vozProximo = 0;
}

function tocarPcmVoz(arrayBuffer) {
    if (!vozCtxSaida) {
        return;
    }

    const amostras = arrayBuffer.byteLength >> 1;

    if (!amostras) {
        return;
    }

    const pcm = new Int16Array(arrayBuffer, 0, amostras);
    const audio = vozCtxSaida.createBuffer(1, amostras, VOZ_TAXA_SAIDA);
    const canal = audio.getChannelData(0);

    for (let i = 0; i < amostras; i++) {
        canal[i] = pcm[i] / 32768;
    }

    const fonte = vozCtxSaida.createBufferSource();
    fonte.buffer = audio;
    fonte.connect(vozCtxSaida.destination);

    // Se a fila esvaziou, recomeça com uma folga pequena (evita estalos).
    const agora = vozCtxSaida.currentTime;

    if (vozProximo < agora + 0.03) {
        vozProximo = agora + 0.06;
    }

    fonte.start(vozProximo);
    vozProximo += audio.duration;

    vozFontes.push(fonte);

    fonte.onended = () => {
        vozFontes = vozFontes.filter(f => f !== fonte);
    };
}

// Três bipes curtos, tocados direto no contexto de saída.
function tocarBipeVoz() {
    if (!vozCtxSaida) {
        return;
    }

    const inicio = vozCtxSaida.currentTime;

    for (let i = 0; i < 3; i++) {
        const t = inicio + i * 0.25;
        const osc = vozCtxSaida.createOscillator();
        const ganho = vozCtxSaida.createGain();

        osc.type = "sine";
        osc.frequency.value = 880;

        ganho.gain.setValueAtTime(0.0001, t);
        ganho.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
        ganho.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);

        osc.connect(ganho);
        ganho.connect(vozCtxSaida.destination);

        osc.start(t);
        osc.stop(t + 0.2);
    }
}


// ----- WebSocket -----

// ----- Painel de resultados dentro do modo conversa -----

function mostrarPainelVoz() {
    if (vozTelas.size) vozResultados.hidden = false;
}

function esconderPainelVoz() {
    vozResultados.hidden = true;
}

function selecionarTelaVoz(n) {
    if (!vozTelas.has(n)) return false;

    vozTelas.forEach((t, k) => {
        const ativa = k === n;
        t.cartao.hidden = !ativa;
        t.aba.classList.toggle("ativa", ativa);
        t.aba.setAttribute("aria-selected", String(ativa));
    });

    vozTelaAtiva = n;
    mostrarPainelVoz();
    vozResultadosLista.scrollTop = 0;
    return true;
}

function removerTelaVoz(n) {
    const t = vozTelas.get(n);
    if (!t) return;

    t.aba.remove();
    t.cartao.remove();
    t.urls.forEach(u => URL.revokeObjectURL(u));
    vozTelas.delete(n);
    if (n === VOZ_TELA_CODIGO) vozConsoleAtual = null;

    if (!vozTelas.size) {
        vozTelaAtiva = null;
        esconderPainelVoz();
    } else if (vozTelaAtiva === n) {
        selecionarTelaVoz([...vozTelas.keys()].pop());
    }
}

function limparResultadosVoz() {
    [...vozTelas.keys()].forEach(removerTelaVoz);
    vozTelaAtiva = null;
    vozResultados.hidden = true;
}

function mostrarResultadoNoOverlay(msg) {
    if (!msg.texto && !msg.imagem_id) {
        return;
    }

    const n = Number.isInteger(msg.tela)
        ? msg.tela
        : Math.max(0, ...vozTelas.keys()) + 1;

    if (vozTelas.has(n)) removerTelaVoz(n);

    const aba = document.createElement("button");
    aba.type = "button";
    aba.className = "voz-aba";
    aba.setAttribute("role", "tab");
    aba.textContent = "Tela " + n;
    aba.title = msg.pedido || "Tela " + n;
    aba.addEventListener("click", () => selecionarTelaVoz(n));

    const cartao = document.createElement("article");
    cartao.className = "voz-resultado";
    cartao.hidden = true;

    if (msg.pedido) {
        const pedido = document.createElement("div");
        pedido.className = "voz-resultado-pedido";
        pedido.textContent = msg.pedido;
        cartao.appendChild(pedido);
    }

    const corpo = document.createElement("div");
    corpo.className = "message pyxie-message";

    const conteudo = document.createElement("div");
    conteudo.className = "conteudo-resposta";

    const urls = [];

    if (msg.imagem_id) {
        const figura = document.createElement("img");
        figura.className = "imagem-gerada";
        figura.alt = "Imagem gerada pela PYXIE";

        apiFetch(`/imagens/${encodeURIComponent(msg.imagem_id)}`)
            .then(r => {
                if (!r.ok) throw new Error(r.status);
                return r.blob();
            })
            .then(blob => {
                if (!vozTelas.has(n)) return;   // a tela foi fechada antes de carregar
                const url = URL.createObjectURL(blob);
                urls.push(url);
                figura.src = url;
            })
            .catch(() => figura.remove());

        conteudo.appendChild(figura);
    }

    renderizarTextoComCodigo(msg.texto || "", conteudo);

    corpo.appendChild(conteudo);
    cartao.appendChild(corpo);

    vozTelas.set(n, { aba, cartao, urls });
    vozAbas.appendChild(aba);
    vozResultadosLista.appendChild(cartao);

    while (vozTelas.size > VOZ_MAX_TELAS) {
        const antiga = [...vozTelas.keys()].find(k => k !== VOZ_TELA_CODIGO);
        if (antiga === undefined) break;
        removerTelaVoz(antiga);
    }

    selecionarTelaVoz(n);
}

if (vozResultadosFechar) {
    vozResultadosFechar.addEventListener("click", esconderPainelVoz);
}

async function executarCodigoDaLive(msg) {
    const painel = vozTelas.has(VOZ_TELA_CODIGO) ? vozConsoleAtual : null;
    let r;

    if (painel) {
        definirPainelVoz("live");
        selecionarTelaVoz(VOZ_TELA_CODIGO);
        r = await PyxieRunner.executarComConsole(
            painel, msg.linguagem, msg.conteudo, msg.entrada || ""
        );
    } else {
        try {
            r = await PyxieRunner.executar(msg.linguagem, msg.conteudo, { stdin: msg.entrada || "" });
        } catch (e) {
            r = { ok: false, stdout: "", stderr: String((e && e.message) || e), motor: "erro" };
        }
    }

    if (vozWs && vozWs.readyState === WebSocket.OPEN) {
        vozWs.send(JSON.stringify({
            acao: "resultado_execucao", id: msg.id, resultado: r
        }));
    }
}

function mostrarCodigoNoOverlay(msg) {
    if (!msg || typeof msg.conteudo !== "string") return;

    if (vozTelas.has(VOZ_TELA_CODIGO)) removerTelaVoz(VOZ_TELA_CODIGO);

    const temPrevia = !!msg.previa;
    let modo = temPrevia ? vozCodigoModo : "codigo";

    const aba = document.createElement("button");
    aba.type = "button";
    aba.className = "voz-aba";
    aba.setAttribute("role", "tab");
    aba.textContent = "Código";
    aba.title = (msg.nome || "Código") + " · v" + msg.versao;
    aba.addEventListener("click", () => selecionarTelaVoz(VOZ_TELA_CODIGO));

    const cartao = document.createElement("article");
    cartao.className = "voz-resultado voz-codigo";
    cartao.hidden = true;

    // Barra: nome, versão e botões
    const barra = document.createElement("div");
    barra.className = "voz-codigo-barra";

    const titulo = document.createElement("span");
    titulo.className = "voz-codigo-titulo";
    titulo.textContent = (msg.nome || "Código") + " · v" + msg.versao + "/" + msg.total;
    barra.appendChild(titulo);

    const criarBotao = (rotulo) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "voz-codigo-btn";
        b.textContent = rotulo;
        barra.appendChild(b);
        return b;
    };

    const btnPrevia = temPrevia ? criarBotao("Prévia") : null;
    const btnCodigo = temPrevia ? criarBotao("Código") : null;
    const btnCopiar = criarBotao("Copiar");
    const btnBaixar = criarBotao("Baixar");
    const podeExecutar = window.PyxieRunner && PyxieRunner.suportada(msg.linguagem);
    const btnExecutar = podeExecutar ? criarBotao("▶ Executar") : null;
    const consolePainel = PyxieRunner.criarConsole({ oculto: true });

    // Prévia isolada: sem allow-same-origin, o código não alcança o token.
    let iframe = null;
    if (temPrevia) {
        iframe = document.createElement("iframe");
        iframe.className = "voz-codigo-previa";
        iframe.setAttribute("sandbox", "allow-scripts");
        iframe.setAttribute("referrerpolicy", "no-referrer");
        iframe.title = "Prévia do código";
        iframe.srcdoc = montarSrcdocPrevia(msg.conteudo);
    }

        const bloco = criarBlocoCodigo(msg.conteudo, msg.linguagem, { executar: false });

    if (window.hljs) {
        try {
            const code = bloco.querySelector("code");
            if (code) window.hljs.highlightElement(code);
        } catch (_) { }
    }

    function aplicarModo(novo) {
        modo = novo;
        if (temPrevia) vozCodigoModo = novo;

        if (iframe) iframe.hidden = modo !== "previa";
        bloco.hidden = modo !== "codigo";

        if (btnPrevia) btnPrevia.setAttribute("aria-pressed", String(modo === "previa"));
        if (btnCodigo) btnCodigo.setAttribute("aria-pressed", String(modo === "codigo"));
    }

    if (btnPrevia) btnPrevia.addEventListener("click", () => aplicarModo("previa"));
    if (btnCodigo) btnCodigo.addEventListener("click", () => aplicarModo("codigo"));

    btnCopiar.addEventListener("click", async () => {
        try {
            await copiarTexto(msg.conteudo);
            mostrarAviso("Código copiado!", 3000, "info");
        } catch (_) {
            mostrarAviso("Não foi possível copiar o código.");
        }
    });

    btnBaixar.addEventListener("click", () => {
        const slug = normalizarFala(msg.nome).replace(/ /g, "-").slice(0, 30) || "codigo";
        const ext = EXT_CODIGO[msg.linguagem] || "txt";
        baixarArquivo(slug + "." + ext, msg.conteudo);
    });

    if (btnExecutar) {
        btnExecutar.addEventListener("click", async () => {
            btnExecutar.disabled = true;
            try {
                await PyxieRunner.executarComConsole(
                    consolePainel, msg.linguagem, msg.conteudo, consolePainel.stdin()
                );
            } finally {
                btnExecutar.disabled = false;
            }
        });
    }

    cartao.appendChild(barra);
    if (iframe) cartao.appendChild(iframe);
    cartao.appendChild(bloco);
    cartao.appendChild(consolePainel.el);

    aplicarModo(modo);

    vozConsoleAtual = consolePainel;

    vozTelas.set(VOZ_TELA_CODIGO, { aba, cartao, urls: [] });
    vozAbas.appendChild(aba);
    vozResultadosLista.appendChild(cartao);

    selecionarTelaVoz(VOZ_TELA_CODIGO);
}

function definirMudoVoz(mudo, porVoz = false) {
    const estavaMudo = vozMudo;

    vozMudo = mudo;
    vozMudoPorVoz = mudo && porVoz;

    if (vozBotaoMudo) {
        const descricao = mudo ? "Reativar microfone" : "Silenciar microfone";
        vozBotaoMudo.textContent = mudo ? "🔇" : "🎙️";
        vozBotaoMudo.title = descricao;
        vozBotaoMudo.setAttribute("aria-label", descricao);
        vozBotaoMudo.setAttribute("aria-pressed", String(mudo));
    }

    const wsAberto = vozWs && vozWs.readyState === WebSocket.OPEN;

    // Avisa a Live que o áudio parou, para ela não esperar mais fala.
    if (mudo && !estavaMudo && wsAberto) {
        vozWs.send(JSON.stringify({ acao: "fim_audio" }));
    }

    // Ao voltar, avisa a Live (ela não ouviu o comando local).
    if (!mudo && estavaMudo && wsAberto && vozPronta) {
        vozWs.send(JSON.stringify({
            texto: "[sistema] O usuário reativou o microfone. Diga só 'pronto' em uma palavra."
        }));
    }

    pararEscutaRetomar();

    if (mudo && vozMudoPorVoz && vozAtiva) {
        iniciarEscutaRetomar();
    }

    if (vozPronta) {
        definirStatusVoz("Ouvindo...");
    }
}

function definirPainelVoz(alvo) {
    vozPainel = alvo === "chat" ? "chat" : "live";
    const cheia = vozPainel === "live";

    // Tela cheia vai para o body, acima de sidebar e painel de uso;
    // o modo compacto volta para dentro do chat.
    (cheia ? document.body : containerChat).appendChild(vozOverlay);
    vozOverlay.classList.toggle("voz-tela-cheia", cheia);

    if (vozBotaoAlternar) {
        const descricao = cheia ? "Ir para o chat de texto" : "Voltar para a tela da live";
        vozBotaoAlternar.textContent = cheia ? "💬" : "🖥️";
        vozBotaoAlternar.title = descricao;
        vozBotaoAlternar.setAttribute("aria-label", descricao);
    }

    if (cheia) {
        mostrarPainelVoz();
        return;
    }

    fecharSidebarNoCelular();

    if (
        estado.ativa !== vozChatId &&
        estado.conversas.some(c => c.id === vozChatId)
    ) {
        abrirConversa(vozChatId);
    } else {
        renderizarMensagens();
    }

    rolarParaOFim();
}

if (vozBotaoAlternar) {
    vozBotaoAlternar.addEventListener("click", () =>
        definirPainelVoz(vozPainel === "live" ? "chat" : "live")
    );
}

// Espera a despedida terminar de tocar antes de fechar.
function agendarEncerramentoVoz() {
    clearTimeout(vozTimerEncerrar);

    let espera = 400;

    if (vozCtxSaida) {
        espera += Math.max(0, vozProximo - vozCtxSaida.currentTime) * 1000;
    }

    vozTimerEncerrar = setTimeout(encerrarVoz, espera);
}

// ----- Escuta local para voltar do silêncio (não gasta token da Live) -----

const RETOMAR_VERBOS = /\b(volta|voltar|volte|desmuta|desmute|desmutar|pode falar|acorda|acorde)\b/;
const RETOMAR_NOME = /\b(pyxie|pixie|pixi|piqui)\b/;

function normalizarFala(texto) {
    return String(texto || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9 ]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function pararEscutaRetomar() {
    const rec = vozRecRetomar;
    vozRecRetomar = null;

    if (rec) {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try { rec.abort(); } catch (_) { }
    }
}

function iniciarEscutaRetomar() {
    pararEscutaRetomar();

    if (!ReconhecimentoVoz) {
        mostrarAviso(
            "Este navegador não reconhece voz. Use o botão do microfone para voltar.",
            8000,
            "info"
        );
        return;
    }

    const rec = new ReconhecimentoVoz();
    rec.lang = "pt-BR";
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (evento) => {
        for (let i = evento.resultIndex; i < evento.results.length; i++) {
            const fala = normalizarFala(evento.results[i][0].transcript);
            const palavras = fala ? fala.split(" ").length : 0;

            // Frase curta, ou com o nome dela, para não voltar por acidente.
            if (RETOMAR_VERBOS.test(fala) && (palavras <= 4 || RETOMAR_NOME.test(fala))) {
                definirMudoVoz(false, true);
                return;
            }
        }
    };

    rec.onerror = (evento) => {
        if (evento.error === "not-allowed" || evento.error === "service-not-allowed") {
            pararEscutaRetomar();
            mostrarAviso("Sem acesso ao reconhecimento de voz. Use o botão para voltar.");
        }
    };

    // O Chrome encerra sozinho de tempos em tempos: reinicia em loop.
    rec.onend = () => {
        if (vozRecRetomar !== rec || !vozAtiva || !vozMudo) return;

        setTimeout(() => {
            if (vozRecRetomar === rec && vozMudo) {
                try { rec.start(); } catch (_) { }
            }
        }, 300);
    };

    vozRecRetomar = rec;

    try {
        rec.start();
    } catch (erro) {
        console.warn("Escuta local não iniciou:", erro);
        vozRecRetomar = null;
    }
}

function adicionarResultadoVozAoChat(msg) {
    mostrarResultadoNoOverlay(msg);   // <- nova linha

    const conversa = estado.conversas.find(c => c.id === vozChatId);

    if (!conversa || !msg.texto) {
        return;
    }

    if (msg.pedido) {
        registrarMensagem(conversa, "usuario", msg.pedido);
    }

    registrarMensagem(conversa, "pyxie", msg.texto, null, msg.imagem_id || null);

    // O overlay fica por cima do #chat, que pode ser redesenhado por baixo dele.
    if (estado.ativa === conversa.id) {
        renderizarMensagens();
    }
}

function abrirWsVoz() {
    const protocolo = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${protocolo}://${location.host}/ws/voz`);

    ws.binaryType = "arraybuffer";

    vozWs = ws;
    vozPronta = false;

    ws.onopen = () => {
        ws.send(JSON.stringify({
            token: obterToken(),
            chat_id: vozChatId,
            nova_sessao: vozNovaSessao
        }));
    };

    ws.onmessage = (evento) => {
        if (ws !== vozWs) {
            return;
        }

        // Frame binário = áudio da PYXIE.
        if (typeof evento.data !== "string") {
            definirStatusVoz("Falando...");
            tocarPcmVoz(evento.data);
            return;
        }

        let msg;

        try {
            msg = JSON.parse(evento.data);
        } catch (_) {
            return;
        }

        switch (msg.tipo) {
            case "pronto":
                vozPronta = true;
                vozJaConectou = true;
                vozNovaSessao = false;
                vozTentativas = 0;
                definirStatusVoz("Ouvindo...");
                break;

            case "pensando":
                definirStatusVoz("Pesquisando...");
                break;

            case "resultado":
                adicionarResultadoVozAoChat(msg);
                break;

            case "legenda":
                // O servidor manda o texto acumulado do turno: substitui.
                if (msg.quem === "voce") {
                    if (vozTurnoFechado) {
                        vozLegendaPyxie.textContent = "";
                        vozTurnoFechado = false;
                    }
                    vozLegendaVoce.textContent = msg.texto || "";
                } else {
                    vozLegendaPyxie.textContent = msg.texto || "";
                }
                break;

            case "interrompido":
                pararReproducaoVoz();
                definirStatusVoz("Ouvindo...");
                break;

            case "fim_turno":
                vozTurnoFechado = true;
                definirStatusVoz("Ouvindo...");
                break;

            case "timer":
                tocarBipeVoz();
                definirStatusVoz("Timer: " + (msg.rotulo || "timer"));
                mostrarAviso(
                    "⏰ Timer \"" + (msg.rotulo || "timer") + "\" terminou.",
                    8000,
                    "info"
                );
                break;

            case "lembrete":
                tocarBipeVoz();
                definirStatusVoz("Lembrete: " + (msg.rotulo || ""));
                mostrarAviso(
                    "⏰ Lembrete: " + (msg.rotulo || ""),
                    10000,
                    "info"
                );
                break;

            case "ocultar":
                esconderPainelVoz();
                break;

            case "painel":
                definirPainelVoz(msg.alvo);
                break;

            case "mudo":
                definirMudoVoz(true, true);
                break;

            case "encerrando":
                vozEncerrando = true;
                clearTimeout(vozTimerEncerrar);
                vozTimerEncerrar = setTimeout(encerrarVoz, 12000);   // reserva
                break;

            case "encerrar":
                vozEncerrando = true;
                agendarEncerramentoVoz();
                break;

            case "abrir_tela":
                definirPainelVoz("live");
                selecionarTelaVoz(msg.tela);
                break;

            case "fechar_tela":
                removerTelaVoz(msg.tela);
                break;

            case "codigo":
                console.log("[codigo recebido]", msg.nome, msg.linguagem, (msg.conteudo || "").length);
                if (vozPainel !== "live") definirPainelVoz("live");
                mostrarCodigoNoOverlay(msg);
                break;

            case "executar":
                executarCodigoDaLive(msg);
                break;

            case "saida_execucao":
                if (vozConsoleAtual && msg.resultado) {
                    definirPainelVoz("live");
                    selecionarTelaVoz(VOZ_TELA_CODIGO);
                    vozConsoleAtual.exibir(msg.resultado);
                }
                break;

            case "executando":
                definirStatusVoz(msg.ativo ? "Executando..." : "Ouvindo...");
                break;

            case "gerando":
                definirStatusVoz(msg.ativo ? "Gerando código..." : "Ouvindo...");
                break;

            default:
                break;   // "encerrada": o onclose cuida da reconexão
        }
    };

    ws.onclose = (evento) => {
        if (ws !== vozWs) {
            return;   // fechada de propósito ou já substituída
        }

        vozWs = null;
        vozPronta = false;

        if (vozAtiva && !vozEncerrando) {
            tratarQuedaVoz(evento);
        }
    };
}

function tratarQuedaVoz(evento) {
    const fatal =
        evento.code === 1008 ||
        evento.code === 1011 ||
        (evento.code === 1013 && !vozJaConectou);

    if (fatal) {
        if (evento.code === 1008 && /token/i.test(evento.reason || "")) {
            try {
                localStorage.removeItem(CHAVE_TOKEN);
            } catch (_) { }
        }

        mostrarAviso(evento.reason || "Não foi possível iniciar o modo conversa.");
        encerrarVoz();
        return;
    }

    if (vozTentativas >= VOZ_MAX_TENTATIVAS) {
        mostrarAviso("A conexão de voz caiu. Tente de novo.");
        encerrarVoz();
        return;
    }

    vozTentativas++;

    pararReproducaoVoz();
    definirStatusVoz("Reconectando...");

    // Dá tempo de o servidor liberar a vaga (MAX_SESSOES = 1).
    vozTimerReconexao = setTimeout(() => {
        if (vozAtiva) {
            abrirWsVoz();
        }
    }, 800 * vozTentativas);
}

// ----- Início e fim -----

async function iniciarVoz() {
    if (vozAtiva) {
        return;
    }

    if (pendenteId) {
        mostrarAviso("Aguarde a resposta terminar para iniciar a conversa.");
        return;
    }

    const conversa = conversaAtiva();

    if (!conversa) {
        return;
    }

    if (conversa.projetoId) {
        mostrarAviso("O modo conversa ainda não funciona dentro de projetos.");
        return;
    }

    if (
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia ||
        !window.AudioWorkletNode
    ) {
        mostrarAviso("Este navegador não suporta o modo conversa (precisa de HTTPS ou localhost).");
        return;
    }

    if (!obterToken()) {
        return;
    }

    vozAtiva = true;
    vozChatId = conversa.id;
    vozTentativas = 0;
    vozJaConectou = false;
    vozNovaSessao = true;
    definirMudoVoz(false);

    pararLeitura();
    limparLegendasVoz();

    vozOverlay.hidden = false;
    definirStatusVoz("Conectando...");

    vozEncerrando = false;
    definirPainelVoz("live");

        try {
        // Os dois contextos nascem dentro do clique, antes de qualquer await.
        vozCtxSaida = new AudioContext({ sampleRate: VOZ_TAXA_SAIDA });
        vozCtxEntrada = new AudioContext();
        await Promise.all([vozCtxSaida.resume(), vozCtxEntrada.resume()]);

        await vozCtxEntrada.audioWorklet.addModule("voz-worklet.js?v=2");

        vozStream = await navigator.mediaDevices.getUserMedia({
            audio: {
                channelCount: 1,
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });

        vozFonte = vozCtxEntrada.createMediaStreamSource(vozStream);
        vozNo = new AudioWorkletNode(vozCtxEntrada, "captura-pcm");

        // Cada bloco de 100 ms de PCM16 vai direto para o servidor.
        vozNo.port.onmessage = (evento) => {
            if (vozMudo) return;
            if (vozWs && vozPronta && vozWs.readyState === WebSocket.OPEN) {
                vozWs.send(evento.data);
            }
        };

        vozFonte.connect(vozNo);
        vozNo.connect(vozCtxEntrada.destination);

        if (!vozAtiva) {
            // O usuário encerrou enquanto o microfone abria.
            encerrarVoz();
            return;
        }

        abrirWsVoz();
    } catch (erro) {
        console.error("Erro ao iniciar o modo conversa:", erro);
        mostrarAviso(mensagemErroMicrofone(erro));
        encerrarVoz();
    }
}

function encerrarVoz() {
    vozAtiva = false;
    vozPronta = false;

    clearTimeout(vozTimerReconexao);
    vozTimerReconexao = null;

    if (vozWs) {
        const ws = vozWs;
        vozWs = null;   // o onclose passa a ignorar este socket

        try { ws.close(1000); } catch (_) { }
    }

    pararReproducaoVoz();

    if (vozNo) {
        vozNo.port.onmessage = null;
        try { vozNo.disconnect(); } catch (_) { }
        vozNo = null;
    }

    if (vozFonte) {
        try { vozFonte.disconnect(); } catch (_) { }
        vozFonte = null;
    }

    if (vozStream) {
        vozStream.getTracks().forEach(faixa => faixa.stop());   // apaga o indicador do microfone
        vozStream = null;
    }

    if (vozCtxEntrada) {
        vozCtxEntrada.close().catch(() => { });
        vozCtxEntrada = null;
    }

    if (vozCtxSaida) {
        vozCtxSaida.close().catch(() => { });
        vozCtxSaida = null;
    }

    limparResultadosVoz();
    clearTimeout(vozTimerEncerrar);
    vozTimerEncerrar = null;
    vozEncerrando = false;
    pararEscutaRetomar();

    vozOverlay.hidden = true;
    vozOverlay.classList.remove("voz-tela-cheia");
    containerChat.appendChild(vozOverlay);
    vozPainel = "live";

    definirMudoVoz(false);
    limparLegendasVoz();
}

if (botaoVoz) {
    botaoVoz.addEventListener("click", iniciarVoz);
}

if (vozEncerrar) {
    vozEncerrar.addEventListener("click", encerrarVoz);
}

// ========================================
// LEMBRETES NO CHAT DE TEXTO
// ========================================

async function verificarLembretes() {
    if (vozAtiva || document.hidden) return;   // a voz tem o próprio vigia

    try {
        const r = await apiFetch("/lembretes/vencidos");
        if (!r.ok) return;

        const dados = await r.json();

        (dados.lembretes || []).forEach(l => {
            mostrarAviso("⏰ Lembrete: " + l.texto, 15000, "info");
        });
    } catch (_) { }
}

setInterval(verificarLembretes, 30000);

// ========================================
// IMAGEM EM TELA CHEIA
// ========================================

function fecharImagemTelaCheia() {
    const existente = document.getElementById("lightbox-pyxie");

    if (existente) {
        existente.remove();
    }
}

function abrirImagemTelaCheia(src, alt) {
    fecharImagemTelaCheia();

    const fundo = document.createElement("div");
    fundo.id = "lightbox-pyxie";
    fundo.className = "lightbox";
    fundo.setAttribute("role", "dialog");
    fundo.setAttribute("aria-modal", "true");
    fundo.setAttribute("aria-label", "Imagem em tela cheia");

    const imagem = document.createElement("img");
    imagem.className = "lightbox-imagem";
    imagem.src = src;
    imagem.alt = alt || "Imagem";

    // Clicar na imagem não fecha; clicar no fundo fecha.
    imagem.addEventListener("click", (e) => e.stopPropagation());

    const barra = document.createElement("div");
    barra.className = "lightbox-barra";
    barra.addEventListener("click", (e) => e.stopPropagation());

    const baixar = document.createElement("button");
    baixar.type = "button";
    baixar.className = "lightbox-btn";
    baixar.textContent = "Baixar";

    baixar.addEventListener("click", async () => {
        try {
            const blob = await (await fetch(src)).blob();
            const ext = (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
            const url = URL.createObjectURL(blob);

            const link = document.createElement("a");
            link.href = url;
            link.download = "pyxie-imagem." + ext;
            document.body.appendChild(link);
            link.click();
            link.remove();

            setTimeout(() => URL.revokeObjectURL(url), 2000);
        } catch (erro) {
            console.error("Erro ao baixar a imagem:", erro);
            mostrarAviso("Não foi possível baixar a imagem.");
        }
    });

    const fechar = document.createElement("button");
    fechar.type = "button";
    fechar.className = "lightbox-btn";
    fechar.textContent = "×";
    fechar.setAttribute("aria-label", "Fechar imagem");
    fechar.addEventListener("click", fecharImagemTelaCheia);

    barra.append(baixar, fechar);
    fundo.append(imagem, barra);
    fundo.addEventListener("click", fecharImagemTelaCheia);

    document.body.appendChild(fundo);
    fechar.focus();
}

// Um só ouvinte para todas as imagens (chat, painel de voz e anexos).
document.addEventListener("click", (evento) => {
    const alvo = evento.target;

    if (!alvo || !alvo.closest) {
        return;
    }

    const imagem = alvo.closest(".imagem-gerada, .user-message .anexo");

    if (imagem && imagem.src) {
        abrirImagemTelaCheia(imagem.src, imagem.alt);
    }
});

// Escape fecha só a imagem. Na fase de captura, para não encerrar
// também o modo conversa que pode estar aberto por baixo.
document.addEventListener("keydown", (evento) => {
    if (
        evento.key === "Escape" &&
        document.getElementById("lightbox-pyxie")
    ) {
        evento.stopPropagation();
        fecharImagemTelaCheia();
    }
}, true);

// ========================================
// GALERIA DE IMAGENS
// ========================================

const botaoGaleria = document.getElementById("abrir-galeria");

const ROTULO_ORIGEM = {
    gerada: "Gerada",
    editada: "Editada",
    web: "Da web",
    grafico: "Gráfico",
    enviada: "Enviada"
};

let urlsGaleria = [];

function tratarTeclaGaleria(evento) {
    if (evento.key === "Escape") {
        fecharGaleria();
    }
}

function fecharGaleria() {
    const modal = document.getElementById("galeria-modal");

    if (modal) {
        modal.remove();
    }

    urlsGaleria.forEach(u => URL.revokeObjectURL(u));
    urlsGaleria = [];

    document.removeEventListener("keydown", tratarTeclaGaleria);
}

async function buscarImagemBlob(caminho) {
    const r = await apiFetch(caminho);

    if (!r.ok) {
        throw new Error("HTTP " + r.status);
    }

    return r.blob();
}

async function abrirImagemDaGaleria(id) {
    try {
        const blob = await buscarImagemBlob(`/imagens/${encodeURIComponent(id)}`);
        const url = URL.createObjectURL(blob);
        urlsGaleria.push(url);
        abrirImagemTelaCheia(url, "Imagem da galeria");
    } catch (erro) {
        console.error("Erro ao abrir imagem da galeria:", erro);
        mostrarAviso("Não foi possível abrir a imagem.");
    }
}

async function baixarImagemDaGaleria(id) {
    try {
        const blob = await buscarImagemBlob(`/imagens/${encodeURIComponent(id)}`);
        const ext = (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
        const url = URL.createObjectURL(blob);

        const link = document.createElement("a");
        link.href = url;
        link.download = "pyxie-" + id.slice(0, 8) + "." + ext;
        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (erro) {
        console.error("Erro ao baixar imagem da galeria:", erro);
        mostrarAviso("Não foi possível baixar a imagem.");
    }
}

function criarCartaoGaleria(item, grade, info) {
    const cartao = document.createElement("article");
    cartao.className = "galeria-card";

    const miniatura = document.createElement("img");
    miniatura.className = "galeria-miniatura";
    miniatura.alt = item.descricao || "Imagem da galeria";
    miniatura.addEventListener("click", () => abrirImagemDaGaleria(item.imagem_id));

    buscarImagemBlob(`/galeria/${encodeURIComponent(item.imagem_id)}/miniatura`)
        .then(blob => {
            const url = URL.createObjectURL(blob);
            urlsGaleria.push(url);
            miniatura.src = url;
        })
        .catch(() => { miniatura.alt = "(miniatura indisponível)"; });

    const infoCartao = document.createElement("div");
    infoCartao.className = "galeria-info";

    const origem = document.createElement("strong");
    origem.textContent = ROTULO_ORIGEM[item.origem] || item.origem;

    const data = document.createElement("span");
    data.textContent = new Date(item.criada_em).toLocaleString("pt-BR", {
        dateStyle: "short",
        timeStyle: "short"
    });

    const desc = document.createElement("div");
    desc.className = "galeria-desc";
    desc.textContent = item.descricao || "";
    desc.title = item.descricao || "";

    infoCartao.append(origem, data, desc);

    const acoes = document.createElement("div");
    acoes.className = "galeria-acoes";

    const baixar = document.createElement("button");
    baixar.type = "button";
    baixar.className = "camera-btn";
    baixar.textContent = "Baixar";
    baixar.addEventListener("click", () => baixarImagemDaGaleria(item.imagem_id));

    const excluir = document.createElement("button");
    excluir.type = "button";
    excluir.className = "camera-btn galeria-excluir";
    excluir.textContent = "Excluir";

    excluir.addEventListener("click", async () => {
        if (!confirm("Excluir esta imagem da galeria? Ela também some dos chats onde apareceu.")) {
            return;
        }

        excluir.disabled = true;

        try {
            const r = await apiFetch(`/galeria/${encodeURIComponent(item.imagem_id)}`, {
                method: "DELETE"
            });

            if (!r.ok) {
                throw new Error("HTTP " + r.status);
            }

            cartao.remove();
            renderizarMensagens();   // a imagem apagada some do chat na hora

            if (!grade.children.length) {
                info.textContent = "A galeria está vazia.";
            }
        } catch (erro) {
            console.error("Erro ao excluir imagem:", erro);
            excluir.disabled = false;
            mostrarAviso("Não foi possível excluir a imagem.");
        }
    });

    acoes.append(baixar, excluir);
    cartao.append(miniatura, infoCartao, acoes);

    return cartao;
}

async function abrirGaleria() {
    fecharGaleria();

    const fundo = document.createElement("div");
    fundo.id = "galeria-modal";
    fundo.className = "editor-projeto-fundo";

    const painel = document.createElement("div");
    painel.className = "editor-projeto-painel galeria-painel";
    painel.setAttribute("role", "dialog");
    painel.setAttribute("aria-modal", "true");
    painel.setAttribute("aria-label", "Galeria de imagens");

    const topo = document.createElement("div");
    topo.className = "galeria-topo";

    const titulo = document.createElement("h2");
    titulo.textContent = "Galeria";

    const fechar = document.createElement("button");
    fechar.type = "button";
    fechar.className = "galeria-fechar";
    fechar.textContent = "×";
    fechar.setAttribute("aria-label", "Fechar galeria");
    fechar.addEventListener("click", fecharGaleria);

    topo.append(titulo, fechar);

    const info = document.createElement("p");
    info.className = "editor-projeto-dica";
    info.textContent = "Carregando...";

    const grade = document.createElement("div");
    grade.className = "galeria-grade";

    painel.append(topo, info, grade);
    fundo.appendChild(painel);

    fundo.addEventListener("click", evento => {
        if (evento.target === fundo) {
            fecharGaleria();
        }
    });

    document.body.appendChild(fundo);
    document.addEventListener("keydown", tratarTeclaGaleria);

    try {
        const r = await apiFetch("/galeria");

        if (!r.ok) {
            throw new Error("HTTP " + r.status);
        }

        const itens = await r.json();

        if (!document.getElementById("galeria-modal")) {
            return;   // fechou enquanto carregava
        }

        if (!Array.isArray(itens) || !itens.length) {
            info.textContent =
                "A galeria está vazia. Imagens geradas, editadas e enviadas aparecem aqui.";
            return;
        }

        info.textContent =
            itens.length + " imagem(ns). Clique na miniatura para ver em tela cheia.";

        itens.forEach(item => grade.appendChild(criarCartaoGaleria(item, grade, info)));
    } catch (erro) {
        console.error("Erro ao carregar a galeria:", erro);
        info.textContent = "Não foi possível carregar a galeria (o banco de dados está configurado?).";
    }
}

if (botaoGaleria) {
    botaoGaleria.addEventListener("click", () => {
        abrirGaleria();
        fecharSidebarNoCelular();
    });
}