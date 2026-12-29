/**
 * YOU — comum.js
 *
 * O que as páginas (vitrine, produto e carrinho) compartilham:
 * endereço da API, fotos dos produtos, formato do preço e a busca do catálogo.
 */

const API_BASE = "/api";

// Rodando no IntelliJ (localhost) não existe API: usa o JSON local só para ver o layout.
const MODO_LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const CATALOGO_URL = MODO_LOCAL ? "data/products.json" : `${API_BASE}/produtos`;

// A API aceita no máximo 10 unidades de cada produto por pedido.
const LIMITE_POR_ITEM = 10;

// Fotografias locais dos produtos, associadas pela categoria do catálogo.
const IMAGENS_PRODUTOS = {
  corrida: "images/products/corrida.webp",
  social: "images/products/social.webp",
  trilha: "images/products/trilha.webp",
  skate: "images/products/skate.webp",
  volei: "images/products/volei.webp",
  basquete: "images/products/basquete.webp"
};

function imagemDoProduto(p) {
  return IMAGENS_PRODUTOS[p.icone] ?? IMAGENS_PRODUTOS.corrida;
}

function formatarPreco(valor) {
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// A Lambda do catálogo guarda a lista por 30 s. Depois de uma compra, a URL ganha um
// parâmetro novo ("?atualizar=<hora>") para furar esse cache e mostrar o estoque atual.
async function buscarProdutos(furarCache = false) {
  const url = furarCache ? `${CATALOGO_URL}?atualizar=${Date.now()}` : CATALOGO_URL;
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
  return resposta.json();
}
