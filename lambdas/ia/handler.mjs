// POST /api/assistente (RAG) e GET /api/busca (busca semântica).
// As dependências (DynamoDB e Bedrock) entram por parâmetro: o index.mjs liga as reais,
// e os testes usam versões falsas.
import { INFORMACOES } from './conhecimento.mjs';
import { USOS } from './enriquecimento.mjs';
import {
  SYSTEM_PROMPT, classificar, consultaDeBusca, documentosDaLoja, limparMarkdown,
  montarContexto, montarMensagens, produtosCitados, validarPergunta,
} from './rag.mjs';

const resposta = (status, corpo) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  body: JSON.stringify(corpo),
});

const TRECHOS_DO_ASSISTENTE = 4;

// Roda `fn` em todos os itens, no máximo `tamanho` ao mesmo tempo (evita estourar o limite do Bedrock).
async function emLotes(itens, tamanho, fn) {
  for (let i = 0; i < itens.length; i += tamanho) await Promise.all(itens.slice(i, i + tamanho).map(fn));
}

export function criarHandler(deps) {
  const { listarProdutos, lerIndice, gravarIndice, embed, responder, modeloEmbedding = '' } = deps;
  const memoria = new Map(); // id -> { hash, vetor }: vetores já carregados nesta instância da Lambda

  // Garante que cada produto e cada informação tenha o vetor atual (memória -> DynamoDB -> Bedrock).
  async function documentos(produtos) {
    const base = documentosDaLoja(produtos, INFORMACOES, modeloEmbedding, USOS);
    const faltam = base.filter((d) => memoria.get(d.id)?.hash !== d.hash);
    if (faltam.length) {
      const guardados = new Map((await lerIndice()).map((i) => [i.id, i]));
      await emLotes(faltam, 8, async (d) => {
        const g = guardados.get(d.id);
        if (g?.hash === d.hash && Array.isArray(g.vetor)) {
          memoria.set(d.id, { hash: d.hash, vetor: g.vetor });
          return;
        }
        const vetor = await embed(d.texto);
        await gravarIndice({ id: d.id, hash: d.hash, vetor });
        memoria.set(d.id, { hash: d.hash, vetor });
      });
    }
    return base.map((d) => ({ ...d, vetor: memoria.get(d.id).vetor }));
  }

  async function buscar(event) {
    const q = (event.queryStringParameters?.q ?? '').trim();
    if (q.length < 2 || q.length > 200) return resposta(400, { erro: 'Informe a busca com 2 a 200 caracteres' });
    const limite = Math.min(Math.max(Number(event.queryStringParameters?.limite) || 3, 1), 6);

    const docs = await documentos(await listarProdutos());
    const ranking = classificar(await embed(q), docs, { k: limite, tipo: 'produto' });
    return resposta(200, {
      consulta: q,
      resultados: ranking.map(({ doc, score }) => ({ id: doc.id, nome: doc.titulo, score: Number(score.toFixed(3)) })),
    });
  }

  async function assistente(event) {
    let corpo;
    try { corpo = JSON.parse(event.body ?? '{}'); } catch { return resposta(400, { erro: 'JSON inválido' }); }
    const { erro, pergunta, historico } = validarPergunta(corpo);
    if (erro) return resposta(400, { erro });

    const produtos = await listarProdutos(); // lido a cada pergunta: o estoque citado é o de agora
    const docs = await documentos(produtos);
    const vetor = await embed(consultaDeBusca(historico, pergunta));
    const trechos = classificar(vetor, docs, { k: TRECHOS_DO_ASSISTENTE });

    const contexto = montarContexto(trechos, new Map(produtos.map((p) => [p.id, p])));
    const texto = limparMarkdown(await responder({ system: SYSTEM_PROMPT, mensagens: montarMensagens(historico, pergunta, contexto) }));
    if (!texto) return resposta(502, { erro: 'O assistente não respondeu desta vez. Tente de novo.' });

    return resposta(200, {
      resposta: texto,
      citados: produtosCitados(texto, produtos),
      fontes: trechos.map(({ doc, score }) => ({ id: doc.id, tipo: doc.tipo, titulo: doc.titulo, score: Number(score.toFixed(3)) })),
    });
  }

  return async (event = {}) => {
    const rota = `${event.httpMethod} ${event.resource ?? event.path}`;
    try {
      if (rota === 'GET /api/busca') return await buscar(event);
      if (rota === 'POST /api/assistente') return await assistente(event);
      return resposta(404, { erro: 'Rota não encontrada' });
    } catch (e) {
      console.error('Falha na rota', rota, e);
      return resposta(502, { erro: 'A inteligência artificial não está disponível agora. Tente de novo em instantes.' });
    }
  };
}
