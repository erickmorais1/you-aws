import { describe, expect, it } from 'vitest';
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { LojaYouStack } from '../lib/loja-you-stack';

function sintetizar(contexto: Record<string, string> = {}) {
  const app = new cdk.App({ context: contexto });
  return Template.fromStack(new LojaYouStack(app, 'StackDeTeste'));
}

describe('LojaYouStack sem e-mail', () => {
  const template = sintetizar();

  it('usa três tabelas DynamoDB sob demanda (produtos, pedidos e índice da busca)', () => {
    template.resourceCountIs('AWS::DynamoDB::Table', 3);
    template.allResourcesProperties('AWS::DynamoDB::Table', { BillingMode: 'PAY_PER_REQUEST' });
  });

  it('mantém o bucket do site totalmente privado', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  it('roda as 4 Lambdas da loja em Node.js 22', () => {
    const lambdas = Object.values(template.findResources('AWS::Lambda::Function')).filter(
      (r: any) => r.Properties.Handler === 'index.handler' && r.Properties.Runtime === 'nodejs22.x'
    );
    expect(lambdas.length).toBeGreaterThanOrEqual(4);
  });

  it('manda para a DLQ depois de 3 tentativas', () => {
    template.hasResourceProperties('AWS::SQS::Queue', {
      RedrivePolicy: Match.objectLike({ maxReceiveCount: 3 }),
    });
  });

  it('reage ao evento PedidoCriado com dois destinos (fila de estoque e aviso)', () => {
    template.hasResourceProperties('AWS::Events::Rule', {
      EventPattern: { source: ['you.pedidos'], 'detail-type': ['PedidoCriado'] },
      Targets: Match.arrayWith([Match.objectLike({ Id: 'Target0' }), Match.objectLike({ Id: 'Target1' })]),
    });
  });

  it('tem alarme para mensagens na DLQ', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      Namespace: 'AWS/SQS',
      MetricName: 'ApproximateNumberOfMessagesVisible',
      Threshold: 1,
      ComparisonOperator: 'GreaterThanOrEqualToThreshold',
      TreatMissingData: 'notBreaching',
      AlarmActions: Match.anyValue(),
    });
  });

  it('expõe a busca semântica e o assistente, com limite próprio de requisições', () => {
    template.hasResourceProperties('AWS::ApiGateway::Resource', { PathPart: 'busca' });
    template.hasResourceProperties('AWS::ApiGateway::Resource', { PathPart: 'assistente' });
    template.hasResourceProperties('AWS::ApiGateway::Stage', {
      MethodSettings: Match.arrayWith([
        Match.objectLike({ HttpMethod: 'POST', ThrottlingRateLimit: 2, ThrottlingBurstLimit: 5 }),
      ]),
    });
  });

  it('a Lambda de IA usa Titan e Nova e só pode invocar esses modelos no Bedrock', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: {
        Variables: Match.objectLike({
          MODELO_EMBEDDING: 'amazon.titan-embed-text-v2:0',
          MODELO_TEXTO: 'us.amazon.nova-2-lite-v1:0',
        }),
      },
      Timeout: 28,
    });
    const politicas: any[] = Object.values(template.findResources('AWS::IAM::Policy'));
    const bedrock = politicas
      .flatMap((p) => p.Properties.PolicyDocument.Statement)
      .filter((s: any) => ([] as string[]).concat(s.Action).includes('bedrock:InvokeModel'));
    expect(bedrock).toHaveLength(1);
    expect(JSON.stringify(bedrock[0].Resource)).not.toBe('"*"');
  });

  it('limita a API a 20 requisições por segundo (rajada de 40)', () => {
    template.hasResourceProperties('AWS::ApiGateway::Stage', {
      MethodSettings: Match.arrayWith([Match.objectLike({ ThrottlingRateLimit: 20, ThrottlingBurstLimit: 40 })]),
    });
  });

  it('encaminha /api/* ao API Gateway sem cache e aceita POST', () => {
    const distribuicao: any = Object.values(template.findResources('AWS::CloudFront::Distribution'))[0];
    const comportamentos = distribuicao.Properties.DistributionConfig.CacheBehaviors;
    expect(comportamentos.map((c: any) => c.PathPattern)).toEqual(['/api/*']);
    expect(comportamentos[0].AllowedMethods).toContain('POST');
    // CachingDisabled (política gerenciada): a API nunca fica em cache no CloudFront
    expect(comportamentos[0].CachePolicyId).toBe('4135ea2d-6df8-44a3-9df3-4b5a84be39ad');
  });

  it('publica o site com validade curta (5 min) e SEM invalidar o CloudFront (a conta proíbe)', () => {
    template.hasResourceProperties('Custom::CDKBucketDeployment', {
      SystemMetadata: Match.objectLike({ 'cache-control': 'public, max-age=300' }),
      DistributionId: Match.absent(),
    });
  });

  it('nenhuma saída nem outro recurso lê atributos da distribuição do CloudFront (a conta bloqueia essa leitura)', () => {
    const modelo = template.toJSON();
    expect(modelo.Outputs).not.toHaveProperty('UrlLoja');

    // Procura "Fn::GetAtt" apontando para a própria distribuição (ex.: DomainName).
    // A distribuição apontar para o seu controle de acesso (OAC) é normal e já existia.
    const [idDistribuicao] = Object.keys(template.findResources('AWS::CloudFront::Distribution'));
    const leituras = JSON.stringify(modelo).match(new RegExp(`"Fn::GetAtt":\\["${idDistribuicao}","[^"]*"\\]`, 'g')) ?? [];
    expect(leituras).toEqual([]);
  });

  it('não cria política de cache própria (a conta do bootcamp não permite)', () => {
    template.resourceCountIs('AWS::CloudFront::CachePolicy', 0);
  });

  it('só cria assinaturas e orçamento quando há e-mail', () => {
    template.resourceCountIs('AWS::SNS::Subscription', 0);
    template.resourceCountIs('AWS::Budgets::Budget', 0);
  });
});

describe('LojaYouStack com e-mail (-c email=...)', () => {
  const template = sintetizar({ email: 'loja@exemplo.com' });

  it('assina o e-mail nos tópicos de pedidos e de alertas', () => {
    template.resourceCountIs('AWS::SNS::Subscription', 2);
    template.hasResourceProperties('AWS::SNS::Subscription', { Protocol: 'email', Endpoint: 'loja@exemplo.com' });
  });

  it('cria o orçamento mensal de US$ 10 com aviso aos 80% e na previsão de estouro', () => {
    template.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: Match.objectLike({ TimeUnit: 'MONTHLY', BudgetLimit: { Amount: 10, Unit: 'USD' } }),
      NotificationsWithSubscribers: Match.arrayWith([
        Match.objectLike({ Notification: Match.objectLike({ NotificationType: 'ACTUAL', Threshold: 80 }) }),
        Match.objectLike({ Notification: Match.objectLike({ NotificationType: 'FORECASTED', Threshold: 100 }) }),
      ]),
    });
  });

  it('aceita outro limite de orçamento (-c orcamentoUsd=25)', () => {
    const t = sintetizar({ email: 'loja@exemplo.com', orcamentoUsd: '25' });
    t.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: Match.objectLike({ BudgetLimit: { Amount: 25, Unit: 'USD' } }),
    });
  });
});
