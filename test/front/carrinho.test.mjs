import { describe, expect, it, vi } from 'vitest';
import { abrirPagina, botaoDoProduto, carrinhoNoNavegador, contador, enviarPedido } from './ajuda.mjs';

const adicionar = (doc, id, vezes = 1) => { for (let i = 0; i < vezes; i++) botaoDoProduto(doc, id).click(); };
const abrirCarrinho = (doc) => doc.getElementById('btn-carrinho').click();
const linhas = (doc) => [...doc.querySelectorAll('.carrinho-item')];
const linhaDe = (doc, nome) => linhas(doc).find((l) => l.textContent.includes(nome));

describe('carrinho: adicionar', () => {
  it('adiciona o tênis, mostra o contador e avisa na tela', async () => {
    const { doc, w } = await abrirPagina('index.html');
    expect(contador(doc).hidden).toBe(true); // vazio: o contador fica escondido

    adicionar(doc, 'corrida-01');

    expect(contador(doc).hidden).toBe(false);
    expect(contador(doc).textContent).toBe('1');
    expect(doc.getElementById('btn-carrinho').getAttribute('aria-label')).toBe('Abrir carrinho, 1 item');
    expect(doc.getElementById('aviso').textContent).toBe('Voa Runner adicionado ao carrinho.');
    expect(carrinhoNoNavegador(w)).toEqual({ 'corrida-01': 1 });
  });

  it('soma unidades do mesmo tênis e para no estoque', async () => {
    const { doc } = await abrirPagina('index.html', { estoques: { 'corrida-01': 2 } });
    adicionar(doc, 'corrida-01', 3);
    expect(contador(doc).textContent).toBe('2');
    expect(doc.getElementById('aviso').textContent).toContain('máximo disponível de Voa Runner');
  });

  it('respeita o limite de 10 unidades por produto (limite da API)', async () => {
    const { doc } = await abrirPagina('index.html');
    adicionar(doc, 'skate-01', 12);
    expect(contador(doc).textContent).toBe('10');
  });
});

describe('carrinho: guardado no navegador', () => {
  it('os itens continuam quando a página é aberta de novo', async () => {
    const { doc } = await abrirPagina('index.html', { carrinhoSalvo: { 'corrida-01': 2, 'skate-01': 1 } });
    expect(contador(doc).textContent).toBe('3');
  });

  it('ignora dados corrompidos e começa vazio', async () => {
    const { doc } = await abrirPagina('index.html', { carrinhoSalvo: '{{{ isso não é json' });
    expect(contador(doc).hidden).toBe(true);
  });

  it('ignora quantidades inválidas guardadas', async () => {
    const { doc } = await abrirPagina('index.html', { carrinhoSalvo: { 'corrida-01': -3, 'skate-01': 'muitas', 'social-01': 2.5 } });
    expect(contador(doc).hidden).toBe(true);
  });

  it('remove o que saiu do catálogo ou esgotou, e limpa o que estava guardado', async () => {
    const { doc, w } = await abrirPagina('index.html', {
      carrinhoSalvo: { 'inexistente-99': 2, 'social-01': 1, 'corrida-01': 1 },
      estoques: { 'social-01': 0 },
    });
    expect(contador(doc).textContent).toBe('1');
    expect(carrinhoNoNavegador(w)).toEqual({ 'corrida-01': 1 });
  });

  it('ajusta a quantidade ao estoque atual', async () => {
    const { doc } = await abrirPagina('index.html', { carrinhoSalvo: { 'trilha-01': 5 }, estoques: { 'trilha-01': 3 } });
    expect(contador(doc).textContent).toBe('3');
  });
});

describe('carrinho: janela', () => {
  it('lista os itens, os subtotais e o total', async () => {
    const { doc } = await abrirPagina('index.html');
    adicionar(doc, 'corrida-01', 2);
    adicionar(doc, 'skate-01');
    abrirCarrinho(doc);

    expect(doc.getElementById('dialogo-carrinho').hasAttribute('open')).toBe(true);
    expect(linhas(doc)).toHaveLength(2);
    expect(linhaDe(doc, 'Voa Runner').querySelector('output').textContent).toBe('2');
    expect(linhaDe(doc, 'Voa Runner').querySelector('.carrinho-subtotal').textContent).toMatch(/R\$\s699,80/);
    expect(doc.getElementById('carrinho-total').textContent).toMatch(/R\$\s999,70/);
  });

  it('mostra "vazio" e não deixa finalizar com o carrinho vazio', async () => {
    const { doc } = await abrirPagina('index.html');
    abrirCarrinho(doc);
    expect(doc.getElementById('carrinho-vazio').hidden).toBe(false);
    expect(doc.getElementById('carrinho-campos').hidden).toBe(true);
    expect(doc.getElementById('carrinho-finalizar').disabled).toBe(true);
  });

  it('os botões +, − e × mudam o carrinho', async () => {
    const { doc } = await abrirPagina('index.html');
    adicionar(doc, 'corrida-01');
    adicionar(doc, 'skate-01');
    abrirCarrinho(doc);

    linhaDe(doc, 'Voa Runner').querySelector('[data-acao="mais"]').click();
    expect(contador(doc).textContent).toBe('3');

    linhaDe(doc, 'Voa Runner').querySelector('[data-acao="menos"]').click();
    linhaDe(doc, 'Voa Runner').querySelector('[data-acao="menos"]').click(); // chega a zero: sai do carrinho
    expect(linhaDe(doc, 'Voa Runner')).toBeUndefined();
    expect(contador(doc).textContent).toBe('1');

    linhaDe(doc, 'Beco Skate').querySelector('[data-acao="remover"]').click();
    expect(linhas(doc)).toHaveLength(0);
    expect(contador(doc).hidden).toBe(true);
    expect(doc.getElementById('carrinho-vazio').hidden).toBe(false);
  });

  it('desativa o + quando chega ao estoque', async () => {
    const { doc } = await abrirPagina('index.html', { estoques: { 'corrida-01': 2 } });
    adicionar(doc, 'corrida-01', 2);
    abrirCarrinho(doc);
    expect(linhaDe(doc, 'Voa Runner').querySelector('[data-acao="mais"]').disabled).toBe(true);
  });

  it('fecha com "Continuar comprando" e com o ×', async () => {
    const { doc } = await abrirPagina('index.html');
    abrirCarrinho(doc);
    doc.getElementById('carrinho-continuar').click();
    expect(doc.getElementById('dialogo-carrinho').hasAttribute('open')).toBe(false);
    abrirCarrinho(doc);
    doc.getElementById('carrinho-fechar').click();
    expect(doc.getElementById('dialogo-carrinho').hasAttribute('open')).toBe(false);
  });
});

describe('carrinho: finalizar o pedido', () => {
  it('envia todos os tênis num único pedido', async () => {
    const { doc, w, postagens } = await abrirPagina('index.html');
    adicionar(doc, 'corrida-01', 2);
    adicionar(doc, 'skate-01');
    abrirCarrinho(doc);
    enviarPedido(w, doc, { nome: 'Maria', email: 'maria@exemplo.com' });

    await vi.waitFor(() => expect(postagens).toHaveLength(1));
    expect(postagens[0].cliente).toEqual({ nome: 'Maria', email: 'maria@exemplo.com' });
    expect(postagens[0].itens).toEqual([
      { produtoId: 'corrida-01', quantidade: 2 },
      { produtoId: 'skate-01', quantidade: 1 },
    ]);
  });

  it('pedido confirmado: esvazia o carrinho, mostra o resultado e atualiza o estoque furando o cache', async () => {
    const { doc, w, chamadas } = await abrirPagina('index.html', { estoques: { 'corrida-01': 6 } });
    adicionar(doc, 'corrida-01', 2);
    abrirCarrinho(doc);
    enviarPedido(w, doc);

    await vi.waitFor(() => expect(doc.getElementById('carrinho-status').textContent).toMatch(/^Pedido confirmado! Total R\$\s699,80/));
    expect(contador(doc).hidden).toBe(true);
    expect(carrinhoNoNavegador(w)).toEqual({});
    expect(doc.getElementById('carrinho-finalizar').disabled).toBe(true); // evita pedido duplicado

    expect(chamadas.some((c) => c.startsWith('GET /api/produtos?atualizar='))).toBe(true);
    await vi.waitFor(() => expect(doc.body.textContent).toContain('Últimas 4 unidades')); // 6 − 2 = 4, já na vitrine
  });

  it('acompanha o pedido até sair de pendente', async () => {
    const { doc, w, chamadas } = await abrirPagina('index.html', { consultasAteConfirmar: 2 });
    adicionar(doc, 'corrida-01');
    abrirCarrinho(doc);
    enviarPedido(w, doc);

    await vi.waitFor(() => expect(doc.getElementById('carrinho-status').textContent).toContain('Pedido confirmado!'), { timeout: 5000 });
    expect(chamadas.filter((c) => c === 'GET /api/pedidos/abc-123')).toHaveLength(2);
  });

  it('pedido rejeitado: mantém o carrinho, mostra o motivo e deixa tentar de novo', async () => {
    const { doc, w } = await abrirPagina('index.html', { pedido: 'REJEITADO' });
    adicionar(doc, 'corrida-01', 2);
    abrirCarrinho(doc);
    enviarPedido(w, doc);

    await vi.waitFor(() => expect(doc.getElementById('carrinho-status').textContent).toBe('Pedido não aprovado: Estoque insuficiente.'));
    expect(contador(doc).textContent).toBe('2');
    expect(doc.getElementById('carrinho-finalizar').disabled).toBe(false);
  });

  it('mostra o erro da API e deixa tentar de novo', async () => {
    const { doc, w } = await abrirPagina('index.html');
    adicionar(doc, 'corrida-01');
    abrirCarrinho(doc);
    enviarPedido(w, doc, { nome: 'Erro' });

    await vi.waitFor(() => expect(doc.getElementById('carrinho-status').textContent).toContain('E-mail inválido'));
    expect(doc.getElementById('carrinho-finalizar').disabled).toBe(false);
    expect(contador(doc).textContent).toBe('1'); // o carrinho não se perde
  });
});
