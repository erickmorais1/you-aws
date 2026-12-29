import { beforeEach, describe, expect, it } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, BatchGetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';

// A Lambda lê as variáveis de ambiente quando é carregada, então elas vêm antes do import.
process.env.TABELA_PRODUTOS = 'produtos-teste';
process.env.TABELA_PEDIDOS = 'pedidos-teste';
process.env.BARRAMENTO = 'barramento-teste';

const ddb = mockClient(DynamoDBDocumentClient);
const eventos = mockClient(EventBridgeClient);
const { handler } = await import('../../lambdas/criar-pedido/index.mjs');

const voaRunner = { id: 'corrida-01', nome: 'Voa Runner', preco: 349.9 };
const becoSkate = { id: 'skate-01', nome: 'Beco Skate', preco: 299.9 };
const cliente = { nome: 'Erick', email: 'erick@exemplo.com' };

const requisicao = (corpo) => ({ body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) });
const catalogo = (...produtos) => ddb.on(BatchGetCommand).resolves({ Responses: { 'produtos-teste': produtos } });
const corpoDe = (resposta) => JSON.parse(resposta.body);

beforeEach(() => {
  ddb.reset();
  eventos.reset();
  ddb.on(PutCommand).resolves({});
  ddb.on(UpdateCommand).resolves({});
  eventos.on(PutEventsCommand).resolves({ FailedEntryCount: 0 });
  catalogo(voaRunner);
});

describe('criar-pedido: validação (erros 400)', () => {
  it('rejeita JSON inválido', async () => {
    const r = await handler(requisicao('{ isso não é json'));
    expect(r.statusCode).toBe(400);
    expect(corpoDe(r).erro).toBe('JSON inválido');
  });

  it('rejeita e-mail inválido', async () => {
    const r = await handler(requisicao({ cliente: { nome: 'Erick', email: 'sem-arroba' }, itens: [{ produtoId: 'corrida-01', quantidade: 1 }] }));
    expect(r.statusCode).toBe(400);
    expect(corpoDe(r).erro).toBe('E-mail inválido');
  });

  it('rejeita pedido sem nome do cliente', async () => {
    const r = await handler(requisicao({ cliente: { nome: '  ', email: 'erick@exemplo.com' }, itens: [{ produtoId: 'corrida-01', quantidade: 1 }] }));
    expect(r.statusCode).toBe(400);
  });

  it('rejeita pedido sem itens', async () => {
    const r = await handler(requisicao({ cliente, itens: [] }));
    expect(r.statusCode).toBe(400);
  });

  it.each([0, 11, 1.5, '2'])('rejeita quantidade inválida (%s)', async (quantidade) => {
    const r = await handler(requisicao({ cliente, itens: [{ produtoId: 'corrida-01', quantidade }] }));
    expect(r.statusCode).toBe(400);
  });

  it('rejeita produto que não existe no catálogo', async () => {
    catalogo(); // o banco não devolve nada
    const r = await handler(requisicao({ cliente, itens: [{ produtoId: 'nao-existe', quantidade: 1 }] }));
    expect(r.statusCode).toBe(400);
    expect(corpoDe(r).erro).toBe('Produto inexistente');
    expect(ddb.commandCalls(PutCommand)).toHaveLength(0); // nada foi gravado
    expect(eventos.commandCalls(PutEventsCommand)).toHaveLength(0); // nenhum evento publicado
  });
});

describe('criar-pedido: pedido válido', () => {
  it('grava o pedido como PENDENTE e responde 202 na hora', async () => {
    const r = await handler(requisicao({ cliente, itens: [{ produtoId: 'corrida-01', quantidade: 2 }] }));

    expect(r.statusCode).toBe(202);
    expect(r.headers['Content-Type']).toContain('charset=utf-8');
    const corpo = corpoDe(r);
    expect(corpo.status).toBe('PENDENTE');
    expect(corpo.pedidoId).toMatch(/^[0-9a-f-]{36}$/);

    const gravado = ddb.commandCalls(PutCommand)[0].args[0].input;
    expect(gravado.TableName).toBe('pedidos-teste');
    expect(gravado.Item).toMatchObject({ pedidoId: corpo.pedidoId, status: 'PENDENTE', total: 699.8 });
    expect(gravado.Item.itens).toEqual([{ produtoId: 'corrida-01', nome: 'Voa Runner', quantidade: 2, precoUnitario: 349.9 }]);
  });

  it('usa o preço do banco e ignora o preço enviado pelo cliente', async () => {
    await handler(requisicao({ cliente, itens: [{ produtoId: 'corrida-01', quantidade: 1, preco: 0.01, precoUnitario: 0.01 }], total: 0.01 }));
    const gravado = ddb.commandCalls(PutCommand)[0].args[0].input.Item;
    expect(gravado.total).toBe(349.9);
    expect(gravado.itens[0].precoUnitario).toBe(349.9);
  });

  it('soma itens de produtos diferentes', async () => {
    catalogo(voaRunner, becoSkate);
    await handler(requisicao({ cliente, itens: [{ produtoId: 'corrida-01', quantidade: 1 }, { produtoId: 'skate-01', quantidade: 2 }] }));
    expect(ddb.commandCalls(PutCommand)[0].args[0].input.Item.total).toBe(949.7);
  });

  it('junta itens repetidos do mesmo produto', async () => {
    await handler(requisicao({ cliente, itens: [{ produtoId: 'corrida-01', quantidade: 2 }, { produtoId: 'corrida-01', quantidade: 3 }] }));

    const busca = ddb.commandCalls(BatchGetCommand)[0].args[0].input;
    expect(busca.RequestItems['produtos-teste'].Keys).toEqual([{ id: 'corrida-01' }]); // uma chave só
    const gravado = ddb.commandCalls(PutCommand)[0].args[0].input.Item;
    expect(gravado.itens[0].quantidade).toBe(5);
  });

  it('publica o evento PedidoCriado no barramento', async () => {
    const r = await handler(requisicao({ cliente, itens: [{ produtoId: 'corrida-01', quantidade: 2 }] }));

    expect(eventos.commandCalls(PutEventsCommand)).toHaveLength(1);
    const entrada = eventos.commandCalls(PutEventsCommand)[0].args[0].input.Entries[0];
    expect(entrada).toMatchObject({ EventBusName: 'barramento-teste', Source: 'you.pedidos', DetailType: 'PedidoCriado' });
    expect(JSON.parse(entrada.Detail)).toEqual({
      pedidoId: corpoDe(r).pedidoId,
      total: 699.8,
      itens: [{ produtoId: 'corrida-01', quantidade: 2 }], // o evento leva só o necessário
    });
  });
});

describe('criar-pedido: falha ao publicar o evento', () => {
  it('responde 502 e marca o pedido como FALHOU (em vez de deixá-lo PENDENTE para sempre)', async () => {
    eventos.on(PutEventsCommand).resolves({ FailedEntryCount: 1 });

    const r = await handler(requisicao({ cliente, itens: [{ produtoId: 'corrida-01', quantidade: 1 }] }));

    expect(r.statusCode).toBe(502);
    const atualizacao = ddb.commandCalls(UpdateCommand)[0].args[0].input;
    expect(atualizacao.TableName).toBe('pedidos-teste');
    expect(atualizacao.ExpressionAttributeValues[':s']).toBe('FALHOU');
  });
});
