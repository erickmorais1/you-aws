import { beforeEach, describe, expect, it } from 'vitest';
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBDocumentClient, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

process.env.TABELA_PRODUTOS = 'produtos-teste';
process.env.TABELA_PEDIDOS = 'pedidos-teste';

const ddb = mockClient(DynamoDBDocumentClient);
const { handler } = await import('../../lambdas/processar-estoque/index.mjs');

const detalhe = {
  pedidoId: 'pedido-1',
  total: 649.7,
  itens: [{ produtoId: 'corrida-01', quantidade: 2 }, { produtoId: 'skate-01', quantidade: 1 }],
};
// Mensagem do SQS: o corpo é o evento inteiro do EventBridge; os dados ficam em "detail".
const mensagem = (...detalhes) => ({ Records: detalhes.map((detail) => ({ body: JSON.stringify({ detail }) })) });
// Erro que o DynamoDB devolve quando uma condição da transação falha.
const transacaoCancelada = (...codigos) =>
  Object.assign(new Error('Transação cancelada'), {
    name: 'TransactionCanceledException',
    CancellationReasons: codigos.map((Code) => ({ Code })),
  });

beforeEach(() => {
  ddb.reset();
  ddb.on(TransactWriteCommand).resolves({});
  ddb.on(UpdateCommand).resolves({});
});

describe('processar-estoque', () => {
  it('confirma o pedido e baixa o estoque numa única transação', async () => {
    await handler(mensagem(detalhe));

    expect(ddb.commandCalls(TransactWriteCommand)).toHaveLength(1);
    const itens = ddb.commandCalls(TransactWriteCommand)[0].args[0].input.TransactItems;
    expect(itens).toHaveLength(3); // 1 atualização do pedido + 2 produtos

    // posição 0: o pedido só muda se ainda estiver PENDENTE
    expect(itens[0].Update).toMatchObject({
      TableName: 'pedidos-teste',
      Key: { pedidoId: 'pedido-1' },
      ConditionExpression: '#s = :pendente',
    });
    expect(itens[0].Update.ExpressionAttributeValues[':ok']).toBe('CONFIRMADO');

    // demais posições: baixa de estoque, só se houver unidades suficientes
    expect(itens[1].Update).toMatchObject({
      TableName: 'produtos-teste',
      Key: { id: 'corrida-01' },
      ConditionExpression: 'attribute_exists(id) AND estoque >= :q',
      ExpressionAttributeValues: { ':q': 2 },
    });
    expect(itens[2].Update.Key).toEqual({ id: 'skate-01' });

    expect(ddb.commandCalls(UpdateCommand)).toHaveLength(0); // ninguém foi rejeitado
  });

  it('rejeita o pedido quando falta estoque (e nada é descontado)', async () => {
    ddb.on(TransactWriteCommand).rejects(transacaoCancelada('None', 'ConditionalCheckFailed', 'None'));

    await handler(mensagem(detalhe));

    const rejeicao = ddb.commandCalls(UpdateCommand)[0].args[0].input;
    expect(rejeicao.TableName).toBe('pedidos-teste');
    expect(rejeicao.ExpressionAttributeValues[':rej']).toBe('REJEITADO');
    expect(rejeicao.ExpressionAttributeValues[':m']).toBe('Estoque insuficiente');
  });

  it('é idempotente: mensagem repetida não desconta o estoque duas vezes', async () => {
    // O pedido (posição 0) já não está PENDENTE: a mensagem já tinha sido processada.
    ddb.on(TransactWriteCommand).rejects(transacaoCancelada('ConditionalCheckFailed', 'None', 'None'));

    await expect(handler(mensagem(detalhe))).resolves.toBeUndefined();
    expect(ddb.commandCalls(UpdateCommand)).toHaveLength(0); // não rejeita nem altera nada
  });

  it('não falha se o pedido já tinha sido tratado quando for rejeitá-lo', async () => {
    ddb.on(TransactWriteCommand).rejects(transacaoCancelada('None', 'ConditionalCheckFailed'));
    ddb.on(UpdateCommand).rejects(Object.assign(new Error('condição'), { name: 'ConditionalCheckFailedException' }));

    await expect(handler(mensagem(detalhe))).resolves.toBeUndefined();
  });

  it('repete erros temporários: a exceção sobe e o SQS tenta de novo (depois, DLQ)', async () => {
    ddb.on(TransactWriteCommand).rejects(Object.assign(new Error('Muitas requisições'), { name: 'ThrottlingException' }));
    await expect(handler(mensagem(detalhe))).rejects.toThrow('Muitas requisições');
  });

  it('trata conflito de transação como erro temporário (não rejeita o pedido)', async () => {
    ddb.on(TransactWriteCommand).rejects(transacaoCancelada('TransactionConflict', 'None', 'None'));

    await expect(handler(mensagem(detalhe))).rejects.toThrow();
    expect(ddb.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  it('processa todas as mensagens do lote', async () => {
    await handler(mensagem(detalhe, { ...detalhe, pedidoId: 'pedido-2' }));
    expect(ddb.commandCalls(TransactWriteCommand)).toHaveLength(2);
  });
});
