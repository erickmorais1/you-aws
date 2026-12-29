import { describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import { abrirPagina, catalogoBase } from './ajuda.mjs';

describe('vitrine', () => {
  it('mostra os 6 tênis lidos da API', async () => {
    const { doc, chamadas } = await abrirPagina('index.html');
    expect(doc.querySelectorAll('.card')).toHaveLength(6);
    expect(chamadas[0]).toBe('GET /api/produtos');
    expect(doc.getElementById('contador').textContent).toBe('6 tênis no catálogo');
  });

  it('mostra em cada card a foto do próprio produto (associada pelo campo "icone")', async () => {
    const { doc } = await abrirPagina('index.html');
    for (const produto of catalogoBase) {
      const card = [...doc.querySelectorAll('.card')].find((c) => c.querySelector('.card-nome').textContent.trim() === produto.nome);
      const foto = card.querySelector('.card-imagem img');
      expect(foto.getAttribute('src')).toBe(`images/products/${produto.icone}.webp`);
      expect(foto.getAttribute('alt')).toContain(produto.nome); // texto alternativo (acessibilidade)
    }
  });

  it('o nome e a foto levam à página do produto', async () => {
    const { doc } = await abrirPagina('index.html');
    const card = [...doc.querySelectorAll('.card')].find((c) => c.textContent.includes('Voa Runner'));
    expect(card.querySelector('.card-nome a').getAttribute('href')).toBe('tenis-corrida-01.html');
    expect(card.querySelector('a.card-imagem').getAttribute('href')).toBe('tenis-corrida-01.html');
  });

  it('tem o botão "Adicionar ao carrinho", e "Esgotado" quando acabou', async () => {
    const { doc } = await abrirPagina('index.html', { estoques: { 'social-01': 0 } });
    const botoes = [...doc.querySelectorAll('.btn-comprar')];
    expect(botoes.filter((b) => !b.disabled).every((b) => b.textContent === 'Adicionar ao carrinho')).toBe(true);
    expect(botoes.filter((b) => b.disabled)).toHaveLength(1);
    expect(doc.body.textContent).toContain('Esgotado');
  });

  it('avisa quando restam poucas unidades', async () => {
    const { doc } = await abrirPagina('index.html', { estoques: { 'trilha-01': 3 } });
    expect(doc.body.textContent).toContain('Últimas 3 unidades');
  });

  it('filtra por categoria e pela busca (os dois juntos)', async () => {
    const { doc, w } = await abrirPagina('index.html');
    doc.querySelector('[data-categoria="Corrida"]').click();
    expect(doc.querySelectorAll('.card')).toHaveLength(1);
    expect(doc.getElementById('contador').textContent).toBe('1 de 6 tênis');

    doc.querySelector('[data-categoria="Todos"]').click();
    const busca = doc.getElementById('busca');
    busca.value = 'skate';
    busca.dispatchEvent(new w.Event('input'));
    await vi.waitFor(() => expect(doc.querySelectorAll('.card')).toHaveLength(1));
  });

  it('mostra a mensagem de "nenhum tênis" quando a busca não acha nada', async () => {
    const { doc, w } = await abrirPagina('index.html');
    const busca = doc.getElementById('busca');
    busca.value = 'xyzxyz';
    busca.dispatchEvent(new w.Event('input'));
    await vi.waitFor(() => expect(doc.getElementById('vazio').hidden).toBe(false));
    expect(doc.querySelectorAll('.card')).toHaveLength(0);
  });

  it('adia o carregamento das imagens (loading="lazy")', async () => {
    const { doc } = await abrirPagina('index.html');
    const carregamentos = [...doc.querySelectorAll('.card-imagem img')].map((i) => i.getAttribute('loading'));
    expect(carregamentos.every((c) => c === 'lazy')).toBe(true);
  });

  it('tem o menu com o link "Como fiz" e o botão do carrinho', async () => {
    const { doc } = await abrirPagina('index.html');
    expect(doc.querySelector('.menu a').getAttribute('href')).toBe('como-fiz.html');
    expect(doc.getElementById('btn-carrinho')).not.toBeNull();
  });

  it('mostra mensagem de erro quando a API não responde', async () => {
    // reabre a página com uma API que falha
    const { JSDOM } = await import('jsdom');
    const { lerSite } = await import('./ajuda.mjs');
    const dom = new JSDOM(lerSite('index.html'), {
      url: 'https://loja.exemplo.com/index.html',
      runScripts: 'dangerously',
      beforeParse(w) {
        w.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
        w.HTMLDialogElement.prototype.showModal = function () {};
      },
    });
    for (const nome of ['comum', 'carrinho', 'app']) {
      const s = dom.window.document.createElement('script');
      s.textContent = lerSite(`js/${nome}.js`);
      dom.window.document.body.appendChild(s);
    }
    await vi.waitFor(() => expect(dom.window.document.querySelector('.erro')?.textContent).toContain('HTTP 500'));
  });
});
