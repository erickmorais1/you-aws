// GET /api/produtos  — SÍNCRONO: o cliente precisa da lista para desenhar a vitrine.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand } from '@aws-sdk/lib-dynamodb';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const resposta = (status, corpo) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(corpo),
});

export const handler = async () => {
  // O catálogo tem poucos itens, então um Scan resolve (sem paginação).
  const { Items = [] } = await doc.send(
    new ScanCommand({ TableName: process.env.TABELA_PRODUTOS })
  );
  Items.sort((a, b) => a.id.localeCompare(b.id));
  return resposta(200, Items);
};
