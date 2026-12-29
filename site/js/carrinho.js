/**
 * YOU — carrinho.js
 *
 * O carrinho guarda { idDoProduto: quantidade } no navegador (localStorage) e cuida de:
 * contador no topo da página, janela do carrinho e finalização do pedido.
 * É usado pelas páginas index.html (vitrine) e produto.html.
 *
 * Finalizar = um único POST /api/pedidos com todos os itens (resposta imediata, síncrona).
 * Depois a janela pergunta GET /api/pedidos/{id} até o back-end terminar de processar
 * o pedido por eventos (assíncrono).
 */
const Carrinho = (() => {
  const CHAVE = "you:carrinho";

  let itens = lerSalvo();                         // { "corrida-01": 2, "skate-01": 1 }
  let catalogo = [];                              // produtos atuais (nome, preço, estoque)
  let recarregarCatalogo = async () => catalogo;  // cada página informa como recarregar
  let pedidoFechado = false;                      // true depois de enviar: evita pedido duplicado
  let temporizadorAviso;
  const el = {};                                  // elementos da página e da janela do carrinho

  // ---------------------------------------------------------------
  // Armazenamento no navegador
  // ---------------------------------------------------------------

  function lerSalvo() {
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE) ?? "{}");
      const limpo = {};
      for (const [id, quantidade] of Object.entries(salvo)) {
        if (Number.isInteger(quantidade) && quantidade >= 1) {
          limpo[id] = Math.min(quantidade, LIMITE_POR_ITEM);
        }
      }
      return limpo;
    } catch {
      return {}; // dado corrompido ou sem acesso ao armazenamento: começa vazio
    }
  }

  function salvar() {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(itens));
    } catch {
      // sem armazenamento (modo privado, por exemplo): o carrinho vale só nesta página
    }
  }

  // ---------------------------------------------------------------
  // Regras do carrinho
  // ---------------------------------------------------------------

  const produtoDe = (id) => catalogo.find((p) => p.id === id);

  // Quantas unidades de um produto podem ir no carrinho: o menor entre o limite da API e o estoque.
  function limiteDe(id) {
    return Math.min(LIMITE_POR_ITEM, produtoDe(id)?.estoque ?? LIMITE_POR_ITEM);
  }

  const quantidadeTotal = () => Object.values(itens).reduce((soma, q) => soma + q, 0);

  // Só as linhas de produtos que existem no catálogo atual.
  function linhas() {
    return Object.entries(itens)
      .map(([id, quantidade]) => ({ produto: produtoDe(id), quantidade }))
      .filter((linha) => linha.produto);
  }

  function totalDoCarrinho() {
    const soma = linhas().reduce((s, { produto, quantidade }) => s + produto.preco * quantidade, 0);
    return Math.round(soma * 100) / 100;
  }

  // O catálogo mudou (estoque, produto que saiu): ajusta o carrinho ao que existe de verdade.
  function ajustarAoCatalogo() {
    for (const id of Object.keys(itens)) {
      if (!produtoDe(id) || limiteDe(id) < 1) {
        delete itens[id];
      } else if (itens[id] > limiteDe(id)) {
        itens[id] = limiteDe(id);
      }
    }
  }

  function definirCatalogo(lista) {
    catalogo = lista;
    ajustarAoCatalogo();
    salvar();
    atualizarContador();
    renderizarJanela();
  }

  // Mexer no carrinho é uma nova intenção de compra: libera o envio e limpa o aviso do pedido anterior.
  function novaIntencao() {
    pedidoFechado = false;
    if (el.status) el.status.textContent = "";
  }

  function adicionar(id, quantidade = 1) {
    const produto = produtoDe(id);
    if (!produto) return false;

    const limite = limiteDe(id);
    const atual = itens[id] ?? 0;
    if (atual >= limite) {
      avisar(`Você já tem o máximo disponível de ${produto.nome} no carrinho (${limite}).`);
      return false;
    }

    itens[id] = Math.min(atual + quantidade, limite);
    novaIntencao();
    salvar();
    atualizarContador();
    renderizarJanela();
    avisar(`${produto.nome} adicionado ao carrinho.`);
    return true;
  }

  function alterar(id, variacao) {
    const nova = (itens[id] ?? 0) + variacao;
    if (nova < 1) return remover(id);
    itens[id] = Math.min(nova, limiteDe(id));
    novaIntencao();
    salvar();
    atualizarContador();
    renderizarJanela();
  }

  function remover(id) {
    delete itens[id];
    novaIntencao();
    salvar();
    atualizarContador();
    renderizarJanela();
  }

  // ---------------------------------------------------------------
  // O que aparece na tela
  // ---------------------------------------------------------------

  function atualizarContador() {
    if (!el.contagem) return;
    const total = quantidadeTotal();
    el.contagem.textContent = total;
    el.contagem.hidden = total === 0;
    el.botao.setAttribute("aria-label", total === 1 ? "Abrir carrinho, 1 item" : `Abrir carrinho, ${total} itens`);
  }

  // Mensagem curta no rodapé da tela ("Voa Runner adicionado ao carrinho.").
  function avisar(texto) {
    el.aviso.textContent = texto;
    el.aviso.classList.add("visivel");
    clearTimeout(temporizadorAviso);
    temporizadorAviso = setTimeout(() => el.aviso.classList.remove("visivel"), 2500);
  }

  function linhaHtml({ produto, quantidade }) {
    const limite = limiteDe(produto.id);
    return `
      <li class="carrinho-item">
        <img src="${imagemDoProduto(produto)}" alt="" width="72" height="48" loading="lazy">
        <div class="carrinho-item-info">
          <strong>${produto.nome}</strong>
          <span>${formatarPreco(produto.preco)} cada</span>
        </div>
        <div class="carrinho-quantidade" role="group" aria-label="Quantidade de ${produto.nome}">
          <button type="button" data-acao="menos" data-id="${produto.id}" aria-label="Diminuir a quantidade de ${produto.nome}">−</button>
          <output>${quantidade}</output>
          <button type="button" data-acao="mais" data-id="${produto.id}" aria-label="Aumentar a quantidade de ${produto.nome}" ${quantidade >= limite ? "disabled" : ""}>+</button>
        </div>
        <span class="carrinho-subtotal">${formatarPreco(produto.preco * quantidade)}</span>
        <button type="button" class="carrinho-remover" data-acao="remover" data-id="${produto.id}" aria-label="Remover ${produto.nome} do carrinho">×</button>
      </li>`;
  }

  function renderizarJanela() {
    if (!el.dialogo) return;
    const lista = linhas();
    el.lista.innerHTML = lista.map(linhaHtml).join("");
    el.vazio.hidden = lista.length > 0;
    el.campos.hidden = lista.length === 0;
    el.total.textContent = formatarPreco(totalDoCarrinho());
    el.finalizar.disabled = lista.length === 0 || pedidoFechado;
  }

  // Reabrir o carrinho não libera o envio de um pedido já enviado: só mexer nos itens libera.
  function abrir() {
    renderizarJanela();
    if (!el.dialogo.hasAttribute("open")) el.dialogo.showModal();
  }

  // ---------------------------------------------------------------
  // Finalizar o pedido
  // ---------------------------------------------------------------

  const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Pergunta ao back-end como está o pedido, até ele sair de PENDENTE (no máximo ~10 s).
  async function aguardarConfirmacao(pedidoId) {
    for (let tentativa = 0; tentativa < 10; tentativa++) {
      const resposta = await fetch(`${API_BASE}/pedidos/${pedidoId}`);
      if (resposta.ok) {
        const pedido = await resposta.json();
        if (pedido.status !== "PENDENTE") return pedido;
      }
      await esperar(1000);
    }
    return { status: "PENDENTE", pedidoId };
  }

  function textoResultado(pedido) {
    if (pedido.status === "CONFIRMADO") {
      return `Pedido confirmado! Total ${formatarPreco(pedido.total)}. Código: ${pedido.pedidoId}`;
    }
    if (pedido.status === "REJEITADO") {
      return `Pedido não aprovado: ${pedido.motivo ?? "sem estoque suficiente"}.`;
    }
    return `Seu pedido ainda está sendo processado. Código: ${pedido.pedidoId}`;
  }

  async function finalizar(evento) {
    evento.preventDefault();
    const lista = linhas();
    if (lista.length === 0) return;

    el.finalizar.disabled = true;
    el.status.textContent = "Enviando pedido…";

    try {
      const dados = new FormData(el.form);
      const resposta = await fetch(`${API_BASE}/pedidos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cliente: { nome: dados.get("nome"), email: dados.get("email") },
          itens: lista.map(({ produto, quantidade }) => ({ produtoId: produto.id, quantidade })),
        }),
      });
      const corpo = await resposta.json();
      if (!resposta.ok) throw new Error(corpo.erro ?? `HTTP ${resposta.status}`);

      // Resposta 202: o back-end recebeu. O resto acontece por eventos.
      el.status.textContent = "Pedido recebido! Confirmando estoque…";
      const pedido = await aguardarConfirmacao(corpo.pedidoId);

      if (pedido.status === "CONFIRMADO") {
        itens = {};
        salvar();
        atualizarContador();
      }
      // Pedido rejeitado: o cliente pode ajustar o carrinho e tentar de novo.
      // Confirmado ou ainda pendente: fecha o envio para não duplicar o pedido.
      pedidoFechado = pedido.status !== "REJEITADO";
      renderizarJanela();
      el.status.textContent = textoResultado(pedido);

      // O estoque mudou: a página busca o catálogo de novo e o carrinho se ajusta a ele.
      try {
        definirCatalogo(await recarregarCatalogo());
      } catch (erro) {
        console.error("Falha ao atualizar o estoque:", erro);
      }
    } catch (erro) {
      el.status.textContent = `Não foi possível concluir: ${erro.message}`;
      el.finalizar.disabled = false; // permite tentar de novo
    }
  }

  // ---------------------------------------------------------------
  // Montagem da janela
  // ---------------------------------------------------------------

  function montarJanela() {
    document.body.insertAdjacentHTML("beforeend", `
      <dialog id="dialogo-carrinho" aria-labelledby="carrinho-titulo">
        <form id="form-carrinho">
          <div class="carrinho-topo">
            <h2 id="carrinho-titulo">Seu carrinho</h2>
            <button type="button" id="carrinho-fechar" class="carrinho-x" aria-label="Fechar o carrinho">×</button>
          </div>

          <ul id="carrinho-lista" class="carrinho-lista"></ul>
          <p id="carrinho-vazio" class="carrinho-vazio">Seu carrinho está vazio.</p>

          <div id="carrinho-campos" class="carrinho-campos">
            <p class="carrinho-total">Total <strong id="carrinho-total"></strong></p>
            <label>Nome
              <input name="nome" required maxlength="100" autocomplete="name">
            </label>
            <label>E-mail
              <input name="email" type="email" required autocomplete="email">
            </label>
          </div>

          <p id="carrinho-status" role="status" aria-live="polite"></p>

          <div class="dialogo-acoes">
            <button type="button" id="carrinho-continuar">Continuar comprando</button>
            <button type="submit" id="carrinho-finalizar">Finalizar pedido</button>
          </div>
        </form>
      </dialog>
      <div id="aviso" class="aviso" role="status" aria-live="polite"></div>`);

    el.dialogo = document.getElementById("dialogo-carrinho");
    el.form = document.getElementById("form-carrinho");
    el.lista = document.getElementById("carrinho-lista");
    el.vazio = document.getElementById("carrinho-vazio");
    el.campos = document.getElementById("carrinho-campos");
    el.total = document.getElementById("carrinho-total");
    el.status = document.getElementById("carrinho-status");
    el.finalizar = document.getElementById("carrinho-finalizar");
    el.aviso = document.getElementById("aviso");

    // Um único ouvinte na lista atende os botões −, + e × de todos os itens.
    el.lista.addEventListener("click", (e) => {
      const botao = e.target.closest("button[data-acao]");
      if (!botao || botao.disabled) return;
      const { acao, id } = botao.dataset;
      if (acao === "mais") alterar(id, 1);
      if (acao === "menos") alterar(id, -1);
      if (acao === "remover") remover(id);
    });

    el.form.addEventListener("submit", finalizar);
    document.getElementById("carrinho-fechar").addEventListener("click", () => el.dialogo.close());
    document.getElementById("carrinho-continuar").addEventListener("click", () => el.dialogo.close());
  }

  // `atualizarCatalogo`: função da página que busca o catálogo de novo (furando o cache)
  // e devolve a lista. O carrinho a usa depois de cada pedido para mostrar o estoque atual.
  function iniciar({ atualizarCatalogo }) {
    recarregarCatalogo = atualizarCatalogo;
    el.botao = document.getElementById("btn-carrinho");
    el.contagem = document.getElementById("carrinho-contagem");
    montarJanela();
    el.botao.addEventListener("click", abrir);
    atualizarContador();
  }

  return { iniciar, definirCatalogo, adicionar, abrir, quantidadeTotal };
})();
