/**
 * YOU — app.js
 *
 * Ideia central (headless commerce em miniatura):
 * o HTML não conhece nenhum produto. Quem monta a vitrine é este arquivo,
 * lendo data/products.json via fetch. Trocar o catálogo = trocar o JSON,
 * zero toque no HTML.
 */

const CATALOGO_URL = "data/products.json";

// Ícones SVG simples por categoria — evita depender de imagens externas
// (nenhuma requisição de imagem = menos peso de página = Lighthouse melhor).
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
};

let produtos = [];          // catálogo completo, como veio do JSON
let categoriaAtiva = "Todos";
let termoBusca = "";

async function carregarCatalogo() {
  try {
    const resposta = await fetch(CATALOGO_URL);
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    produtos = await resposta.json();
    montarFiltros(produtos);
    renderizar();
  } catch (erro) {
    el.vitrine.innerHTML = `<p class="erro">Não deu pra carregar o catálogo agora (${erro.message}). Recarrega a página?</p>`;
    console.error("Falha ao buscar products.json:", erro);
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

function cartaoProduto(p) {
  const svgConteudo = ICONES[p.icone] ?? ICONES.corrida;
  return `
    <article class="card" style="--cor-produto:${p.corPrincipal}">
      <div class="card-icone" aria-hidden="true">
        <svg viewBox="0 0 48 40" xmlns="http://www.w3.org/2000/svg" fill="${p.corPrincipal}">
          ${svgConteudo}
        </svg>
      </div>
      <div class="card-corpo">
        <span class="card-categoria">${p.categoria} · ${p.genero}</span>
        <h2 class="card-nome">${p.nome}</h2>
        <p class="card-descricao">${p.descricao}</p>
        <ul class="card-destaques">
          ${p.destaques.map(d => `<li>${d}</li>`).join("")}
        </ul>
        <p class="card-preco">${formatarPreco(p.preco)}</p>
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
