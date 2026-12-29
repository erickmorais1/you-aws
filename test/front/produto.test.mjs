import { describe, expect, it, vi } from 'vitest';
import { abrirPagina, carrinhoNoNavegador, contador, enviarPedido } from './ajuda.mjs';

describe('página de produto', () => {
  it('mostra o tênis escolhido pelo id da URL', async () => {
    const { doc } = await abrirPagina('produto.html', { query: '?id=trilha-01' });

    expect(doc.querySelector('#produto h1').textContent).toBe('Rocha Trail');
    expect(doc.querySelector('.produto-preco').textContent).toMatch(/R\$\s549,90/);
    expect(doc.querySelector('.card-categoria').textContent).toBe('Trilha · Unissex');
    expect(doc.querySelectorAll('.card-destaques li')).toHaveLength(3);
    expect(doc.querySelector('.produto-imagem img').getAttribute('src')).toBe('images/products/trilha.webp');
    expect(doc.querySelector('.produto-imagem img').getAttribute('alt')).toContain('Rocha Trail');
    expect(doc.title).toBe('Rocha Trail — YOU');
    expect(doc.querySelector('.produto-estoque').textContent).toBe('Em estoque.');
  });

  it('avisa e oferece o caminho de volta quando o id não existe', async () => {
    const { doc } = await abrirPagina('produto.html', { query: '?id=nao-existe' });
    expect(doc.querySelector('.erro').textContent).toContain('Não encontramos esse tênis');
    expect(doc.querySelector('.erro a').getAttribute('href')).toBe('index.html');
  });

  it('trata a falta do id na URL do mesmo jeito', async () => {
    const { doc } = await abrirPagina('produto.html');
    expect(doc.querySelector('.erro')).not.toBeNull();
  });

  it('não coloca o texto da URL na página (nada de HTML vindo do endereço)', async () => {
    const { doc } = await abrirPagina('produto.html', { query: '?id=<img src=x onerror=alert(1)>' });
    expect(doc.querySelector('#produto img')).toBeNull();
    expect(doc.querySelector('.erro')).not.toBeNull();
  });

  it('adiciona ao carrinho a quantidade escolhida', async () => {
    const { doc, w } = await abrirPagina('produto.html', { query: '?id=corrida-01' });
    const form = doc.getElementById('form-produto');
    form.elements.quantidade.value = '3';
    form.dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true })); // o submit de verdade sobe até o contêiner

    expect(contador(doc).textContent).toBe('3');
    expect(carrinhoNoNavegador(w)).toEqual({ 'corrida-01': 3 });
  });

  it('limita o campo de quantidade ao estoque', async () => {
    const { doc } = await abrirPagina('produto.html', { query: '?id=corrida-01', estoques: { 'corrida-01': 4 } });
    expect(doc.querySelector('input[name="quantidade"]').getAttribute('max')).toBe('4');
    expect(doc.querySelector('.produto-estoque').textContent).toBe('Últimas 4 unidades.');
  });

  it('desativa a compra quando esgotou', async () => {
    const { doc } = await abrirPagina('produto.html', { query: '?id=corrida-01', estoques: { 'corrida-01': 0 } });
    expect(doc.querySelector('.produto-estoque').textContent).toBe('Esgotado no momento.');
    expect(doc.querySelector('#form-produto .btn-comprar').disabled).toBe(true);
    expect(doc.querySelector('#form-produto input').disabled).toBe(true);
  });

  it('depois de comprar, mostra o estoque novo na própria página', async () => {
    const { doc, w } = await abrirPagina('produto.html', { query: '?id=corrida-01', estoques: { 'corrida-01': 7 } });
    const form = doc.getElementById('form-produto');
    form.elements.quantidade.value = '3';
    form.dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true })); // o submit de verdade sobe até o contêiner
    doc.getElementById('btn-carrinho').click();
    enviarPedido(w, doc);

    await vi.waitFor(() => expect(doc.querySelector('.produto-estoque').textContent).toBe('Últimas 4 unidades.')); // 7 − 3
    expect(doc.getElementById('carrinho-status').textContent).toContain('Pedido confirmado!');
  });
});
