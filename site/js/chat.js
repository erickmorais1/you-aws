/**
 * YOU — chat.js (assistente de compras)
 *
 * Botão flutuante que abre um chat. Cada pergunta vai para POST /api/assistente, onde uma
 * Lambda busca os trechos mais parecidos (produtos e regras da loja) e pede ao modelo do
 * Amazon Bedrock que responda só com eles (RAG). Aqui só ficam a tela e o histórico recente.
 */
const Chat = (() => {
  const SUGESTOES = ["Qual tênis serve para trilha na lama?", "Como funciona o pedido?"];
  const historico = [];            // [{ role: "user" | "assistant", text }]
  let ocupado = false;
  const el = {};

  function adicionarMensagem(papel, texto, citados = []) {
    const msg = document.createElement("div");
    msg.className = `chat-msg chat-${papel}`;
    msg.textContent = texto;                      // textContent: a resposta nunca vira HTML

    const produtos = citados.slice(0, 3);   // só os tênis que a resposta menciona
    if (produtos.length) {
      const links = document.createElement("p");
      links.className = "chat-fontes";
      links.append("Ver: ");
      produtos.forEach((f, i) => {
        if (i) links.append(", ");
        const a = document.createElement("a");
        a.href = `tenis-${encodeURIComponent(f.id)}.html`;
        a.textContent = f.titulo;
        links.append(a);
      });
      msg.append(links);
    }
    el.mensagens.append(msg);
    el.mensagens.scrollTop = el.mensagens.scrollHeight;
    return msg;
  }

  async function perguntar(texto) {
    const pergunta = texto.trim();
    if (!pergunta || ocupado) return;

    if (el.sugestoes) { el.sugestoes.remove(); el.sugestoes = null; }
    adicionarMensagem("user", pergunta);
    el.campo.value = "";

    if (MODO_LOCAL) {
      adicionarMensagem("assistant", "O assistente só funciona no site publicado, porque depende da API na AWS.");
      return;
    }

    ocupado = true;
    el.enviar.disabled = true;
    const aguardando = adicionarMensagem("assistant", "Pensando…");
    aguardando.classList.add("chat-aguardando");

    try {
      const resposta = await fetch(`${API_BASE}/assistente`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pergunta, historico: historico.slice(-6) }),
      });
      const corpo = await resposta.json();
      if (!resposta.ok) throw new Error(corpo.erro ?? `HTTP ${resposta.status}`);

      aguardando.remove();
      adicionarMensagem("assistant", corpo.resposta, corpo.citados ?? []);
      historico.push({ role: "user", text: pergunta }, { role: "assistant", text: corpo.resposta });
    } catch (erro) {
      console.error("Falha no assistente:", erro);
      aguardando.remove();
      adicionarMensagem("erro", `Não consegui responder agora: ${erro.message}`);
    } finally {
      ocupado = false;
      el.enviar.disabled = false;
      el.campo.focus();
    }
  }

  function alternar(abrir) {
    el.painel.hidden = !abrir;
    el.abrir.setAttribute("aria-expanded", String(abrir));
    if (abrir) el.campo.focus();
  }

  function iniciar() {
    document.body.insertAdjacentHTML("beforeend", `
      <button type="button" id="chat-abrir" class="chat-abrir" aria-expanded="false" aria-controls="chat-painel">Pergunte à YOU</button>
      <section id="chat-painel" class="chat-painel" aria-label="Assistente da YOU" hidden>
        <header class="chat-topo">
          <strong>Assistente da YOU</strong>
          <button type="button" id="chat-fechar" class="chat-x" aria-label="Fechar o assistente">×</button>
        </header>
        <div id="chat-mensagens" class="chat-mensagens" role="log" aria-live="polite"></div>
        <div id="chat-sugestoes" class="chat-sugestoes"></div>
        <form id="chat-form" class="chat-form">
          <label class="sr-only" for="chat-campo">Sua pergunta</label>
          <input id="chat-campo" maxlength="500" autocomplete="off" placeholder="Pergunte sobre tênis, preço ou pedido…" required>
          <button type="submit" id="chat-enviar">Enviar</button>
        </form>
        <p class="chat-aviso">Respostas geradas por IA. Confira preço e estoque na página do tênis.</p>
      </section>`);

    el.abrir = document.getElementById("chat-abrir");
    el.painel = document.getElementById("chat-painel");
    el.mensagens = document.getElementById("chat-mensagens");
    el.sugestoes = document.getElementById("chat-sugestoes");
    el.campo = document.getElementById("chat-campo");
    el.enviar = document.getElementById("chat-enviar");

    adicionarMensagem("assistant", "Oi! Posso ajudar a escolher um tênis, ver preço e estoque ou explicar como comprar.");
    for (const texto of SUGESTOES) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = texto;
      b.addEventListener("click", () => perguntar(texto));
      el.sugestoes.append(b);
    }

    el.abrir.addEventListener("click", () => alternar(el.painel.hidden));
    document.getElementById("chat-fechar").addEventListener("click", () => { alternar(false); el.abrir.focus(); });
    document.getElementById("chat-form").addEventListener("submit", (e) => { e.preventDefault(); perguntar(el.campo.value); });
    el.painel.addEventListener("keydown", (e) => { if (e.key === "Escape") { alternar(false); el.abrir.focus(); } });
  }

  iniciar();
  return { perguntar };
})();
