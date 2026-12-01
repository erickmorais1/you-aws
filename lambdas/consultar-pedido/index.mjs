// GET /api/pedidos/{id} — SÍNCRONO: o front consulta se o pedido já foi confirmado.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const resposta = (status, corpo) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(corpo),
});

export const handler = async (event) => {
  const pedidoId = event.pathParameters?.id;
  if (!pedidoId) return resposta(400, { erro: 'Informe o id do pedido' });

  const { Item } = await doc.send(new GetCommand({
    TableName: process.env.TABELA_PEDIDOS,
    Key: { pedidoId },
  }));
  if (!Item) return resposta(404, { erro: 'Pedido não encontrado' });

  // O e-mail do cliente não volta na resposta.
  const { cliente, ...publico } = Item;
  return resposta(200, { ...publico, cliente: { nome: cliente?.nome } });
};
