// POST /api/pedidos
// Parte SÍNCRONA: valida, calcula o total com o preço do banco, grava o pedido
// como PENDENTE e responde 202 na hora.
// Parte ASSÍNCRONA: publica o evento "PedidoCriado" no EventBridge — quem baixa
// o estoque e quem notifica reagem depois, sem o cliente esperar.
import { randomUUID } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, BatchGetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { EventBridgeClient, PutEventsCommand } from '@aws-sdk/client-eventbridge';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const eventos = new EventBridgeClient({});
const { TABELA_PRODUTOS, TABELA_PEDIDOS, BARRAMENTO } = process.env;

const resposta = (status, corpo) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(corpo),
});

function validar(c) {
  if (!c || typeof c !== 'object') return 'Corpo inválido';
  const nome = c.cliente?.nome;
  const email = c.cliente?.email;
  if (typeof nome !== 'string' || !nome.trim() || nome.length > 100) return 'Informe o nome do cliente';
  if (typeof email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return 'E-mail inválido';
  if (!Array.isArray(c.itens) || c.itens.length < 1 || c.itens.length > 10) return 'Envie de 1 a 10 itens';
  for (const i of c.itens) {
    if (typeof i?.produtoId !== 'string') return 'Item inválido';
    if (!Number.isInteger(i.quantidade) || i.quantidade < 1 || i.quantidade > 10) return 'Quantidade inválida';
  }
  return null;
}

export const handler = async (event) => {
  let corpo;
  try {
    corpo = JSON.parse(event.body ?? '{}');
  } catch {
    return resposta(400, { erro: 'JSON inválido' });
  }
  const erro = validar(corpo);
  if (erro) return resposta(400, { erro });

  // Junta itens repetidos do mesmo produto.
  const qtdPorProduto = new Map();
  for (const i of corpo.itens) {
    qtdPorProduto.set(i.produtoId, (qtdPorProduto.get(i.produtoId) ?? 0) + i.quantidade);
  }
  const ids = [...qtdPorProduto.keys()];

  // O preço vem do banco, nunca do cliente.
  const { Responses } = await doc.send(new BatchGetCommand({
    RequestItems: { [TABELA_PRODUTOS]: { Keys: ids.map((id) => ({ id })) } },
  }));
  const produtos = Responses?.[TABELA_PRODUTOS] ?? [];
  if (produtos.length !== ids.length) return resposta(400, { erro: 'Produto inexistente' });

  const itens = produtos.map((p) => ({
    produtoId: p.id,
    nome: p.nome,
    quantidade: qtdPorProduto.get(p.id),
    precoUnitario: p.preco,
  }));
  const total = Math.round(itens.reduce((s, i) => s + i.precoUnitario * i.quantidade, 0) * 100) / 100;

  const pedidoId = randomUUID();
  await doc.send(new PutCommand({
    TableName: TABELA_PEDIDOS,
    Item: {
      pedidoId,
      status: 'PENDENTE',
      cliente: { nome: corpo.cliente.nome.trim(), email: corpo.cliente.email.trim() },
      itens,
      total,
      criadoEm: new Date().toISOString(),
    },
  }));

  const r = await eventos.send(new PutEventsCommand({
    Entries: [{
      EventBusName: BARRAMENTO,
      Source: 'you.pedidos',
      DetailType: 'PedidoCriado',
      Detail: JSON.stringify({
        pedidoId,
        total,
        itens: itens.map(({ produtoId, quantidade }) => ({ produtoId, quantidade })),
      }),
    }],
  }));

  if (r.FailedEntryCount) {
    // Sem evento ninguém processaria o pedido: marca como falha em vez de deixá-lo PENDENTE para sempre.
    await doc.send(new UpdateCommand({
      TableName: TABELA_PEDIDOS,
      Key: { pedidoId },
      UpdateExpression: 'SET #s = :s, motivo = :m',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: { ':s': 'FALHOU', ':m': 'Falha ao publicar o evento' },
    }));
    return resposta(502, { erro: 'Não foi possível registrar o pedido agora. Tente de novo.' });
  }

  return resposta(202, { pedidoId, status: 'PENDENTE' });
};
