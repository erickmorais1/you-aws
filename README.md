# YOU — loja headless serverless na AWS

Loja de tênis (6 produtos, um por propósito: corrida, social, trilha, skate, vôlei e basquete) publicada na AWS com **back-end serverless orientado a eventos** e **infraestrutura definida em CDK**.

**Loja no ar:** https://d1akn7elu457t3.cloudfront.net

Projeto do Bootcamp AI/R — Desafio 1: Commerce serverless na AWS.

## Arquitetura

![Diagrama da arquitetura](docs/arquitetura.svg)

### Como o fluxo funciona

**Síncrono (o cliente espera a resposta)**

1. O navegador acessa o **CloudFront**. Os arquivos do site (HTML, CSS, JS) vêm do **S3**, que é privado: só o CloudFront consegue ler. Esses arquivos ficam em cache na borda.
2. O CloudFront repassa tudo que começa com `/api/*` para o **API Gateway**, sem cache. Site e API ficam no mesmo endereço, então não há problema de CORS.
3. O API Gateway chama uma **Lambda** por rota:
   - `GET /api/produtos` → `listar-produtos`: lê o catálogo no DynamoDB.
   - `GET /api/pedidos/{id}` → `consultar-pedido`: devolve o status de um pedido.
   - `POST /api/pedidos` → `criar-pedido`: valida o pedido, calcula o total **com o preço do banco** (nunca confia no preço enviado pelo cliente), grava o pedido como `PENDENTE` e responde `202` na hora.

**Assíncrono (reação a eventos)**

4. Depois de gravar o pedido, `criar-pedido` publica o evento `PedidoCriado` no **EventBridge**.
5. Uma regra do EventBridge entrega o mesmo evento a dois destinos, que não sabem da existência um do outro:
   - **SQS** (`FilaEstoque`) → Lambda `processar-estoque`: baixa o estoque e confirma o pedido numa **única transação** do DynamoDB. Se algum item não tiver estoque suficiente, nada é descontado e o pedido vira `REJEITADO`.
   - **SNS** (`TopicoPedidos`) → e-mail da loja (assinatura opcional).
6. Se uma mensagem falhar 3 vezes, ela vai para a **DLQ** (fila de mensagens com erro), em vez de se perder.
7. O site consulta `GET /api/pedidos/{id}` até o status deixar de ser `PENDENTE` e mostra o resultado ao cliente.

### Por que essas escolhas

| Decisão | Motivo |
|---|---|
| Resposta `202` no `POST /api/pedidos` | O cliente não precisa esperar o estoque ser processado. O pedido é aceito rápido e confirmado em seguida. |
| EventBridge como barramento | Vários consumidores independentes reagem ao mesmo evento. Para adicionar uma nova reação (por exemplo, emitir nota fiscal), basta criar outra regra, sem mexer em `criar-pedido`. |
| SQS entre o evento e a baixa de estoque | Absorve picos, permite tentar de novo e isola falhas (DLQ). |
| Transação no DynamoDB | Baixar estoque e confirmar o pedido acontecem juntos ou não acontecem. |
| Condição `status = PENDENTE` na confirmação | Torna o processamento idempotente: se a mesma mensagem chegar duas vezes, o estoque não é descontado duas vezes. |
| Preço calculado no servidor | O cliente não consegue alterar o valor do pedido. |
| CloudFront na frente de tudo | Entrega o site pela borda, com cache dos arquivos estáticos, e mantém `/api/*` sem cache porque estoque e pedidos mudam o tempo todo. |
| DynamoDB sob demanda | Sem servidor para gerenciar e cobrança só pelo uso. |

## Estrutura do projeto

```
bin/app.ts                      ponto de entrada do CDK
lib/loja-you-stack.ts           toda a infraestrutura (uma única stack)
lambdas/
  listar-produtos/index.mjs     GET  /api/produtos
  consultar-pedido/index.mjs    GET  /api/pedidos/{id}
  criar-pedido/index.mjs        POST /api/pedidos  (publica o evento)
  processar-estoque/index.mjs   consumidor da fila SQS
site/                           front-end estático (HTML, CSS e JS puros)
  data/products.json            catálogo inicial, carregado no DynamoDB no primeiro deploy
docs/arquitetura.svg            diagrama da arquitetura
```

## Como implantar

**Pré-requisitos:** Node.js 20 ou mais novo, AWS CLI v2 e uma conta AWS com permissão para criar os recursos acima.

```bash
npm install

# credenciais da AWS (exemplo com IAM Identity Center)
aws configure sso
aws sts get-caller-identity --profile <seu-perfil>

# no PowerShell: $env:AWS_PROFILE = "<seu-perfil>"   |   no bash: export AWS_PROFILE=<seu-perfil>

npx cdk bootstrap     # uma vez por conta e região
npx cdk deploy        # cria tudo e publica o site
```

Ao final, o `cdk deploy` mostra os endereços em `Outputs`:

- `UrlLoja`: endereço público da loja (CloudFront).
- `UrlApi`: endereço direto do API Gateway.

Opcional, para receber um e-mail a cada pedido novo (é preciso confirmar a assinatura pelo link que a AWS envia):

```bash
npx cdk deploy -c email=voce@exemplo.com
```

Para validar o template sem implantar: `npx cdk synth`.

## Como testar

Pelo navegador: abra a `UrlLoja`, clique em **Comprar** em um tênis, preencha os dados e confirme. A janela mostra "Pedido recebido" e, em seguida, "Pedido confirmado" ou o motivo da recusa.

Pela linha de comando (PowerShell):

```powershell
$loja = "https://d1akn7elu457t3.cloudfront.net"

# catálogo e estoque
(Invoke-RestMethod "$loja/api/produtos") | Select-Object nome, estoque

# cria um pedido (resposta imediata: PENDENTE)
$corpo = @{ cliente = @{ nome = "Maria"; email = "maria@exemplo.com" }; itens = @( @{ produtoId = "corrida-01"; quantidade = 1 } ) } | ConvertTo-Json -Depth 5
$r = Invoke-RestMethod -Method Post -Uri "$loja/api/pedidos" -ContentType "application/json" -Body $corpo

# consulta o pedido: poucos segundos depois o status passa a CONFIRMADO
Invoke-RestMethod "$loja/api/pedidos/$($r.pedidoId)"
```

Para ver a recusa por estoque, peça uma quantidade maior do que a disponível (a API limita cada item a 10 unidades, então envie o mesmo produto em mais de um item). O pedido volta como `REJEITADO` com o motivo `Estoque insuficiente`, e o estoque não muda.

## Limitações conhecidas

Este é um projeto de estudo, e alguns pontos ficaram de fora de propósito:

- Cada pedido tem um único tipo de produto na interface (a API já aceita vários itens).
- Não há autenticação, pagamento nem frete.
- A listagem usa `Scan` no DynamoDB, adequado para um catálogo pequeno.
- A API é pública e limitada por throttling no API Gateway (20 requisições por segundo, com rajada de 40).
- O pedido é gravado antes de o evento ser publicado. Se a publicação falhar, a Lambda marca o pedido como `FALHOU` em vez de deixá-lo parado em `PENDENTE`.

## Como remover tudo

```bash
npx cdk destroy
```

Remove os recursos da stack, incluindo as tabelas, o bucket do site e os logs. Só o papel de IAM que o API Gateway usa para escrever logs é mantido, porque o CDK o cria com política de retenção.
