# YOU — loja headless serverless na AWS

[![CI](https://github.com/erickmorais1/you-aws/actions/workflows/ci.yml/badge.svg)](https://github.com/erickmorais1/you-aws/actions/workflows/ci.yml)

Loja de tênis (6 produtos, um por propósito: corrida, social, trilha, skate, vôlei e basquete) publicada na AWS com **back-end serverless orientado a eventos** e **infraestrutura definida em CDK**.

**Loja no ar:** https://d1akn7elu457t3.cloudfront.net

Projeto do Bootcamp AI/R — Desafio 1: Commerce serverless na AWS.

## Arquiteturaa

![Diagrama da arquitetura](docs/arquitetura.svg)

### Como o fluxo funciona

**Síncrono (o cliente espera a resposta)**

1. O navegador acessa o **CloudFront**. Os arquivos do site (HTML, CSS, JS e fotos) vêm do **S3**, que é privado: só o CloudFront consegue ler. Esses arquivos ficam em cache na borda.
2. O CloudFront repassa tudo que começa com `/api/*` para o **API Gateway**. A API nunca fica em cache no CloudFront, e o site e a API ficam no mesmo endereço, então não há problema de CORS.
3. O API Gateway chama uma **Lambda** por rota:
   - `GET /api/produtos` → `listar-produtos`: lê o catálogo no DynamoDB.
   - `GET /api/pedidos/{id}` → `consultar-pedido`: devolve o status de um pedido.
   - `POST /api/pedidos` → `criar-pedido`: recebe o carrinho inteiro (até 10 tipos de tênis, com até 10 unidades de cada), valida o pedido, calcula o total **com o preço do banco** (nunca confia no preço enviado pelo cliente), grava o pedido como `PENDENTE` e responde `202` na hora.

**Assíncrono (reação a eventos)**

4. Depois de gravar o pedido, `criar-pedido` publica o evento `PedidoCriado` no **EventBridge**.
5. Uma regra do EventBridge entrega o mesmo evento a dois destinos, que não sabem da existência um do outro:
   - **SQS** (`FilaEstoque`) → Lambda `processar-estoque`: baixa o estoque e confirma o pedido numa **única transação** do DynamoDB. Se algum item não tiver estoque suficiente, nada é descontado e o pedido vira `REJEITADO`.
   - **SNS** (`TopicoPedidos`) → e-mail da loja (assinatura opcional).
6. Se uma mensagem falhar 3 vezes, ela vai para a **DLQ** (fila de mensagens com erro), em vez de se perder.
7. O carrinho do site consulta `GET /api/pedidos/{id}` até o status deixar de ser `PENDENTE` e mostra o resultado ao cliente.

### Por que essas escolhas

| Decisão | Motivo |
|---|---|
| Resposta `202` no `POST /api/pedidos` | O cliente não precisa esperar o estoque ser processado. O pedido é aceito rápido e confirmado em seguida. |
| EventBridge como barramento | Vários consumidores independentes reagem ao mesmo evento. Para adicionar uma nova reação (por exemplo, emitir nota fiscal), basta criar outra regra, sem mexer em `criar-pedido`. |
| SQS entre o evento e a baixa de estoque | Absorve picos, permite tentar de novo e isola falhas (DLQ). |
| Transação no DynamoDB | Baixar estoque e confirmar o pedido acontecem juntos ou não acontecem. |
| Condição `status = PENDENTE` na confirmação | Torna o processamento idempotente: se a mesma mensagem chegar duas vezes, o estoque não é descontado duas vezes. |
| Preço calculado no servidor | O cliente não consegue alterar o valor do pedido. |
| CloudFront na frente de tudo | Entrega o site pela borda, com cache dos arquivos estáticos. Pedidos nunca ficam em cache, porque mudam o tempo todo. |
| Cache de 30 s só no catálogo, dentro da Lambda | Alivia o DynamoDB: enquanto a Lambda está "quente", visitantes seguidos recebem a lista guardada na memória, sem nova leitura. Depois de uma compra, o site pede o catálogo com um parâmetro novo (`?atualizar=...`) e a Lambda pula o cache, mostrando o estoque atual. A validação do estoque acontece sempre no servidor, então um número desatualizado na tela nunca permite vender o que não existe. |
| Alarme na DLQ | Mensagem na fila de erros significa um pedido que falhou 3 vezes. O alarme avisa por e-mail em até 1 minuto, em vez de o problema ficar escondido. |
| Orçamento mensal | Um aviso por e-mail aos 80% do gasto real e quando a previsão passar de 100% protege a conta contra surpresas. |
| DynamoDB sob demanda | Sem servidor para gerenciar e cobrança só pelo uso. |

## O site

HTML, CSS e JavaScript puros, sem framework e sem etapa de build. São três páginas:

| Página | O que faz |
|---|---|
| `index.html` (vitrine) | Mostra os 6 tênis lidos da API, com busca e filtro por categoria juntos. Cada card leva à página do produto e tem o botão **Adicionar ao carrinho**. |
| `produto.html?id=...` | Foto grande, descrição, destaques, preço e estoque de um tênis, com escolha de quantidade. Usa a mesma lista da API e escolhe o tênis pelo `id` da URL. |
| `como-fiz.html` | Arquitetura (com o diagrama), caminho de um pedido, decisões, limites da conta do bootcamp e o uso de IA. |

**Carrinho.** Guarda os itens no navegador (`localStorage`), com contador no menu, botões de mais, menos e remover, e total. O limite de cada tênis é o menor entre o estoque e 10 unidades (o limite da API). Se o estoque mudar enquanto o carrinho está guardado, ele se ajusta sozinho. **Finalizar** envia todos os tênis num único pedido e acompanha o resultado até a confirmação ou a recusa. Depois de um pedido, o site busca o catálogo de novo, furando o cache de 30 s, para mostrar o estoque atual.

**Tema visual.** Há duas identidades prontas (`theme-concreto.css`, ativa, e `theme-estudio.css`). O que é comum às duas (menu, carrinho, página de produto) fica em `componentes.css`.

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
  index.html                    vitrine
  produto.html                  página de um produto
  como-fiz.html                 como o projeto foi feito
  js/comum.js                   o que as páginas compartilham (API, fotos, preço)
  js/carrinho.js                carrinho e finalização do pedido
  js/app.js                     vitrine: busca, filtro e cards
  js/produto.js                 página de produto
  css/                          dois temas visuais + componentes.css (comum aos dois)
  data/products.json            catálogo inicial, carregado no DynamoDB no primeiro deploy
  images/products/              fotos dos produtos (WebP)
  images/arquitetura.svg        diagrama exibido na página "Como fiz"
test/                           testes automatizados (Vitest)
  lambdas/                      uma suíte por Lambda, com o DynamoDB e o EventBridge simulados
  loja-you-stack.test.ts        verifica a infraestrutura gerada pelo CDK
  front/                        verifica o site: vitrine, carrinho, página de produto e links das páginas
.github/workflows/ci.yml        integração contínua (GitHub Actions)
docs/arquitetura.svg            diagrama da arquitetura (também em PNG)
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

- `UrlApi`: endereço direto do API Gateway.

O endereço público da loja (o domínio do CloudFront) não aparece mais nas saídas do deploy; ele está no topo deste README e, na AWS, em CloudFront → Distributions.

Opcional, mas recomendado: com um e-mail informado, o deploy também liga os avisos. Você recebe um e-mail a cada pedido novo, um alerta se algo cair na DLQ e avisos de orçamento (é preciso confirmar cada assinatura pelo link que a AWS envia):

```bash
npx cdk deploy -c email=voce@exemplo.com

# opcional: limite mensal do orçamento em dólares (padrão: 10)
npx cdk deploy -c email=voce@exemplo.com -c orcamentoUsd=5
```

O orçamento vale para a **conta inteira**, e não só para esta stack. Sem e-mail, o orçamento não é criado, porque ele precisa de alguém para avisar.

Para validar o template sem implantar: `npx cdk synth`.

## Como testar

Pelo navegador: abra a loja, clique em **Adicionar ao carrinho** em um ou mais tênis, abra o **Carrinho**, preencha nome e e-mail e finalize. A janela mostra "Pedido recebido" e, em seguida, "Pedido confirmado" ou o motivo da recusa. Clique no nome de um tênis para ver a página dele.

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

## Testes e integração contínua

```bash
npm test
```

São cerca de 100 testes automatizados, que rodam em cerca de 20 segundos e **não precisam de conta AWS**:

| Suíte | O que verifica |
|---|---|
| `criar-pedido` | validação (400), preço sempre vindo do banco, itens repetidos somados, evento publicado, falha de publicação (502 e pedido `FALHOU`) |
| `processar-estoque` | transação única, pedido rejeitado por falta de estoque, **idempotência** (mensagem repetida não desconta duas vezes) e erros temporários que sobem para o SQS tentar de novo |
| `listar-produtos` e `consultar-pedido` | ordenação, UTF-8, cache de 30 s (e como furá-lo), 404 e o e-mail do cliente que não vaza |
| `loja-you-stack` | bucket privado, tabelas sob demanda, DLQ, regra do EventBridge, alarme, throttling, `/api/*` sem cache no CloudFront, e orçamento só com e-mail |
| `front/vitrine` | 6 produtos, foto de cada um, links para o produto, esgotado, busca e filtro juntos e erro da API |
| `front/carrinho` | adicionar respeitando estoque e limite de 10, carrinho guardado no navegador (inclusive dados corrompidos), `+`, `−` e `×`, pedido com vários tênis, confirmado, rejeitado e erro da API |
| `front/produto` | tênis escolhido pelo `id` da URL, `id` inexistente ou malicioso, quantidade, esgotado e estoque novo depois da compra |
| `front/paginas` | nenhum link, imagem, script ou estilo quebrado nas páginas, texto alternativo, navegação, conteúdo do "Como fiz" e uma foto para cada produto |

Cada pull request e cada envio ao GitHub dispara o fluxo de CI (`.github/workflows/ci.yml`), que instala as dependências, roda os testes e valida a infraestrutura com `cdk synth`.

Os testes foram conferidos de propósito: quebrar o código (aceitar o preço do cliente, ignorar a idempotência, devolver o e-mail do cliente) faz o teste correspondente falhar.

## Alarmes, orçamento e cache

- **Alarme da DLQ:** o CloudWatch avisa pelo tópico `TopicoAlertas` assim que há uma mensagem na fila de erros.
- **Orçamento mensal:** aviso aos 80% do gasto real e quando a previsão passar de 100% (veja "Como implantar").
- **Cache do catálogo:** 30 segundos, na memória da Lambda `listar-produtos`. O cache não ficou no CloudFront porque a conta do bootcamp bloqueia a criação de políticas de cache e alterações na distribuição. A solução na Lambda não precisa de nenhuma permissão extra.

- **Publicação do site sem invalidar o cache:** a política da organização da conta do bootcamp proíbe `cloudfront:CreateInvalidation`. Por isso o deploy não limpa o cache do CloudFront. Os arquivos do site são enviados com `Cache-Control: public, max-age=300`, e o site novo aparece em até 5 minutos depois de cada deploy. Em uma conta sem essa restrição, bastaria passar a distribuição ao `BucketDeployment` para invalidar na hora.

- **Sem saída `UrlLoja` na stack:** ler o endereço do CloudFront (`DomainName`) exige uma permissão de leitura que a organização da conta bloqueou, e qualquer atualização falhava nesse ponto. O endereço da loja está no topo deste README.
- **Deploy com `--no-rollback`:** se uma atualização falhar, a reversão automática também precisaria chamar ações bloqueadas e travaria a stack. Com `npx cdk deploy --no-rollback ...`, a stack fica no estado de falha e dá para corrigir e tentar de novo.

## Limitações conhecidas

Este é um projeto de estudo, e alguns pontos ficaram de fora de propósito:

- O carrinho fica no navegador de cada pessoa: não há conta de cliente nem carrinho compartilhado entre aparelhos.
- A página de produto usa a lista completa da API (são só 6 produtos). Com um catálogo grande, valeria criar `GET /api/produtos/{id}`.
- Não há autenticação, pagamento nem frete.
- A listagem usa `Scan` no DynamoDB, adequado para um catálogo pequeno.
- A API é pública e limitada por throttling no API Gateway (20 requisições por segundo, com rajada de 40).
- O pedido é gravado antes de o evento ser publicado. Se a publicação falhar, a Lambda marca o pedido como `FALHOU` em vez de deixá-lo parado em `PENDENTE`.

## Como remover tudo

```bash
npx cdk destroy
```

Remove os recursos da stack, incluindo as tabelas, o bucket do site e os logs. Só o papel de IAM que o API Gateway usa para escrever logs é mantido, porque o CDK o cria com política de retenção.
