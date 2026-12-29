import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, GetCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';

process.env.TABELA_PRODUTOS = 'produtos-teste';
process.env.TABELA_PEDIDOS = 'pedidos-teste';

const ddb = mockClient(DynamoDBDocumentClient);
const listar = (await import('../../lambdas/listar-produtos/index.mjs')).handler;
const consultar = (await import('../../lambdas/consultar-pedido/index.mjs')).handler;

// Relógio falso: cada teste começa "1 hora depois" do anterior, então o cache de 30 s
// da Lambda (que vive entre os testes) sempre começa vencido.
let relogio = new Date('2026-01-01T12:00:00Z').getTime();
beforeEach(() => {
  ddb.reset();
  relogio += 60 * 60 * 1000;
  vi.useFakeTimers();
  vi.setSystemTime(relogio);
});
afterEach(() => vi.useRealTimers());

describe('listar-produtos', () => {
  const catalogo = (...ids) => ddb.on(ScanCommand).resolves({ Items: ids.map((id) => ({ id })) });
  const leituras = () => ddb.commandCalls(ScanCommand).length;

  it('devolve o catálogo ordenado por id, em UTF-8', async () => {
    catalogo('skate-01', 'basquete-01', 'corrida-01');

    const r = await listar();

    expect(r.statusCode).toBe(200);
    expect(JSON.parse(r.body).map((p) => p.id)).toEqual(['basquete-01', 'corrida-01', 'skate-01']);
    expect(r.headers['Content-Type']).toBe('application/json; charset=utf-8');
    expect(r.headers['Cache-Control']).toBe('no-store');
    expect(ddb.commandCalls(ScanCommand)[0].args[0].input.TableName).toBe('produtos-teste');
  });

  it('devolve lista vazia quando não há produtos', async () => {
    ddb.on(ScanCommand).resolves({});
    expect(JSON.parse((await listar()).body)).toEqual([]);
  });

  it('guarda o catálogo por 30 s: visitantes seguidos não leem o banco de novo', async () => {
    catalogo('corrida-01');
    await listar();
    vi.advanceTimersByTime(29_000);
    const r = await listar();

    expect(leituras()).toBe(1);
    expect(JSON.parse(r.body)).toEqual([{ id: 'corrida-01' }]);
  });

  it('depois de 30 s lê o banco de novo e mostra o estoque novo', async () => {
    catalogo('corrida-01');
    await listar();
    catalogo('corrida-01', 'skate-01'); // o banco mudou
    vi.advanceTimersByTime(30_000);
    const r = await listar();

    expect(leituras()).toBe(2);
    expect(JSON.parse(r.body)).toHaveLength(2);
  });

  it('pula o cache quando o site pede "?atualizar=..." (depois de uma compra)', async () => {
    catalogo('corrida-01');
    await listar();
    catalogo('corrida-01', 'skate-01');
    const r = await listar({ queryStringParameters: { atualizar: '1767268800000' } });

    expect(leituras()).toBe(2);
    expect(JSON.parse(r.body)).toHaveLength(2);
  });
});

describe('consultar-pedido', () => {
  it('responde 400 sem o id do pedido', async () => {
    expect((await consultar({})).statusCode).toBe(400);
  });

  it('responde 404 para pedido que não existe', async () => {
    ddb.on(GetCommand).resolves({});
    const r = await consultar({ pathParameters: { id: 'nao-existe' } });
    expect(r.statusCode).toBe(404);
    expect(JSON.parse(r.body).erro).toBe('Pedido não encontrado');
  });

  it('devolve o pedido sem expor o e-mail do cliente', async () => {
    ddb.on(GetCommand).resolves({
      Item: { pedidoId: 'p-1', status: 'CONFIRMADO', total: 349.9, cliente: { nome: 'Erick', email: 'erick@exemplo.com' } },
    });

    const r = await consultar({ pathParameters: { id: 'p-1' } });

    expect(r.statusCode).toBe(200);
    const corpo = JSON.parse(r.body);
    expect(corpo).toMatchObject({ pedidoId: 'p-1', status: 'CONFIRMADO', total: 349.9, cliente: { nome: 'Erick' } });
    expect(r.body).not.toContain('erick@exemplo.com');
  });
});
