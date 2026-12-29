// POST /api/agente: repassa a conversa ao AgentCore Runtime.
import { BedrockAgentCoreClient, InvokeAgentRuntimeCommand } from '@aws-sdk/client-bedrock-agentcore';

const cliente = new BedrockAgentCoreClient({ region: process.env.AGENTE_ARN?.split(':')[3] });
const resposta = (status, corpo) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify(corpo),
});

export const handler = async (event) => {
  let corpo;
  try { corpo = JSON.parse(event.body ?? '{}'); } catch { return resposta(400, { erro: 'JSON inválido' }); }
  const { prompt, sessao } = corpo ?? {};
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 500) return resposta(400, { erro: 'Mensagem inválida' });
  if (!/^[0-9a-f-]{36}$/.test(sessao ?? '')) return resposta(400, { erro: 'Sessão inválida' });
  try {
    const r = await cliente.send(new InvokeAgentRuntimeCommand({
      agentRuntimeArn: process.env.AGENTE_ARN,
      runtimeSessionId: sessao,
      contentType: 'application/json',
      payload: JSON.stringify({ prompt }),
    }));
    return resposta(200, JSON.parse(await r.response.transformToString()));
  } catch (e) {
    console.error(e);
    return resposta(502, { erro: 'O agente não respondeu. Tente de novo.' });
  }
};
