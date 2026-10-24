/**
 * Demo inventory photos: line drawings of each seeded body style, in each seeded paint
 * colour, from three sides (public/media/vehicles/<body>-<colour>-<view>.svg). The seed
 * points vehicles at them (packages/database/seed/build.ts). Run after changing either list:
 *   pnpm --filter @dealership/web exec tsx scripts/build-vehicle-art.ts
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const out = path.join(process.cwd(), 'public/media/vehicles');

/** The seed's exterior colours (packages/database/seed/catalog.ts). */
const PAINT: Record<string, string> = {
  'gun-metallic': '#5b5f63',
  'pearl-white': '#f4f2ec',
  'super-black': '#232326',
  'scarlet-ember': '#8e2a2a',
  'champagne-silver': '#c9bfa8',
  'deep-ocean-blue': '#23405e',
};

const INK = '#151515';
const GLASS = '#2f4148';
const RIM = '#b9bcbd';
const LAMP = '#f3efe2';
const TAIL = '#a3352a';

interface Body {
  /** Side profile, front to the right; the wheels sit on y=400. */
  side: string;
  windows: string;
  pillars: string;
  wheels: [number, number];
  /** Front and rear: roof height and half-width at the shoulders. */
  roof: number;
  shoulder: number;
}

const BODIES: Record<string, Body> = {
  suv: {
    side: 'M90 380 L90 300 Q95 270 130 262 L230 250 L300 170 Q310 160 330 160 L560 160 Q585 160 600 180 L650 250 L700 262 Q725 268 730 300 L730 380 Z',
    windows: 'M318 180 L556 180 Q572 180 582 194 L622 250 L250 250 Z',
    pillars: 'M440 180 L440 250 M540 180 L548 250',
    wheels: [220, 600],
    roof: 160,
    shoulder: 200,
  },
  sedan: {
    side: 'M80 380 L80 312 Q85 286 120 280 L250 268 L330 196 Q340 188 360 188 L520 188 Q540 188 555 200 L620 266 L715 278 Q735 284 738 310 L738 380 Z',
    windows: 'M348 205 L518 205 Q530 205 540 214 L588 266 L282 268 Z',
    pillars: 'M440 205 L440 267',
    wheels: [205, 610],
    roof: 188,
    shoulder: 210,
  },
  pickup: {
    side: 'M70 380 L70 286 L398 286 L420 176 Q424 165 440 165 L590 165 Q606 165 615 180 L655 256 L715 268 Q735 274 738 300 L738 380 Z',
    windows: 'M440 184 L584 184 Q596 184 602 194 L630 256 L428 256 Z',
    pillars: 'M520 184 L520 256 M70 300 L398 300',
    wheels: [200, 610],
    roof: 165,
    shoulder: 205,
  },
};

const VIEWS = ['side', 'front', 'rear'] as const;

function canvas(content: string): string {
  const lines = [];
  for (let x = 32; x < 800; x += 32) lines.push(`M${x} 0V500`);
  for (let y = 32; y < 500; y += 32) lines.push(`M0 ${y}H800`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" width="800" height="500">
<rect width="800" height="500" fill="#f0f8f9"/>
<path d="${lines.join('')}" stroke="#151515" stroke-opacity=".05" stroke-width="1"/>
<ellipse cx="400" cy="412" rx="330" ry="14" fill="#151515" fill-opacity=".08"/>
<path d="M40 412H760" stroke="#dcdcdc" stroke-width="2"/>
${content}
</svg>
`;
}

function wheel(x: number): string {
  return `<circle cx="${x}" cy="370" r="64" fill="#f0f8f9"/>
<circle cx="${x}" cy="370" r="54" fill="${INK}"/>
<circle cx="${x}" cy="370" r="27" fill="${RIM}" stroke="${INK}" stroke-width="3"/>
<circle cx="${x}" cy="370" r="6" fill="${INK}"/>`;
}

function side(body: Body, paint: string): string {
  return canvas(`<path d="${body.side}" fill="${paint}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
<path d="${body.windows}" fill="${GLASS}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
<path d="${body.pillars}" stroke="${INK}" stroke-width="6"/>
<path d="M440 262V360" stroke="${INK}" stroke-opacity=".5" stroke-width="2"/>
<rect x="700" y="276" width="30" height="16" rx="2" fill="${LAMP}" stroke="${INK}" stroke-width="2"/>
<rect x="${body.side.startsWith('M70') ? 70 : 82}" y="296" width="16" height="22" rx="2" fill="${TAIL}" stroke="${INK}" stroke-width="2"/>
${body.wheels.map(wheel).join('\n')}`);
}

/** Front and rear share the outline; the glass, lamps and grille differ. */
function end(body: Body, paint: string, view: 'front' | 'rear'): string {
  const left = 400 - body.shoulder;
  const right = 400 + body.shoulder;
  const top = body.roof;
  const outline = `M${left} 392 L${left} 300 Q${left + 5} 266 ${left + 50} 256 L${left + 90} ${top + 15} Q${left + 100} ${top} ${left + 120} ${top} L${right - 120} ${top} Q${right - 100} ${top} ${right - 90} ${top + 15} L${right - 50} 256 Q${right - 5} 266 ${right} 300 L${right} 392 Z`;
  const glass = `M${left + 105} ${top + 20} L${right - 105} ${top + 20} L${right - 70} 250 L${left + 70} 250 Z`;
  const lamp = view === 'front' ? LAMP : TAIL;
  const middle =
    view === 'front'
      ? `<rect x="330" y="298" width="140" height="46" rx="2" fill="${INK}"/><path d="M340 313H460M340 329H460" stroke="#5b5f63" stroke-width="3"/>`
      : `<rect x="360" y="318" width="80" height="26" rx="2" fill="#ffffff" stroke="${INK}" stroke-width="2"/>`;
  return canvas(`<rect x="${left + 14}" y="360" width="56" height="50" rx="6" fill="${INK}"/>
<rect x="${right - 70}" y="360" width="56" height="50" rx="6" fill="${INK}"/>
<path d="${outline}" fill="${paint}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
<path d="${glass}" fill="${GLASS}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
<rect x="${left + 22}" y="276" width="78" height="22" rx="2" fill="${lamp}" stroke="${INK}" stroke-width="2"/>
<rect x="${right - 100}" y="276" width="78" height="22" rx="2" fill="${lamp}" stroke="${INK}" stroke-width="2"/>
${middle}
<path d="M${left + 10} 366H${right - 10}" stroke="${INK}" stroke-opacity=".5" stroke-width="2"/>`);
}

await mkdir(out, { recursive: true });
for (const [name, body] of Object.entries(BODIES))
  for (const [colour, paint] of Object.entries(PAINT))
    for (const view of VIEWS)
      await writeFile(
        path.join(out, `${name}-${colour}-${view}.svg`),
        view === 'side' ? side(body, paint) : end(body, paint, view),
      );
console.log(
  `Wrote ${Object.keys(BODIES).length * Object.keys(PAINT).length * VIEWS.length} images to ${out}`,
);
