#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { LojaYouStack } from '../lib/loja-you-stack';

const app = new cdk.App();

new LojaYouStack(app, 'LojaYouStack', {
  // Usa a conta e a região configuradas no seu AWS CLI.
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
