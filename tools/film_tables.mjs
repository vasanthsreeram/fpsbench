// Writes src/film_tables.blood: the parts of the operators and weapons, copied from the web viewer,
// so both show the same people. Run it again after changing operators.js or weapons.js:
//   node tools/film_tables.mjs [FOLDER_WITH_node_modules]
import { mkdtempSync, readFileSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const viewer = join(root, 'frontend/src');
const dir = mkdtempSync(join(tmpdir(), 'film-'));
symlinkSync(join(resolve(process.argv[2] || join(root, 'frontend')), 'node_modules'), join(dir, 'node_modules'));
writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
// Stands in for the viewer's geometry: it only notes what is asked for.
writeFileSync(join(dir, 'geo.js'), `
export const box = (w, h, d, r = 0.012) => ['box', w, h, d, Math.min(r, w * 0.45, h * 0.45, d * 0.45)];
export const rod = (r1, r2, len, n, open = false) => ['rod', r1, r2, len, open ? 1 : 0];
export const ball = (r) => ['ball', r];
export const shell = (r, width, from, to, center = 90) => ['shell', r, width, from, to, center];
export const wedge = (w, h, d, topW, topD, shiftZ = 0) => ['wedge', w, h, d, topW, topD, shiftZ];
export const limb = (r1, r2, len) => ['limb', r1, r2, len];
export const wear = (m) => m;
export class Parts {
  constructor() { this.rows = []; }
  add(material, g, color, pos = [0, 0, 0], rot = [0, 0, 0], scale = 1) {
    this.rows.push([material, color, pos, rot, Array.isArray(scale) ? scale : [scale, scale, scale], g]);
    return this;
  }
}`);
const copy = (name, more) => writeFileSync(join(dir, name), readFileSync(join(viewer, name), 'utf8') + more);
copy('operators.js', '\nexport { LOOKS, torso, hips, upperArm, foreArm, shoulderPad, thigh, shin, foot };');
copy('weapons.js', '\nexport { BUILD };');
const o = await import(join(dir, 'operators.js'));
const w = await import(join(dir, 'weapons.js'));
const { Parts } = await import(join(dir, 'geo.js'));

const num = (x) => String(Math.round(x * 1e4) / 1e4).replace(/^(-?)0\./, '$1.').replace(/^-0$/, '0');
const tones = o.tones([200, 100, 50]);
const toneOf = (c) => (typeof c === 'string' ? c : c === 'accent' ? c : Object.keys(tones).find((k) => tones[k] === c));
const show = (title, p) => (p ? [`= ${title}`, ...p.rows.map(([m, c, pos, rot, scale, g]) =>
  [g[0], m, toneOf(c), ...[...pos, ...rot, ...scale, ...g.slice(1)].map(num)].join(' '))] : []);

const people = [];
for (const [name, look] of Object.entries(o.LOOKS)) {
  const head = new Parts();
  look.head(head, tones);
  const pants = tones[look.pants] || look.pants;
  people.push(`@ ${name} ${num(look.wide)}`, ...show('head', head), ...show('torso', o.torso(look, tones)), ...show('hips', o.hips(look, tones, pants)));
  for (const [i, s] of [[0, -1], [1, 1]]) {
    people.push(...show(`upper${i}`, o.upperArm(look, tones, s)), ...show(`lower${i}`, o.foreArm(look, tones, s)), ...show(`pad${i}`, o.shoulderPad(look, tones, s)),
      ...show(`thigh${i}`, o.thigh(look, tones, s, pants)), ...show(`shin${i}`, o.shin(look, tones)), ...show(`foot${i}`, o.foot(look, tones)));
  }
}
const guns = [];
for (const [name, build] of Object.entries(w.BUILD)) {
  const p = new Parts();
  const info = build(p, 'accent');
  guns.push(`@ ${name} ${(info.fore || [9, 9, 9]).map(num).join(' ')} ${info.mag.map(num).join(' ')} ${num(info.muzzle)} ${num(info.butt)}`, ...show('gun', p));
}
const block = (name, doc, lines) => `/// ${doc}\nconst ${name}: str = """\n${lines.map((l) => '    ' + l).join('\n')}\n    """\n`;
writeFileSync(join(root, 'src/film_tables.blood'), `namespace fpsbench

// Written by tools/film_tables.mjs from the web viewer's operators and weapons. Don't edit it by hand.
// A line is: shape, material, color, position, turn, scale, and the sizes of the shape.

${block('FILM_PEOPLE', 'The bodies. "@" starts an operator and "=" one of its bones.', people)}
${block('FILM_GUNS', 'The weapons: after the name come the front grip, the magazine, the muzzle and the back end.', guns)}`);
console.log(people.length, guns.length);
