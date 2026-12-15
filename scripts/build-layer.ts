#!/usr/bin/env node
/**
 * Builds the shared Lambda Layer from lambda/shared/**.
 *
 * Output: lambda-layer/nodejs/node_modules/delivery-manager-shared/**.js
 * (CommonJS, transpiled per-file with esbuild; cross-imports stay relative
 * inside the package, `@shared/types` values are aliased to the copied
 * types.js). Also refreshed: a repo-root node_modules symlink so local
 * tooling (tsx dev shim) can resolve `delivery-manager-shared/*`.
 *
 * Run before `cdk synth/deploy` (wired into root scripts + deploy.ts).
 * Generated JS is git-ignored (it lives under a node_modules/ directory).
 */
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const sharedDir = join(root, 'lambda/shared');
const layerPkgDir = join(root, 'lambda-layer/nodejs/node_modules/delivery-manager-shared');

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...tsFiles(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

function rewriteSharedTypesSpecifiers(dir: string) {
  // `@shared/types` runtime values are copied to ./types.js at the package
  // root; rewrite the emitted require() specifiers of root-level files.
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) rewriteSharedTypesSpecifiers(full);
    else if (entry.name.endsWith('.js')) {
      const src = readFileSync(full, 'utf8');
      const updated = src.split('"@shared/types"').join('"./types"').split("'@shared/types'").join("'./types'");
      if (updated !== src) writeFileSync(full, updated);
    }
  }
}

function compileWithTsc(outDir: string) {
  // CommonJS output via tsc (lambda-layer/tsconfig.build.json carries the
  // @shared/types path mapping tsc needs): `exports.x = …` assignments are
  // statically detectable by Node's ESM loader (named imports from CJS work
  // locally and in Lambda). Cross-imports stay as relative requires.
  void outDir;
  execSync('npx tsc -p lambda-layer/tsconfig.build.json', { cwd: root, stdio: 'inherit' });
}

async function main() {
  if (existsSync(layerPkgDir)) rmSync(layerPkgDir, { recursive: true, force: true });
  mkdirSync(layerPkgDir, { recursive: true });

  const files = tsFiles(sharedDir);
  const buildDir = join(root, 'lambda-layer/.tsbuild');
  if (existsSync(buildDir)) rmSync(buildDir, { recursive: true, force: true });
  compileWithTsc(buildDir);
  // tsc preserves the common root (repo root): lambda/shared/** + shared/types.js
  for (const file of files) {
    const rel = relative(sharedDir, file).split(sep).join('/');
    const built = join(buildDir, 'lambda/shared', rel.replace(/\.ts$/, '.js'));
    const dest = join(layerPkgDir, rel.replace(/\.ts$/, '.js'));
    mkdirSync(join(dest, '..'), { recursive: true });
    cpSync(built, dest);
    console.log(`layer: ${rel} -> ${rel.replace(/\.ts$/, '.js')}`);
  }
  cpSync(join(buildDir, 'shared/types.js'), join(layerPkgDir, 'types.js'));
  console.log('layer: shared/types.ts -> types.js');
  rmSync(buildDir, { recursive: true, force: true });
  rewriteSharedTypesSpecifiers(layerPkgDir);

  writeFileSync(
    join(layerPkgDir, 'package.json'),
    JSON.stringify({ name: 'delivery-manager-shared', version: '1.0.0', private: true, main: 'index.js' }, null, 2) + '\n',
  );
  writeFileSync(
    join(layerPkgDir, 'index.js'),
    "// Barrel for the delivery-manager-shared layer package.\nmodule.exports = {\n  logger: require('./logger'),\n  http: require('./http'),\n  auth: require('./auth'),\n  crypto: require('./crypto'),\n  env: require('./env'),\n  storage: require('./storage'),\n  notify: require('./notify'),\n  retention: require('./retention'),\n  galleryMapper: require('./galleryMapper'),\n  annotations: require('./annotations'),\n  clientPortal: require('./clientPortal'),\n  db: require('./db/client'),\n  repository: require('./db/repository'),\n};\n",
  );

  // Local resolution for tsx/dev shim: root node_modules/delivery-manager-shared -> layer package.
  const linkPath = join(root, 'node_modules/delivery-manager-shared');
  if (!existsSync(linkPath)) {
    symlinkSync('../lambda-layer/nodejs/node_modules/delivery-manager-shared', linkPath, 'junction');
    console.log('linked node_modules/delivery-manager-shared -> layer package');
  }
  console.log('Layer build complete:', join(layerPkgDir));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
