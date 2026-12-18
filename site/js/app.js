/**
 * YOU — app.js
 *
 * Ideia central (headless commerce):
 * o HTML não conhece nenhum produto. Quem monta a vitrine é este arquivo,
 * lendo o catálogo da API (/api/produtos) — que roda em Lambda e lê do DynamoDB.
 *
 * Compra: o clique em "Comprar" envia POST /api/pedidos (resposta imediata, síncrona)
 * e depois o site pergunta GET /api/pedidos/{id} até o back-end terminar de
 * processar o pedido por eventos (assíncrono).
 */

const API_BASE = "/api";

// Rodando no IntelliJ (localhost) não existe API: usa o JSON local só para ver o layout.
const MODO_LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const CATALOGO_URL = MODO_LOCAL ? "data/products.json" : `${API_BASE}/produtos`;

// Fotografias locais dos produtos, associadas pela categoria do catálogo.
const IMAGENS_PRODUTOS = {
  corrida: "images/products/corrida.webp",
  social: "images/products/social.webp",
  trilha: "images/products/trilha.webp",
  skate: "images/products/skate.webp",
  volei: "images/products/volei.webp",
  basquete: "images/products/basquete.webp"
};

const ICONES = {
  corrida:   `<path d="M6 34c4-2 8-2 11-5 2-2 2-5 5-6 4-2 9 1 9 5 0 3-3 4-6 5l-1 4h14v3H6c-2 0-3-1-3-3 0-2 1-3 3-3z"/>`,
  social:    `<path d="M6 32c6-1 10-4 12-9 1-3 2-5 5-6 5-1 10 2 12 6l3 8c1 2-1 4-3 4H8c-2 0-3-2-2-3z"/>`,
  trilha:    `<path d="M5 36V20c0-3 2-5 5-5h6l6 6h9c3 0 5 2 5 5v10c0 2-1 3-3 3H8c-2 0-3-1-3-3z"/>`,
  skate:     `<path d="M4 30c5-1 9-3 11-7 2-3 3-5 6-6 5-2 11 1 13 6l2 5c1 2-1 4-3 4H7c-2 0-4-1-3-3z"/>`,
  volei:     `<circle cx="24" cy="20" r="14"/><path d="M24 6c4 4 4 24 0 28M10 20h28M13 11c5 3 17 3 22 0M13 29c5-3 17-3 22 0" fill="none" stroke="var(--bg-card)" stroke-width="1.4"/>`,
  basquete:  `<circle cx="24" cy="20" r="14"/><path d="M24 6v28M10 20h28M14 10c5 5 15 5 20 0M14 30c5-5 15-5 20 0" fill="none" stroke="var(--bg-card)" stroke-width="1.4"/>`
};

const el = {
  vitrine: document.getElementById("vitrine"),
  busca: document.getElementById("busca"),
  filtros: document.getElementById("filtro-categorias"),
  contador: document.getElementById("contador"),
  vazio: document.getElementById("vazio"),
  dialogo: document.getElementById("dialogo-compra"),
  form: document.getElementById("form-compra"),
  titulo: document.getElementById("compra-titulo"),
  resumo: document.getElementById("compra-resumo"),
  status: document.getElementById("compra-status"),
  enviar: document.getElementById("compra-enviar"),
  fechar: document.getElementById("compra-fechar"),
};

let produtos = [];          // catálogo completo, como veio da API
let categoriaAtiva = "Todos";
let termoBusca = "";
let produtoEmCompra = null; // produto cuja janela de compra está aberta

// O CloudFront guarda o catálogo por 30 s. Depois de uma compra, a URL ganha um parâmetro
// novo ("?atualizar=<hora>") para furar esse cache e mostrar o estoque atual.
async function buscarProdutos(furarCache = false) {
  const url = furarCache ? `${CATALOGO_URL}?atualizar=${Date.now()}` : CATALOGO_URL;
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return resposta.json();
}

async function carregarCatalogo() {
  try {
    produtos = await buscarProdutos();
    montarFiltros(produtos);
    renderizar();
  } catch (erro) {
    el.vitrine.innerHTML = `<p class="erro">Não deu pra carregar o catálogo agora (${erro.message}). Recarrega a página?</p>`;
    console.error("Falha ao buscar o catálogo:", erro);
  }
}

// Depois de uma compra, busca o catálogo de novo para mostrar o estoque atualizado.
async function atualizarEstoque() {
  try {
    produtos = await buscarProdutos(true);
    renderizar();
  } catch (erro) {
    console.error("Falha ao atualizar o estoque:", erro);
  }
}

function montarFiltros(lista) {
  const categorias = ["Todos", ...new Set(lista.map(p => p.categoria))];
  el.filtros.innerHTML = categorias
    .map(cat => `<button type="button" class="chip${cat === "Todos" ? " ativo" : ""}" data-categoria="${cat}">${cat}</button>`)
    .join("");

  el.filtros.querySelectorAll(".chip").forEach(botao => {
    botao.addEventListener("click", () => {
      categoriaAtiva = botao.dataset.categoria;
      el.filtros.querySelectorAll(".chip").forEach(b => b.classList.toggle("ativo", b === botao));
      renderizar();
    });
  });
}

function produtosFiltrados() {
  const termo = termoBusca.trim().toLowerCase();
  return produtos.filter(p => {
    const passaCategoria = categoriaAtiva === "Todos" || p.categoria === categoriaAtiva;
    const passaBusca = !termo ||
      p.nome.toLowerCase().includes(termo) ||
      p.descricao.toLowerCase().includes(termo) ||
      p.categoria.toLowerCase().includes(termo);
    return passaCategoria && passaBusca;
  });
}

function formatarPreco(valor) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function botaoCompra(p) {
  if (MODO_LOCAL) {
    return `<button type="button" class="btn-comprar" disabled>Compra só no site publicado</button>`;
  }
  if (!(p.estoque > 0)) {
    return `<button type="button" class="btn-comprar" disabled>Esgotado</button>`;
  }
  return `<button type="button" class="btn-comprar" data-id="${p.id}">Comprar</button>`;
}

function avisoEstoque(p) {
  return p.estoque > 0 && p.estoque <= 5
    ? `<p class="card-estoque">Últimas ${p.estoque} unidades</p>`
    : "";
}

function cartaoProduto(p) {
  const imagemProduto = IMAGENS_PRODUTOS[p.icone] ?? IMAGENS_PRODUTOS.corrida;
  return `
    <article class="card" style="--cor-produto:${p.corPrincipal}">
      <div class="card-imagem">
        <img src="${imagemProduto}" alt="Tênis ${p.nome} da categoria ${p.categoria}" loading="lazy">
      </div>
      <div class="card-corpo">
        <span class="card-categoria">${p.categoria} · ${p.genero}</span>
        <h2 class="card-nome">${p.nome}</h2>
        <p class="card-descricao">${p.descricao}</p>
        <ul class="card-destaques">
          ${p.destaques.map(d => `<li>${d}</li>`).join("")}
        </ul>
        ${avisoEstoque(p)}
        <p class="card-preco">${formatarPreco(p.preco)}</p>
        ${botaoCompra(p)}
      </div>
    </article>
  `;
}

function renderizar() {
  const lista = produtosFiltrados();

  el.contador.textContent = lista.length === produtos.length
    ? `${produtos.length} tênis no catálogo`
    : `${lista.length} de ${produtos.length} tênis`;

  el.vazio.hidden = lista.length > 0;
  el.vitrine.innerHTML = lista.map(cartaoProduto).join("");
}

// ---------------------------------------------------------------
// Compra
// ---------------------------------------------------------------

function abrirCompra(id) {
  produtoEmCompra = produtos.find(p => p.id === id);
  if (!produtoEmCompra) return;

  el.form.reset();
  el.form.elements.quantidade.max = Math.min(10, produtoEmCompra.estoque);
  el.titulo.textContent = produtoEmCompra.nome;
  el.resumo.textContent = `${formatarPreco(produtoEmCompra.preco)} por unidade · ${produtoEmCompra.estoque} em estoque`;
  el.status.textContent = "";
  el.enviar.disabled = false;
  el.dialogo.showModal();
}

const esperar = (ms) => new Promise(resolve => setTimeout(resolve, ms));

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

async function enviarPedido(evento) {
  evento.preventDefault();
  el.enviar.disabled = true;
  el.status.textContent = "Enviando pedido…";

  try {
    const dados = new FormData(el.form);
    const resposta = await fetch(`${API_BASE}/pedidos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cliente: { nome: dados.get("nome"), email: dados.get("email") },
        itens: [{ produtoId: produtoEmCompra.id, quantidade: Number(dados.get("quantidade")) }],
      }),
    });
    const corpo = await resposta.json();
    if (!resposta.ok) throw new Error(corpo.erro ?? `HTTP ${resposta.status}`);

    // Resposta 202: o back-end recebeu. O resto acontece por eventos.
    el.status.textContent = "Pedido recebido! Confirmando estoque…";
    const pedido = await aguardarConfirmacao(corpo.pedidoId);
    el.status.textContent = textoResultado(pedido);
    await atualizarEstoque();
  } catch (erro) {
    el.status.textContent = `Não foi possível concluir: ${erro.message}`;
    el.enviar.disabled = false; // permite tentar de novo
  }
}

// Um único ouvinte na vitrine atende todos os botões "Comprar" (os cards são redesenhados a cada filtro).
el.vitrine.addEventListener("click", (e) => {
  const botao = e.target.closest(".btn-comprar");
  if (botao && !botao.disabled) abrirCompra(botao.dataset.id);
});

el.form.addEventListener("submit", enviarPedido);
el.fechar.addEventListener("click", () => el.dialogo.close());

// debounce simples pra não re-renderizar a cada tecla digitada
let temporizador;
el.busca.addEventListener("input", (e) => {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => {
    termoBusca = e.target.value;
    renderizar();
  }, 150);
});

carregarCatalogo();
