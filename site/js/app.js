/**
 * YOU — app.js (vitrine)
 *
 * Ideia central (headless commerce):
 * o HTML não conhece nenhum produto. Quem monta a vitrine é este arquivo,
 * lendo o catálogo da API (/api/produtos) — que roda em Lambda e lê do DynamoDB.
 *
 * O que as outras páginas também usam está em comum.js (endereço da API, fotos, preço)
 * e a compra fica em carrinho.js: aqui o botão só adiciona o tênis ao carrinho.
 */

const el = {
  vitrine: document.getElementById("vitrine"),
  busca: document.getElementById("busca"),
  filtros: document.getElementById("filtro-categorias"),
  contador: document.getElementById("contador"),
  vazio: document.getElementById("vazio"),
};

let produtos = [];          // catálogo completo, como veio da API
let categoriaAtiva = "Todos";
let termoBusca = "";

async function carregarCatalogo() {
  try {
    produtos = await buscarProdutos();
    Carrinho.definirCatalogo(produtos);
    montarFiltros(produtos);
    renderizar();
  } catch (erro) {
    el.vitrine.innerHTML = `<p class="erro">Não deu pra carregar o catálogo agora (${erro.message}). Recarrega a página?</p>`;
    console.error("Falha ao buscar o catálogo:", erro);
  }
}

// Depois de um pedido, o carrinho chama esta função: busca o catálogo de novo
// (furando o cache), redesenha a vitrine com o estoque novo e devolve a lista.
async function atualizarEstoque() {
  produtos = await buscarProdutos(true);
  renderizar();
  return produtos;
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

function botaoCarrinho(p) {
  if (MODO_LOCAL) {
    return `<button type="button" class="btn-comprar" disabled>Compra só no site publicado</button>`;
  }
  if (!(p.estoque > 0)) {
    return `<button type="button" class="btn-comprar" disabled>Esgotado</button>`;
  }
  return `<button type="button" class="btn-comprar" data-id="${p.id}">Adicionar ao carrinho</button>`;
}

function avisoEstoque(p) {
  return p.estoque > 0 && p.estoque <= 5
    ? `<p class="card-estoque">Últimas ${p.estoque} unidades</p>`
    : "";
}

function cartaoProduto(p) {
  const paginaDoProduto = `produto.html?id=${encodeURIComponent(p.id)}`;
  return `
    <article class="card" style="--cor-produto:${p.corPrincipal}">
      <a class="card-imagem" href="${paginaDoProduto}" tabindex="-1" aria-hidden="true">
        <img src="${imagemDoProduto(p)}" alt="Tênis ${p.nome} da categoria ${p.categoria}" loading="lazy">
      </a>
      <div class="card-corpo">
        <span class="card-categoria">${p.categoria} · ${p.genero}</span>
        <h2 class="card-nome"><a href="${paginaDoProduto}">${p.nome}</a></h2>
        <p class="card-descricao">${p.descricao}</p>
        <ul class="card-destaques">
          ${p.destaques.map(d => `<li>${d}</li>`).join("")}
        </ul>
        ${avisoEstoque(p)}
        <p class="card-preco">${formatarPreco(p.preco)}</p>
        ${botaoCarrinho(p)}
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

// Um único ouvinte na vitrine atende todos os botões (os cards são redesenhados a cada filtro).
el.vitrine.addEventListener("click", (e) => {
  const botao = e.target.closest(".btn-comprar");
  if (botao && !botao.disabled) Carrinho.adicionar(botao.dataset.id);
});

// debounce simples pra não re-renderizar a cada tecla digitada
let temporizador;
el.busca.addEventListener("input", (e) => {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => {
    termoBusca = e.target.value;
    renderizar();
  }, 150);
});

Carrinho.iniciar({ atualizarCatalogo: atualizarEstoque });
carregarCatalogo();
