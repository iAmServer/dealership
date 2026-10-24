import { build, type BuildOptions } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = process.cwd();
const require = createRequire(import.meta.url);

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

// The design's typefaces (docs/DESIGN.md), served next to the widget: a dealership's
// site has none of them, and visitors' browsers shouldn't be sent to a font CDN.
const FONTS = [
  '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2',
];
const fonts = path.join(root, 'public/widget/fonts');
await mkdir(fonts, { recursive: true });
for (const font of FONTS)
  await copyFile(require.resolve(font), path.join(fonts, path.basename(font)));
