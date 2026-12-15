import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
  DeleteCommand,
  QueryCommand,
  BatchWriteCommand,
  BatchGetCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { env } from '../env';

let cached: DynamoDBDocumentClient | undefined;

export function docClient(): DynamoDBDocumentClient {
  if (cached) return cached;

  const endpoint = env.dynamoEndpoint();
  const base = new DynamoDBClient(
    endpoint
      ? {
          endpoint,
          region: env.region(),
          credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
        }
      : { region: env.region() },
  );

  cached = DynamoDBDocumentClient.from(base, { marshallOptions: { removeUndefinedValues: true } });

  return cached;
}

export const table = () => env.table();

export async function putItem(item: object, condition?: string): Promise<void> {
  await docClient().send(
    new PutCommand({
      TableName: table(),
      Item: item as Record<string, unknown>,
      ...(condition ? { ConditionExpression: condition } : {}),
    }),
  );
}

export async function getItem<T = Record<string, unknown>>(
  PK: string,
  SK: string,
  consistent = false,
): Promise<T | null> {
  const r = await docClient().send(
    new GetCommand({ TableName: table(), Key: { PK, SK }, ConsistentRead: consistent }),
  );

  return (r.Item as T | undefined) ?? null;
}

const REMOVE = Symbol('remove');

export async function updateItem(
  PK: string,
  SK: string,
  updates: Record<string, unknown>,
  opts?: { condition?: string; names?: Record<string, string> },
): Promise<void> {
  const setKeys = Object.keys(updates).filter((k) => updates[k] !== REMOVE);
  const removeKeys = Object.keys(updates).filter((k) => updates[k] === REMOVE);

  if (!setKeys.length && !removeKeys.length) return;

  const names: Record<string, string> = { ...(opts?.names ?? {}) };
  const values: Record<string, unknown> = {};
  const setParts: string[] = [];

  for (const k of setKeys) {
    const alias = names[k] ?? k;

    if (!names[k]) names[k] = k;

    const vAlias = `:v_${k}`;

    values[vAlias] = updates[k];
    setParts.push(`#${alias} = ${vAlias}`);
  }

  const parts: string[] = [];

  if (setParts.length) parts.push(`SET ${setParts.join(', ')}`);

  if (removeKeys.length)
    parts.push(
      `REMOVE ${removeKeys
        .map((k) => {
          names[k] = k;

          return `#${k}`;
        })
        .join(', ')}`,
    );

  await docClient().send(
    new UpdateCommand({
      TableName: table(),
      Key: { PK, SK },
      UpdateExpression: parts.join(' '),
      ExpressionAttributeNames: Object.fromEntries(
        Object.entries(names).map(([k, v]) => [`#${k}`, v]),
      ),
      ...(Object.keys(values).length ? { ExpressionAttributeValues: values } : {}),
      ...(opts?.condition ? { ConditionExpression: opts.condition } : {}),
    }),
  );
}

export { REMOVE };

export async function deleteItem(PK: string, SK: string): Promise<void> {
  await docClient().send(new DeleteCommand({ TableName: table(), Key: { PK, SK } }));
}

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));

  return out;
}

export async function batchDelete(keys: Array<{ PK: string; SK: string }>): Promise<void> {
  for (const group of chunk(keys, 25)) {
    if (!group.length) continue;

    await docClient().send(
      new BatchWriteCommand({
        RequestItems: { [table()]: group.map((Key) => ({ DeleteRequest: { Key } })) },
      }),
    );
  }
}

export async function batchPut(items: Array<object>): Promise<void> {
  for (const group of chunk(items, 25)) {
    if (!group.length) continue;

    await docClient().send(
      new BatchWriteCommand({
        RequestItems: {
          [table()]: group.map((Item) => ({
            PutRequest: { Item: Item as Record<string, unknown> },
          })),
        },
      }),
    );
  }
}

export async function batchGet<T = Record<string, unknown>>(
  keys: Array<{ PK: string; SK: string }>,
): Promise<Array<T>> {
  const out: T[] = [];

  for (const group of chunk(keys, 100)) {
    if (!group.length) continue;

    const r = await docClient().send(
      new BatchGetCommand({ RequestItems: { [table()]: { Keys: group } } }),
    );

    out.push(...((r.Responses?.[table()] ?? []) as T[]));
  }

  return out;
}

export async function transactWrite(items: Array<Record<string, unknown>>): Promise<void> {
  await docClient().send(new TransactWriteCommand({ TransactItems: items as never }));
}

export interface QueryOpts {
  indexName?: string;
  pkAttr?: string;
  limit?: number;
  scanForward?: boolean;
  skBeginsWith?: string;
  filterExpression?: string;
  expressionAttributeValues?: Record<string, unknown>;
  exclusiveStartKey?: Record<string, unknown>;
}

/** Query by PK (table or GSI). Paginates fully unless limit given without all=true. */
export async function queryBy<T = Record<string, unknown>>(
  pkValue: string,
  opts: QueryOpts = {},
): Promise<T[]> {
  const out: T[] = [];
  let startKey: Record<string, unknown> | undefined = opts.exclusiveStartKey;
  const names: Record<string, string> = { '#pk': opts.indexName ? 'GSI1PK' : 'PK' };
  // Caller controls which key attribute via indexName convention:
  // - table query: PK ; GSI1: GSI1PK ; GSI2: GSI2PK (pass via pkAttr in opts through indexName map below)
  const pkAttr =
    (opts as QueryOpts & { pkAttr?: string }).pkAttr ?? (opts.indexName ? 'GSI1PK' : 'PK');

  names['#pk'] = pkAttr;

  const values: Record<string, unknown> = {
    ':pk': pkValue,
    ...(opts.expressionAttributeValues ?? {}),
  };
  let keyCondition = '#pk = :pk';

  if (opts.skBeginsWith) {
    const skAttr = opts.indexName ? (opts.indexName === 'GSI2' ? 'GSI2SK' : 'GSI1SK') : 'SK';

    names['#sk'] = skAttr;
    values[':skp'] = opts.skBeginsWith;
    keyCondition += ` AND begins_with(#sk, :skp)`;
  }

  do {
    const r = await docClient().send(
      new QueryCommand({
        TableName: table(),
        IndexName: opts.indexName,
        KeyConditionExpression: keyCondition,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        ScanIndexForward: opts.scanForward ?? true,
        ...(opts.limit ? { Limit: opts.limit } : {}),
        ...(opts.filterExpression ? { FilterExpression: opts.filterExpression } : {}),
        ...(startKey ? { ExclusiveStartKey: startKey } : {}),
      }),
    );

    out.push(...((r.Items ?? []) as T[]));
    startKey = r.LastEvaluatedKey as Record<string, unknown> | undefined;

    if (opts.limit) break;
  } while (startKey);

  return out;
}

export const queryGSI1 = <T = Record<string, unknown>>(v: string, o: QueryOpts = {}) =>
  queryBy<T>(v, { ...o, indexName: 'GSI1', pkAttr: 'GSI1PK' });

export const queryGSI2 = <T = Record<string, unknown>>(v: string, o: QueryOpts = {}) =>
  queryBy<T>(v, { ...o, indexName: 'GSI2', pkAttr: 'GSI2PK' });
