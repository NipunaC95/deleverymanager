import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as path from 'node:path';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as iam from 'aws-cdk-lib/aws-iam';
import { ROUTES } from './routes';

export interface DeliveryManagerStackProps extends cdk.StackProps { stage: string }

export class DeliveryManagerStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: DeliveryManagerStackProps) {
    super(scope, id, props);
    const stage = props.stage;
    const ctx = (k: string, fallback = '') => String(this.node.tryGetContext(k) ?? process.env[k.toUpperCase()] ?? fallback);
    const jwtSecret = ctx('jwtSecret', process.env.JWT_SECRET ?? 'dev-only-insecure-secret-change-me');
    const googleClientId = ctx('googleClientId', process.env.GOOGLE_CLIENT_ID ?? '');
    const googleClientSecret = ctx('googleClientSecret', process.env.GOOGLE_CLIENT_SECRET ?? '');
    const adminAllowedEmails = ctx('adminAllowedEmails', process.env.ADMIN_ALLOWED_EMAILS ?? '');
    const callbackUrls = ctx('callbackUrls', 'http://localhost:5173/admin/login,http://localhost:4173/admin/login').split(',').map((s) => s.trim()).filter(Boolean);
    const isProd = stage === 'prod';

    // ---------------- DynamoDB (single table) ----------------
    const table = new dynamodb.Table(this, 'MainTable', {
      tableName: `delivery-manager-${stage}`,
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: isProd,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      removalPolicy: isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
    });
    table.addGlobalSecondaryIndex({ indexName: 'GSI1', partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING }, sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING } });
    table.addGlobalSecondaryIndex({ indexName: 'GSI2', partitionKey: { name: 'GSI2PK', type: dynamodb.AttributeType.STRING }, sortKey: { name: 'GSI2SK', type: dynamodb.AttributeType.STRING } });

    // ---------------- S3 assets bucket ----------------
    const assetsBucket = new s3.Bucket(this, 'AssetsBucket', {
      bucketName: `delivery-manager-assets-${stage}-${cdk.Stack.of(this).account}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: false,
      cors: [{
        allowedMethods: [s3.HttpMethods.PUT, s3.HttpMethods.GET, s3.HttpMethods.HEAD],
        allowedOrigins: ['*'],
        allowedHeaders: ['*'],
        exposedHeaders: ['ETag'],
        maxAge: 3000,
      }],
      removalPolicy: isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: !isProd,
    });

    // ---------------- Cognito (admins only) ----------------
    const preSignUpFn = new lambda.Function(this, 'PreSignUp', {
      code: lambda.Code.fromAsset(path.join(__dirname, '../lambda/presignup')),
      handler: 'index.handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      environment: { ADMIN_ALLOWED_EMAILS: adminAllowedEmails },
      timeout: cdk.Duration.seconds(10),
    });

    const userPool = new cognito.UserPool(this, 'AdminPool', {
      userPoolName: `delivery-manager-admins-${stage}`,
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
      lambdaTriggers: { preSignUp: preSignUpFn },
    });
    new cognito.CfnUserPoolGroup(this, 'AdminGroup', { userPoolId: userPool.userPoolId, groupName: 'admin', description: 'Studio admins' });
    preSignUpFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['cognito-idp:AdminAddUserToGroup'],
      resources: [userPool.userPoolArn],
    }));

    let googleIdp: cognito.UserPoolIdentityProviderGoogle | undefined;
    if (googleClientId && googleClientSecret) {
      googleIdp = new cognito.UserPoolIdentityProviderGoogle(this, 'GoogleIdp', {
        userPool,
        clientId: googleClientId,
        clientSecret: googleClientSecret,
        scopes: ['openid', 'email', 'profile'],
        attributeMapping: { email: cognito.ProviderAttribute.GOOGLE_EMAIL, givenName: cognito.ProviderAttribute.GOOGLE_GIVEN_NAME, familyName: cognito.ProviderAttribute.GOOGLE_FAMILY_NAME },
      });
    }
    const domainPrefix = ctx('cognitoDomainPrefix', `delivery-manager-${stage}-${cdk.Stack.of(this).account.slice(-6)}`);
    const userPoolDomain = userPool.addDomain('PoolDomain', { cognitoDomain: { domainPrefix } });
    const userPoolClient = userPool.addClient('WebClient', {
      userPoolClientName: `delivery-manager-web-${stage}`,
      generateSecret: false,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls,
        logoutUrls: callbackUrls,
      },
      supportedIdentityProviders: googleIdp ? [cognito.UserPoolClientIdentityProvider.GOOGLE] : [cognito.UserPoolClientIdentityProvider.COGNITO],
      authFlows: { userSrp: true },
      preventUserExistenceErrors: true,
      readAttributes: new cognito.ClientAttributes().withStandardAttributes({ email: true, givenName: true, familyName: true }),
      writeAttributes: new cognito.ClientAttributes().withStandardAttributes({ email: true }),
    });

    // ---------------- Per-route Lambdas ----------------
    const lambdaEnv: Record<string, string> = {
      DYNAMODB_TABLE: table.tableName,
      S3_BUCKET_NAME: assetsBucket.bucketName,
      JWT_SECRET: jwtSecret,
      ADMIN_ALLOWED_EMAILS: adminAllowedEmails,
      COGNITO_DOMAIN: userPoolDomain.domainName,
      COGNITO_CLIENT_ID: userPoolClient.userPoolClientId,
      FRONTEND_ORIGIN: ctx('frontendOrigin', ''),
      NOTIFICATION_WEBHOOK_URL: ctx('notificationWebhookUrl', process.env.NOTIFICATION_WEBHOOK_URL ?? ''),
      RESEND_API_KEY: ctx('resendApiKey', process.env.RESEND_API_KEY ?? ''),
      RESEND_FROM_EMAIL: ctx('resendFromEmail', process.env.RESEND_FROM_EMAIL ?? ''),
    };

    const handlersDir = path.join(__dirname, '../../lambda/handlers');

    // Shared code (logger, db repository, storage, auth, …) ships ONCE as a
    // Lambda Layer instead of being bundled into every function. Handlers
    // import it as `delivery-manager-shared/*`; the package is built from
    // lambda/shared/** by scripts/build-layer.ts (invoked by deploy scripts).
    const sharedLayer = new lambda.LayerVersion(this, 'SharedLayer', {
      layerVersionName: `delivery-manager-shared-${stage}`,
      description: 'Shared Lambda utilities: logger, http adapter, auth, crypto, DynamoDB repository, S3 storage, notify, retention',
      code: lambda.Code.fromAsset(path.join(__dirname, '../../lambda-layer')),
      compatibleRuntimes: [lambda.Runtime.NODEJS_22_X],
      removalPolicy: isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
    });

    const functions = ROUTES.map((route) => {
      const fn = new NodejsFunction(this, `Route-${route.id}`, {
        functionName: `delivery-manager-${route.id}-${stage}`,
        entry: path.join(handlersDir, `${route.entry}.ts`),
        handler: 'handler',
        runtime: lambda.Runtime.NODEJS_22_X,
        memorySize: route.memorySize ?? 512,
        timeout: cdk.Duration.seconds(route.timeoutSeconds ?? 15),
        environment: lambdaEnv,
        layers: [sharedLayer],
        bundling: {
          externalModules: ['@aws-sdk/*', 'delivery-manager-shared', 'delivery-manager-shared/*'],
          minify: false,
          sourceMap: true,
        },
        tracing: lambda.Tracing.ACTIVE,
        logRetention: isProd ? logs.RetentionDays.SIX_MONTHS : logs.RetentionDays.ONE_WEEK,
      });
      table.grantReadWriteData(fn);
      assetsBucket.grantReadWrite(fn);
      return { route, fn };
    });

    // ---------------- HTTP API ----------------
    const api = new apigwv2.HttpApi(this, 'Api', {
      apiName: `delivery-manager-api-${stage}`,
      description: 'Delivery Manager API (per-route Lambdas)',
      corsPreflight: {
        allowOrigins: ['*'],
        allowMethods: [apigwv2.CorsHttpMethod.GET, apigwv2.CorsHttpMethod.POST, apigwv2.CorsHttpMethod.PATCH, apigwv2.CorsHttpMethod.PUT, apigwv2.CorsHttpMethod.DELETE, apigwv2.CorsHttpMethod.OPTIONS],
        allowHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
        maxAge: cdk.Duration.hours(1),
      },
    });

    const jwtAuthorizer = new HttpJwtAuthorizer(`CognitoAuthorizer-${stage}`, `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}`, {
      jwtAudience: [userPoolClient.userPoolClientId],
      identitySource: ['$request.header.Authorization'],
    });

    for (const { route, fn } of functions) {
      api.addRoutes({
        path: route.path,
        methods: [httpMethod(route.method)],
        integration: new HttpLambdaIntegration(`Integration-${route.id}`, fn, { payloadFormatVersion: apigwv2.PayloadFormatVersion.VERSION_2_0 }),
        ...(route.auth === 'admin' ? { authorizer: jwtAuthorizer } : {}),
      });
    }

    // ---------------- Frontend: S3 + CloudFront ----------------
    const frontendBucket = new s3.Bucket(this, 'FrontendBucket', {
      bucketName: `delivery-manager-frontend-${stage}-${cdk.Stack.of(this).account}`,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: isProd ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: !isProd,
    });
    const oac = new cloudfront.S3OriginAccessControl(this, 'Oac');
    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: `Delivery Manager frontend (${stage})`,
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      httpVersion: cloudfront.HttpVersion.HTTP2,
      errorResponses: [
        { httpStatus: 403, responseHttpStatus: 200, responsePagePath: '/index.html', ttl: cdk.Duration.seconds(0) },
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: '/index.html', ttl: cdk.Duration.seconds(0) },
      ],
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(frontendBucket, { originAccessControl: oac }),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new origins.HttpOrigin(`${api.apiId}.execute-api.${this.region}.amazonaws.com`, {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
            originPath: `/${stage === 'dev' ? '' : ''}`,
          }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    });

    // ---------------- Outputs ----------------
    new cdk.CfnOutput(this, 'ApiEndpoint', { value: api.apiEndpoint, exportName: `dm-${stage}-api-endpoint` });
    new cdk.CfnOutput(this, 'DistributionDomainName', { value: distribution.domainName, exportName: `dm-${stage}-cdn-domain` });
    new cdk.CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
    new cdk.CfnOutput(this, 'FrontendBucketName', { value: frontendBucket.bucketName });
    new cdk.CfnOutput(this, 'AssetsBucketName', { value: assetsBucket.bucketName });
    new cdk.CfnOutput(this, 'TableName', { value: table.tableName });
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'CognitoDomain', { value: `${userPoolDomain.domainName}.auth.${this.region}.amazoncognito.com` });
    new cdk.CfnOutput(this, 'SharedLayerArn', { value: sharedLayer.layerVersionArn });
  }
}

function httpMethod(m: string): apigwv2.HttpMethod {
  switch (m) {
    case 'GET': return apigwv2.HttpMethod.GET;
    case 'POST': return apigwv2.HttpMethod.POST;
    case 'PATCH': return apigwv2.HttpMethod.PATCH;
    case 'PUT': return apigwv2.HttpMethod.PUT;
    case 'DELETE': return apigwv2.HttpMethod.DELETE;
    default: return apigwv2.HttpMethod.GET;
  }
}
