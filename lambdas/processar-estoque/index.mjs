// ASSÍNCRONO: acionada pela fila SQS (que recebe o evento PedidoCriado do EventBridge).
// Baixa o estoque e confirma o pedido numa única transação do DynamoDB:
// ou tudo acontece, ou nada acontece.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const { TABELA_PRODUTOS, TABELA_PEDIDOS } = process.env;

async function rejeitar(pedidoId, motivo) {
  try {
    await doc.send(new UpdateCommand({
      TableName: TABELA_PEDIDOS,
      Key: { pedidoId },
      UpdateExpression: 'SET #s = :rej, motivo = :m, atualizadoEm = :agora',
      ConditionExpression: '#s = :pendente',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: {
        ':rej': 'REJEITADO', ':m': motivo, ':pendente': 'PENDENTE', ':agora': new Date().toISOString(),
      },
    }));
  } catch (e) {
    if (e.name !== 'ConditionalCheckFailedException') throw e; // já tinha sido tratado
  }
}

async function processar({ pedidoId, itens }) {
  try {
    await doc.send(new TransactWriteCommand({
      TransactItems: [
        // Posição 0: o pedido só muda se ainda estiver PENDENTE (garante idempotência
        // caso a mesma mensagem chegue duas vezes).
        {
          Update: {
            TableName: TABELA_PEDIDOS,
            Key: { pedidoId },
            UpdateExpression: 'SET #s = :ok, atualizadoEm = :agora',
            ConditionExpression: '#s = :pendente',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: {
              ':ok': 'CONFIRMADO', ':pendente': 'PENDENTE', ':agora': new Date().toISOString(),
            },
          },
        },
        // Demais posições: baixa o estoque de cada produto, só se houver o suficiente.
        ...itens.map((i) => ({
          Update: {
            TableName: TABELA_PRODUTOS,
            Key: { id: i.produtoId },
            UpdateExpression: 'SET estoque = estoque - :q',
            ConditionExpression: 'attribute_exists(id) AND estoque >= :q',
            ExpressionAttributeValues: { ':q': i.quantidade },
          },
        })),
      ],
    }));
  } catch (e) {
    if (e.name !== 'TransactionCanceledException') throw e;
    const motivos = e.CancellationReasons ?? [];
    // Pedido já processado antes: nada a fazer.
    if (motivos[0]?.Code === 'ConditionalCheckFailed') return;
    // Algum produto sem estoque suficiente.
    if (motivos.some((m) => m.Code === 'ConditionalCheckFailed')) {
      await rejeitar(pedidoId, 'Estoque insuficiente');
      return;
    }
    throw e; // outra causa (conflito/throttling): o SQS tenta de novo e, esgotadas as tentativas, vai para a DLQ
  }
}

export const handler = async (event) => {
  for (const registro of event.Records) {
    // O corpo da mensagem é o evento do EventBridge inteiro; os dados ficam em "detail".
    const { detail } = JSON.parse(registro.body);
    await processar(detail);
  }
};
