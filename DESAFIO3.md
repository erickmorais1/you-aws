# Desafio 3: agente de compras com checkout conversacional

`agente.html` → `POST /api/agente` (Lambda) → AgentCore Runtime (Strands + Nova) → API da loja
(`/busca` do desafio 2; `/produtos` e `/pedidos` do desafio 1).

## Publicar
Precisa de Node, uv e credenciais AWS. Copie as pastas para o repositório.

```
npm install -g @aws/agentcore
agentcore create --name agenteyou --template agent-python-strands
Copy-Item agente\main.py, agente\loja.py agenteyou\app\agent\ -Force
cd agenteyou
agentcore deploy
```
Confira a região em `agentcore/aws-targets.json` (o agente ficou em us-east-1 e a loja em us-east-2).

Depois, na raiz:
`npm install -D @aws-sdk/client-bedrock-agentcore` e
`npx cdk deploy -c agenteArn=<ARN do runtime> -c email=<seu-email>`

Sem o `-c agenteArn`, o deploy remove a rota do agente.

## Testar as regras (sem AWS)
`python -m unittest discover test`

## Pitch (5 min)
1. 0:00 Problema: escolher e comprar exige navegar, filtrar e preencher.
2. 0:40 Solução: comprar conversando, reaproveitando os desafios 1 e 2.
3. 1:20 Arquitetura: o caminho acima e o pedido assíncrono (EventBridge, SQS).
4. 2:00 Demo (use o trecho do vídeo).
5. 4:00 Decisão principal: o modelo conversa, o código decide. Sem "sim" não há pedido.
6. 4:30 Limites e próximos passos: sem login nem pagamento; carrinho se perde quando a sessão expira.

## Roteiro do vídeo
1. "quero um tênis para andar na lama"
2. "coloca 1 no carrinho"
3. informe nome e um e-mail de teste
4. responda "sim"
5. "meu pedido foi confirmado?"
6. mostre o pedido no DynamoDB
