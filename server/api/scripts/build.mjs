// Empacota a API (com as regras de src/domain) em dist/*.js para rodar só com `node`.
import { build } from 'esbuild';
await build({
  entryPoints: ['src/index.ts', 'src/migrate.ts', 'src/seedExams.ts'],
  outdir: 'dist', bundle: true, platform: 'node', target: 'node22', format: 'esm', sourcemap: true,
  packages: 'external',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
console.log('dist/ pronto');
