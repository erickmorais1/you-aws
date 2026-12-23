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
  botaoIa: document.getElementById("btn-busca-ia"),
};

let produtos = [];          // catálogo completo, como veio da API
let categoriaAtiva = "Todos";
let termoBusca = "";
let idsSemanticos = null;   // ids na ordem devolvida pela busca inteligente (null = filtro de texto normal)
let mensagemBusca = "";     // aviso da busca inteligente (carregando, erro...)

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
  if (idsSemanticos) {
    const porId = new Map(produtos.map(p => [p.id, p]));
    return idsSemanticos
      .map(id => porId.get(id))
      .filter(p => p && (categoriaAtiva === "Todos" || p.categoria === categoriaAtiva));
  }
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
  const paginaDoProduto = `tenis-${encodeURIComponent(p.id)}.html`;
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

  if (mensagemBusca) {
    el.contador.textContent = mensagemBusca;
  } else if (idsSemanticos) {
    el.contador.textContent = `${lista.length} mais parecido${lista.length === 1 ? "" : "s"} com “${termoBusca}”, do mais ao menos relevante`;
  } else {
    el.contador.textContent = lista.length === produtos.length
      ? `${produtos.length} tênis no catálogo`
      : `${lista.length} de ${produtos.length} tênis`;
  }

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
    idsSemanticos = null;   // digitando de novo: volta ao filtro de texto
    mensagemBusca = "";
    renderizar();
  }, 150);
});

// Busca inteligente: a API compara o sentido da frase com o de cada tênis (embeddings do Bedrock).
async function buscarComIA() {
  const consulta = el.busca.value.trim();
  clearTimeout(temporizador);
  if (!produtos.length) return;
  termoBusca = consulta;

  if (consulta.length < 2) {
    idsSemanticos = null;
    mensagemBusca = "Escreva pelo menos 2 letras para usar a busca inteligente.";
  } else if (MODO_LOCAL) {
    idsSemanticos = null;
    mensagemBusca = "A busca inteligente só funciona no site publicado. Mostrando a busca por texto.";
  } else {
    el.botaoIa.disabled = true;
    el.contador.textContent = "Buscando…";
    try {
      const resposta = await fetch(`${API_BASE}/busca?q=${encodeURIComponent(consulta)}`);
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
      idsSemanticos = (await resposta.json()).resultados.map(r => r.id);
      mensagemBusca = "";
    } catch (erro) {
      console.error("Falha na busca inteligente:", erro);
      idsSemanticos = null;
      mensagemBusca = "A busca inteligente não respondeu agora. Mostrando a busca por texto.";
    } finally {
      el.botaoIa.disabled = false;
    }
  }
  renderizar();
}

el.botaoIa.addEventListener("click", buscarComIA);
el.busca.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); buscarComIA(); }
});

Carrinho.iniciar({ atualizarCatalogo: atualizarEstoque });
carregarCatalogo();
