// Liga o handler às dependências reais: DynamoDB (produtos e índice de vetores) e Bedrock.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { BedrockRuntimeClient, ConverseCommand, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { criarHandler } from './handler.mjs';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const bedrock = new BedrockRuntimeClient({});
const { TABELA_PRODUTOS, TABELA_INDICE, MODELO_EMBEDDING, MODELO_TEXTO } = process.env;

async function lerTudo(tabela) {
  const itens = [];
  let chave;
  do {
    const r = await doc.send(new ScanCommand({ TableName: tabela, ExclusiveStartKey: chave }));
    itens.push(...(r.Items ?? []));
    chave = r.LastEvaluatedKey;
  } while (chave);
  return itens;
}

export const handler = criarHandler({
  modeloEmbedding: MODELO_EMBEDDING,
  listarProdutos: () => lerTudo(TABELA_PRODUTOS),
  lerIndice: () => lerTudo(TABELA_INDICE),
  gravarIndice: (item) =>
    doc.send(new PutCommand({ TableName: TABELA_INDICE, Item: { ...item, atualizadoEm: new Date().toISOString() } })),

  // Titan Text Embeddings V2: vetor de 512 números, já normalizado.
  embed: async (texto) => {
    const r = await bedrock.send(new InvokeModelCommand({
      modelId: MODELO_EMBEDDING,
      contentType: 'application/json',
      accept: 'application/json',
      body: JSON.stringify({ inputText: texto, dimensions: 512, normalize: true }),
    }));
    return JSON.parse(new TextDecoder().decode(r.body)).embedding;
  },

  // Amazon Nova pela API Converse: resposta curta e pouco criativa (fiel ao contexto).
  responder: async ({ system, mensagens }) => {
    const r = await bedrock.send(new ConverseCommand({
      modelId: MODELO_TEXTO,
      system: [{ text: system }],
      messages: mensagens,
      inferenceConfig: { maxTokens: 400, temperature: 0.2 },
    }));
    return (r.output?.message?.content ?? []).map((c) => c.text).filter(Boolean).join('');
  },
});
