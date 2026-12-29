// Ferramentas dos testes do site: abre uma página dentro de uma "janela" de teste (jsdom)
// com uma API falsa no lugar da AWS, e carrega os scripts do site como o navegador faria.
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { expect, vi } from 'vitest';

const site = new URL('../../site/', import.meta.url);
export const lerSite = (caminho) => readFileSync(new URL(caminho, site), 'utf-8');
export const catalogoBase = JSON.parse(lerSite('data/products.json'));

const SCRIPTS = {
  'index.html': ['comum', 'carrinho', 'app'],
  'produto.html': ['comum', 'carrinho', 'produto'],
};

/**
 * Opções:
 *  query                  ex.: "?id=corrida-01"
 *  estoques               estoque de cada produto (padrão 20), ex.: { 'social-01': 0 }
 *  carrinhoSalvo          objeto (ou texto) já guardado no navegador, antes de a página abrir
 *  pedido                 como a API termina o pedido: 'CONFIRMADO' (padrão) ou 'REJEITADO'
 *  consultasAteConfirmar  quantas consultas até o pedido sair de PENDENTE (padrão 1 = na hora)
 */
export async function abrirPagina(arquivo, { query = '', estoques = {}, carrinhoSalvo, pedido = 'CONFIRMADO', consultasAteConfirmar = 1 } = {}) {
  const catalogo = catalogoBase.map((p) => ({ ...p, estoque: estoques[p.id] ?? 20 }));
  const chamadas = [];
  const postagens = [];
  let consultas = 0;
  let estoqueBaixado = false;

  const dom = new JSDOM(lerSite(arquivo), {
    url: `https://loja.exemplo.com/${arquivo}${query}`,
    runScripts: 'dangerously',
    beforeParse(w) {
      const resposta = (ok, status, corpo) => ({ ok, status, json: async () => corpo });

      w.fetch = async (url, opcoes = {}) => {
        const metodo = opcoes.method ?? 'GET';
        chamadas.push(`${metodo} ${url}`);

        if (metodo === 'GET' && url.startsWith('/api/produtos')) {
          return resposta(true, 200, catalogo.map((p) => ({ ...p })));
        }
        if (metodo === 'POST' && url === '/api/pedidos') {
          const corpo = JSON.parse(opcoes.body);
          postagens.push(corpo);
          if (corpo.cliente.nome === 'Erro') return resposta(false, 400, { erro: 'E-mail inválido' });
          return resposta(true, 202, { pedidoId: 'abc-123', status: 'PENDENTE' });
        }
        if (metodo === 'GET' && url === '/api/pedidos/abc-123') {
          consultas++;
          if (consultas < consultasAteConfirmar) return resposta(true, 200, { status: 'PENDENTE' });
          if (pedido === 'REJEITADO') {
            return resposta(true, 200, { pedidoId: 'abc-123', status: 'REJEITADO', motivo: 'Estoque insuficiente' });
          }
          // CONFIRMADO: baixa o estoque, como o servidor faz.
          const itens = postagens.at(-1).itens;
          if (!estoqueBaixado) {
            for (const item of itens) catalogo.find((p) => p.id === item.produtoId).estoque -= item.quantidade;
            estoqueBaixado = true;
          }
          const total = itens.reduce((s, i) => s + catalogo.find((p) => p.id === i.produtoId).preco * i.quantidade, 0);
          return resposta(true, 200, { pedidoId: 'abc-123', status: 'CONFIRMADO', total });
        }
        return resposta(false, 404, {});
      };

      // o jsdom não implementa a janela <dialog>
      w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
      w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };

      if (carrinhoSalvo !== undefined) {
        const texto = typeof carrinhoSalvo === 'string' ? carrinhoSalvo : JSON.stringify(carrinhoSalvo);
        w.localStorage.setItem('you:carrinho', texto);
      }
    },
  });

  const w = dom.window;
  const doc = w.document;
  // Os scripts da página (src) não são baixados pelo jsdom: carrego o conteúdo deles, na mesma ordem do HTML.
  for (const nome of SCRIPTS[arquivo]) {
    const script = doc.createElement('script');
    script.textContent = lerSite(`js/${nome}.js`);
    doc.body.appendChild(script);
  }

  // espera o catálogo chegar da API falsa
  const alvo = arquivo === 'index.html' ? '#filtro-categorias .chip' : '#produto h1, #produto .erro';
  await vi.waitFor(() => expect(doc.querySelectorAll(alvo).length).toBeGreaterThan(0));

  return { w, doc, chamadas, postagens, catalogo };
}

export const botaoDoProduto = (doc, id) => doc.querySelector(`.btn-comprar[data-id="${id}"]`);
export const contador = (doc) => doc.getElementById('carrinho-contagem');
export const carrinhoNoNavegador = (w) => JSON.parse(w.localStorage.getItem('you:carrinho') ?? '{}');

export function enviarPedido(w, doc, { nome = 'Erick', email = 'erick@exemplo.com' } = {}) {
  const campos = doc.getElementById('form-carrinho').elements;
  campos.nome.value = nome;
  campos.email.value = email;
  doc.getElementById('form-carrinho').dispatchEvent(new w.Event('submit', { cancelable: true }));
}
