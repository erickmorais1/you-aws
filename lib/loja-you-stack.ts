import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import * as eventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as cr from 'aws-cdk-lib/custom-resources';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as budgets from 'aws-cdk-lib/aws-budgets';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';

const ESTOQUE_INICIAL = 20;

// Modelos do Amazon Bedrock (us-east-1). O Nova é chamado por um "perfil de inferência"
// (prefixo us.), que o Bedrock roteia entre regiões dos EUA.
const MODELO_EMBEDDING = 'amazon.titan-embed-text-v2:0';
const MODELO_TEXTO = 'us.amazon.nova-2-lite-v1:0';
const MODELO_TEXTO_BASE = MODELO_TEXTO.replace(/^(us|eu|apac|global)\./, '');

export class LojaYouStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ------------------------------------------------------------------
    // 1) DADOS — DynamoDB (cobrança por uso, sem servidor para gerenciar)
    // Projeto de estudo: DESTROY apaga tudo no `cdk destroy`.
    // ------------------------------------------------------------------
    const tabelaProdutos = new dynamodb.Table(this, 'TabelaProdutos', {
      partitionKey: { name: 'id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const tabelaPedidos = new dynamodb.Table(this, 'TabelaPedidos', {
      partitionKey: { name: 'pedidoId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Índice da busca semântica: um vetor (embedding) por produto e por texto da loja.
    // Fica separado de TabelaProdutos para a vitrine (/api/produtos) não carregar vetores.
    const tabelaIndice = new dynamodb.Table(this, 'TabelaIndiceBusca', {
      partitionKey: { name: 'id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Carga inicial do catálogo a partir de site/data/products.json
    // (roda uma vez, na criação da stack; o estoque inicial fica no banco).
    const catalogo = JSON.parse(
      fs.readFileSync(path.join(__dirname, '../site/data/products.json'), 'utf-8')
    );
    for (const p of catalogo) {
      new cr.AwsCustomResource(this, `Seed-${p.id}`, {
        onCreate: {
          service: 'DynamoDB',
          action: 'putItem',
          parameters: {
            TableName: tabelaProdutos.tableName,
            Item: {
              id: { S: p.id },
              nome: { S: p.nome },
              categoria: { S: p.categoria },
              genero: { S: p.genero },
              preco: { N: String(p.preco) },
              corPrincipal: { S: p.corPrincipal },
              icone: { S: p.icone },
              descricao: { S: p.descricao },
              destaques: { L: p.destaques.map((d: string) => ({ S: d })) },
              estoque: { N: String(ESTOQUE_INICIAL) },
            },
          },
          physicalResourceId: cr.PhysicalResourceId.of(`seed-${p.id}`),
        },
        installLatestAwsSdk: false,
        policy: cr.AwsCustomResourcePolicy.fromSdkCalls({
          resources: [tabelaProdutos.tableArn],
        }),
      });
    }

    // ------------------------------------------------------------------
    // 2) EVENTOS — EventBridge + SQS (com DLQ) + SNS
    // ------------------------------------------------------------------
    const barramento = new events.EventBus(this, 'Barramento', {
      eventBusName: 'you-barramento',
    });

    // Fila de mensagens com erro: recebe o que falhou 3 vezes.
    const filaEstoqueDlq = new sqs.Queue(this, 'FilaEstoqueDlq', {
      retentionPeriod: cdk.Duration.days(14),
    });

    // Fila que absorve picos e permite retentativas para a baixa de estoque.
    const filaEstoque = new sqs.Queue(this, 'FilaEstoque', {
      visibilityTimeout: cdk.Duration.seconds(60), // >= timeout da Lambda
      deadLetterQueue: { queue: filaEstoqueDlq, maxReceiveCount: 3 },
    });

    // Tópico para avisar a loja de cada pedido novo.
    const topicoPedidos = new sns.Topic(this, 'TopicoPedidos', {
      displayName: 'YOU - novos pedidos',
    });
    // Opcional: cdk deploy -c email=voce@exemplo.com  (precisa confirmar no e-mail)
    const email = this.node.tryGetContext('email');
    if (email) {
      topicoPedidos.addSubscription(new subs.EmailSubscription(email));
    }

    // ------------------------------------------------------------------
    // Observabilidade e custo: alarme da DLQ + orçamento mensal
    // ------------------------------------------------------------------
    const topicoAlertas = new sns.Topic(this, 'TopicoAlertas', {
      displayName: 'YOU - alertas',
    });
    if (email) {
      topicoAlertas.addSubscription(new subs.EmailSubscription(email));
    }

    // Qualquer mensagem na DLQ é um pedido que falhou 3 vezes: alguém precisa olhar.
    const alarmeDlq = new cloudwatch.Alarm(this, 'AlarmeDlq', {
      alarmDescription:
        'Há mensagens na fila de erros (DLQ): pedidos que falharam 3 vezes ao baixar o estoque.',
      metric: filaEstoqueDlq.metricApproximateNumberOfMessagesVisible({
        period: cdk.Duration.minutes(1),
        statistic: 'Maximum',
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING, // fila sem tráfego não publica métrica
    });
    alarmeDlq.addAlarmAction(new cwActions.SnsAction(topicoAlertas));

    // Orçamento mensal da CONTA (não só desta stack): avisa por e-mail aos 80% do gasto
    // real e quando a previsão passar de 100%. Só é criado se houver e-mail (-c email=...).
    if (email) {
      const limiteUsd = Number(this.node.tryGetContext('orcamentoUsd') ?? 10);
      const assinantes = [{ subscriptionType: 'EMAIL', address: email }];
      new budgets.CfnBudget(this, 'OrcamentoMensal', {
        budget: {
          budgetName: 'you-loja-mensal',
          budgetType: 'COST',
          timeUnit: 'MONTHLY',
          budgetLimit: { amount: limiteUsd, unit: 'USD' },
        },
        notificationsWithSubscribers: [
          {
            notification: {
              notificationType: 'ACTUAL',
              comparisonOperator: 'GREATER_THAN',
              threshold: 80,
              thresholdType: 'PERCENTAGE',
            },
            subscribers: assinantes,
          },
          {
            notification: {
              notificationType: 'FORECASTED',
              comparisonOperator: 'GREATER_THAN',
              threshold: 100,
              thresholdType: 'PERCENTAGE',
            },
            subscribers: assinantes,
          },
        ],
      });
    }

    // Regra: todo "PedidoCriado" vai para a fila (estoque) E para o tópico (aviso).
    const regraPedidoCriado = new events.Rule(this, 'RegraPedidoCriado', {
      eventBus: barramento,
      eventPattern: {
        source: ['you.pedidos'],
        detailType: ['PedidoCriado'],
      },
    });
    regraPedidoCriado.addTarget(new targets.SqsQueue(filaEstoque));
    regraPedidoCriado.addTarget(
      new targets.SnsTopic(topicoPedidos, {
        message: events.RuleTargetInput.fromText(
          `Novo pedido ${events.EventField.fromPath('$.detail.pedidoId')} na YOU. ` +
            `Total: R$ ${events.EventField.fromPath('$.detail.total')}`
        ),
      })
    );

    // ------------------------------------------------------------------
    // 3) LAMBDAS
    // ------------------------------------------------------------------
    const criarLambda = (nome: string, pasta: string, timeoutSeg: number, ambiente: Record<string, string> = {}) =>
      new lambda.Function(this, nome, {
        runtime: lambda.Runtime.NODEJS_22_X,
        handler: 'index.handler',
        code: lambda.Code.fromAsset(path.join(__dirname, '../lambdas', pasta)),
        timeout: cdk.Duration.seconds(timeoutSeg),
        memorySize: 256,
        environment: {
          TABELA_PRODUTOS: tabelaProdutos.tableName,
          TABELA_PEDIDOS: tabelaPedidos.tableName,
          BARRAMENTO: barramento.eventBusName,
          ...ambiente,
        },
        logGroup: new logs.LogGroup(this, `${nome}Logs`, {
          retention: logs.RetentionDays.ONE_WEEK,
          removalPolicy: cdk.RemovalPolicy.DESTROY,
        }),
      });

    const listarProdutos = criarLambda('ListarProdutos', 'listar-produtos', 10);
    const criarPedido = criarLambda('CriarPedido', 'criar-pedido', 10);
    const consultarPedido = criarLambda('ConsultarPedido', 'consultar-pedido', 10);
    const processarEstoque = criarLambda('ProcessarEstoque', 'processar-estoque', 10);

    // IA: busca semântica (GET /api/busca) e assistente RAG (POST /api/assistente) na mesma Lambda.
    // Timeout de 28 s: o API Gateway corta a resposta em 29 s.
    const ia = criarLambda('Ia', 'ia', 28, {
      TABELA_INDICE: tabelaIndice.tableName,
      MODELO_EMBEDDING,
      MODELO_TEXTO,
    });

    // Permissões mínimas: cada Lambda só mexe no que precisa.
    tabelaProdutos.grantReadData(ia);
    tabelaIndice.grantReadWriteData(ia);
    ia.addToRolePolicy(new iam.PolicyStatement({
      actions: ['bedrock:InvokeModel'],
      resources: [
        `arn:aws:bedrock:*::foundation-model/${MODELO_EMBEDDING}`,
        `arn:aws:bedrock:*::foundation-model/${MODELO_TEXTO_BASE}`,
        cdk.Stack.of(this).formatArn({
          service: 'bedrock',
          resource: 'inference-profile',
          resourceName: MODELO_TEXTO,
          arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
        }),
      ],
    }));
    tabelaProdutos.grantReadData(listarProdutos);
    tabelaProdutos.grantReadData(criarPedido);
    tabelaPedidos.grantWriteData(criarPedido);
    barramento.grantPutEventsTo(criarPedido);
    tabelaPedidos.grantReadData(consultarPedido);
    tabelaProdutos.grantReadWriteData(processarEstoque);
    tabelaPedidos.grantReadWriteData(processarEstoque);

    // A fila aciona a Lambda de estoque, uma mensagem por vez.
    processarEstoque.addEventSource(
      new eventSources.SqsEventSource(filaEstoque, { batchSize: 1 })
    );

    // ------------------------------------------------------------------
    // 4) API GATEWAY — rotas sob /api para o CloudFront encaminhar /api/*
    // ------------------------------------------------------------------
    const api = new apigw.RestApi(this, 'Api', {
      restApiName: 'you-api',
      deployOptions: {
        stageName: 'prod',
        throttlingRateLimit: 20,
        throttlingBurstLimit: 40,
        // Cada chamada de IA custa dinheiro: limite bem menor que o da loja.
        methodOptions: {
          '/api/busca/GET': { throttlingRateLimit: 5, throttlingBurstLimit: 10 },
          '/api/assistente/POST': { throttlingRateLimit: 2, throttlingBurstLimit: 5 },
          '/api/agente/POST': { throttlingRateLimit: 2, throttlingBurstLimit: 5 },
        },
      },
    });
    const raizApi = api.root.addResource('api');

    raizApi
      .addResource('produtos')
      .addMethod('GET', new apigw.LambdaIntegration(listarProdutos));

    const pedidos = raizApi.addResource('pedidos');
    pedidos.addMethod('POST', new apigw.LambdaIntegration(criarPedido));
    pedidos
      .addResource('{id}')
      .addMethod('GET', new apigw.LambdaIntegration(consultarPedido));

    raizApi
      .addResource('busca')
      .addMethod('GET', new apigw.LambdaIntegration(ia));
    raizApi
      .addResource('assistente')
      .addMethod('POST', new apigw.LambdaIntegration(ia));

    const agenteArn = this.node.tryGetContext('agenteArn');
    if (agenteArn) {
      const agente = criarLambda('Agente', 'agente', 28, { AGENTE_ARN: agenteArn });
      agente.addToRolePolicy(new iam.PolicyStatement({
        actions: ['bedrock-agentcore:InvokeAgentRuntime'],
        resources: [agenteArn, agenteArn + '/*'],
      }));
      raizApi.addResource('agente').addMethod('POST', new apigw.LambdaIntegration(agente));
    }

    // ------------------------------------------------------------------
    // 5) SITE — S3 (origem) + CloudFront (CDN)
    // O bucket é privado: só o CloudFront consegue ler (Origin Access Control).
    // O CloudFront atende o site e também repassa /api/* para o API Gateway,
    // então site e API ficam no mesmo endereço (sem CORS).
    // ------------------------------------------------------------------
    const bucketSite = new s3.Bucket(this, 'BucketSite', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY, // projeto de estudo: `cdk destroy` apaga tudo
      autoDeleteObjects: true,
    });

    const distribuicao = new cloudfront.Distribution(this, 'Distribuicao', {
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        // Arquivos estáticos: ficam em cache na borda.
        origin: origins.S3BucketOrigin.withOriginAccessControl(bucketSite),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      additionalBehaviors: {
        // API: nunca em cache (estoque e pedidos mudam o tempo todo).
        '/api/*': {
          origin: new origins.RestApiOrigin(api),
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
        },
      },
    });

    // Envia a pasta site/ para o bucket a cada deploy.
    // Não pedimos para limpar o cache do CloudFront (invalidação): a política da
    // organização da conta do bootcamp proíbe cloudfront:CreateInvalidation. Em vez disso,
    // os arquivos ganham validade curta (5 min): o CloudFront obedece o Cache-Control e,
    // depois de um deploy, o site novo aparece em poucos minutos.
    new s3deploy.BucketDeployment(this, 'PublicarSite', {
      sources: [s3deploy.Source.asset(path.join(__dirname, '../site'))],
      destinationBucket: bucketSite,
      cacheControl: [
        s3deploy.CacheControl.setPublic(),
        s3deploy.CacheControl.maxAge(cdk.Duration.minutes(5)),
      ],
    });

    // ------------------------------------------------------------------
    // Saídas úteis após o deploy
    // ------------------------------------------------------------------
    // Sem saída "UrlLoja": ler o endereço do CloudFront (atributo DomainName) exige uma
    // permissão de leitura que a organização da conta do bootcamp bloqueou, e qualquer
    // atualização da stack falhava nesse ponto. O endereço da loja está no README.
    new cdk.CfnOutput(this, 'UrlApi', { value: api.url });
    new cdk.CfnOutput(this, 'FilaEstoqueDlqUrl', { value: filaEstoqueDlq.queueUrl });
  }
}
