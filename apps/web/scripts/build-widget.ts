import { build } from 'esbuild';
import path from 'node:path';

const root = process.cwd();

await build({
  entryPoints: [path.join(root, 'src/widget/widget.js')],
  outfile: path.join(root, 'public/widget.min.js'),

  bundle: true,
  minify: true,
  treeShaking: true,
  drop: ['debugger'],

  format: 'iife',
  platform: 'browser',
  target: ['es2020'],

  sourcemap: false,
  legalComments: 'none',

  tsconfig: path.join(root, 'scripts/widget.tsconfig.json'),
});
