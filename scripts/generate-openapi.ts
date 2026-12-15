#!/usr/bin/env node
/**
 * Generates docs/openapi.json + docs/openapi.yaml from infra/lib/routes.ts.
 * Run: npm run openapi:generate
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dump } from 'js-yaml';
import { buildOpenApiSpec } from './openapi-spec';
import { ROUTES } from '../infra/lib/routes';

const root = process.cwd();
const docsDir = join(root, 'docs');
mkdirSync(docsDir, { recursive: true });

const spec = buildOpenApiSpec();
const jsonPath = join(docsDir, 'openapi.json');
const yamlPath = join(docsDir, 'openapi.yaml');
writeFileSync(jsonPath, JSON.stringify(spec, null, 2) + '\n');
writeFileSync(yamlPath, dump(spec, { lineWidth: 120, noRefs: true }));

const paths = Object.keys((spec as { paths: Record<string, unknown> }).paths);
console.log(`Wrote ${jsonPath}`);
console.log(`Wrote ${yamlPath}`);
console.log(`${paths.length} paths / ${ROUTES.length} operations`);
for (const route of ROUTES) {
  if (!paths.includes(route.path)) throw new Error(`Route ${route.path} missing from spec`);
}
