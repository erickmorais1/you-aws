/**
 * YOU — produto.js (página de um produto: produto.html?id=corrida-01)
 *
 * Usa a mesma lista da API que a vitrine (/api/produtos) e escolhe o tênis pelo "id" da URL.
 * A compra é a do carrinho (carrinho.js): aqui o botão adiciona a quantidade escolhida.
 */

const el = { produto: document.getElementById("produto") };

// Nas páginas estáticas (tenis-<id>.html) o id vem no <body>; em produto.html, na URL.
const idDoProduto = document.body.dataset.id ?? new URLSearchParams(location.search).get("id");
let produto = null;

function mensagemDeEstoque(p) {
  if (MODO_LOCAL) return "Compra só no site publicado.";
  if (!(p.estoque > 0)) return "Esgotado no momento.";
  if (p.estoque <= 5) return `Últimas ${p.estoque} unidades.`;
  return "Em estoque.";
}

function renderizar() {
  const comprar = !MODO_LOCAL && produto.estoque > 0;
  const limite = Math.min(LIMITE_POR_ITEM, produto.estoque ?? LIMITE_POR_ITEM);

  el.produto.innerHTML = `
    <div class="produto-imagem">
      <img src="${imagemDoProduto(produto)}" alt="Tênis ${produto.nome} da categoria ${produto.categoria}" width="900" height="600">
    </div>
    <div class="produto-info" style="--cor-produto:${produto.corPrincipal}">
      <span class="card-categoria">${produto.categoria} · ${produto.genero}</span>
      <h1>${produto.nome}</h1>
      <p class="produto-preco">${formatarPreco(produto.preco)}</p>
      <p class="produto-estoque">${mensagemDeEstoque(produto)}</p>
      <p class="produto-descricao">${produto.descricao}</p>
      <ul class="card-destaques">
        ${produto.destaques.map(d => `<li>${d}</li>`).join("")}
      </ul>
      <form id="form-produto" class="produto-compra">
        <label>Quantidade
          <input type="number" name="quantidade" min="1" max="${Math.max(limite, 1)}" value="1" required ${comprar ? "" : "disabled"}>
        </label>
        <button type="submit" class="btn-comprar" ${comprar ? "" : "disabled"}>${comprar ? "Adicionar ao carrinho" : "Indisponível"}</button>
      </form>
    </div>`;
}

async function carregar() {
  try {
    const lista = await buscarProdutos();
    Carrinho.definirCatalogo(lista);
    produto = lista.find(p => p.id === idDoProduto);

    if (!produto) {
      el.produto.innerHTML = `<p class="erro">Não encontramos esse tênis. <a href="index.html">Voltar à vitrine</a></p>`;
      return;
    }
    document.title = `${produto.nome} — YOU`;
    renderizar();
  } catch (erro) {
    console.error("Falha ao buscar o produto:", erro);
    if (document.body.dataset.id) return; // mantém o conteúdo estático
    el.produto.innerHTML = `<p class="erro">Não deu pra carregar o produto agora (${erro.message}). Recarrega a página?</p>`;
  }
}

// Depois de um pedido, o carrinho chama esta função: busca o catálogo de novo
// (furando o cache), redesenha o produto com o estoque novo e devolve a lista.
async function atualizarEstoque() {
  const lista = await buscarProdutos(true);
  produto = lista.find(p => p.id === idDoProduto) ?? produto;
  renderizar();
  return lista;
}

// O formulário é redesenhado a cada atualização: um ouvinte no contêiner atende o envio.
el.produto.addEventListener("submit", (e) => {
  e.preventDefault();
  const quantidade = Number(new FormData(e.target).get("quantidade"));
  Carrinho.adicionar(produto.id, quantidade);
});

Carrinho.iniciar({ atualizarCatalogo: atualizarEstoque });
carregar();
