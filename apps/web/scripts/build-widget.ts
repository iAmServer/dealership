import { build, type BuildOptions } from 'esbuild';
import path from 'node:path';

const root = process.cwd();

const options: BuildOptions = {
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
};

// The chat widget, and LiveKit for its voice calls (loaded only when calls are offered).
await Promise.all([
  build({
    ...options,
    entryPoints: [path.join(root, 'src/widget/widget.js')],
    outfile: path.join(root, 'public/widget.min.js'),
  }),
  build({
    ...options,
    entryPoints: [path.join(root, 'src/widget/livekit.js')],
    outfile: path.join(root, 'public/widget-livekit.min.js'),
  }),
]);
