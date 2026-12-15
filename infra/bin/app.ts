#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { DeliveryManagerStack } from '../lib/delivery-manager-stack';

const app = new cdk.App();
const stage = app.node.tryGetContext('stage') ?? process.env.STAGE ?? 'dev';
new DeliveryManagerStack(app, `DeliveryManager-${stage}`, {
  stackName: `delivery-manager-${stage}`,
  description: 'Delivery Manager (atelier-proof) — Cognito + per-route Lambdas + API Gateway + DynamoDB + S3 + CloudFront',
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? app.node.tryGetContext('region') ?? 'us-east-1',
  },
  stage,
});
app.synth();
