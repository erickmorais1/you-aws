// GET /api/produtos  — SÍNCRONO: o cliente precisa da lista para desenhar a vitrine.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand } from '@aws-sdk/lib-dynamodb';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const resposta = (status, corpo) => ({
  statusCode: status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', // o cache é feito aqui na Lambda, não no navegador
  },
  body: JSON.stringify(corpo),
});

// Cache do catálogo: guarda a lista por 30 s na memória da Lambda. Enquanto a função
// continua "quente", visitantes seguidos não geram novas leituras no DynamoDB.
// Quem chega com "?atualizar=..." (o site faz isso depois de uma compra) pula o cache
// e vê o estoque atual. A validação do estoque acontece sempre no servidor, então um
// número velho na tela nunca permite vender o que não existe.
const VALIDADE_CACHE_MS = 30_000;
let cache = { produtos: null, expiraEm: 0 };

export const handler = async (event = {}) => {
  const pularCache = Boolean(event.queryStringParameters?.atualizar);
  const agora = Date.now();

  if (pularCache || !cache.produtos || agora >= cache.expiraEm) {
    // O catálogo tem poucos itens, então um Scan resolve (sem paginação).
    const { Items = [] } = await doc.send(
      new ScanCommand({ TableName: process.env.TABELA_PRODUTOS })
    );
    Items.sort((a, b) => a.id.localeCompare(b.id));
    cache = { produtos: Items, expiraEm: agora + VALIDADE_CACHE_MS };
  }

  return resposta(200, cache.produtos);
};
