import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { KNOWN_MODELS, type Capability, type DeviceModel, supports } from '../src/protocol/model';

const PAGE = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');

/** The table's columns, left to right: i, i One, i Prime, Iluma, One, Prime. */
const COLUMNS: readonly DeviceModel[] = [
  'iluma-i',
  'iluma-i-one',
  'iluma-i-prime',
  'iluma',
  'iluma-one',
  'iluma-prime',
];

type RowCheck = (model: DeviceModel) => boolean;

const ROWS: Readonly<Record<string, RowCheck>> = {
  'page.matrix.basics': () => true,
  'page.matrix.find': (model) => supports(model, 'lock'),
  'page.matrix.light': (model) => supports(model, 'brightness') && supports(model, 'vibration'),
  'page.matrix.chargeVibration': (model) => supports(model, 'charge-vibration'),
  'page.matrix.gesture': (model) => supports(model, 'smartgesture'),
  'page.matrix.autoStart': (model) => supports(model, 'autostart'),
  'page.matrix.flex': (model) => supports(model, 'flexpuff') && supports(model, 'flexbattery'),
};

interface MatrixRow {
  readonly key: string;
  readonly cells: readonly boolean[];
}

function matrixRows(): MatrixRow[] {
  const table = /<table class="matrix"[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/.exec(PAGE)?.[1] ?? '';
  return [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((match) => {
    const row = match[1] ?? '';
    const key = /<th scope="row" data-i18n="([^"]+)"/.exec(row)?.[1] ?? '';
    const cells = [...row.matchAll(/<td([^>]*)>([^<]*)<\/td>/g)].map(
      (cell) => !/class="no"/.test(cell[1] ?? ''),
    );
    return { key, cells };
  });
}

describe('the landing page', () => {
  it('folds the intro cards like the reference cards, all closed', () => {
    for (const id of ['before-title', 'tiles-title', 'privacy-title', 'models-title']) {
      const folded = new RegExp(`<details class="card fold">\\s*<summary><h2[^>]*id="${id}"`).test(PAGE);
      expect(folded, id).toBe(true);
    }
    expect(PAGE).not.toMatch(/<details class="card fold"[^>]*\sopen/);
  });

  it('keeps the fork credit and its repository links in the footer only', () => {
    const header = /<header[\s\S]*?<\/header>/.exec(PAGE)?.[0] ?? '';
    const footer = /<footer[\s\S]*?<\/footer>/.exec(PAGE)?.[0] ?? '';
    expect(header).not.toMatch(/Sphere|fork/i);
    for (const link of [
      'https://github.com/shabbybastard/IGOOSE',
      'https://github.com/SIDECHANNEL1/Sphere',
      'https://github.com/V-VX/iqos',
      'https://github.com/V-VX/iqos_cli',
    ]) {
      expect(footer, link).toContain(`href="${link}"`);
    }
    expect(footer).toMatch(/data-i18n="page\.credits\.forkBefore"/);
    expect(footer).toMatch(/href="\.\/font-license\.txt"/);
    expect(footer).toMatch(/<p data-i18n="page\.credits\.drawings">/);
  });

  it('lists every shipped font file and its source in the font licence', () => {
    const licence = readFileSync(resolve(process.cwd(), 'public/font-license.txt'), 'utf8');
    for (const file of readdirSync(resolve(process.cwd(), 'src/assets/fonts'))) {
      expect(licence, file).toContain(file);
    }
    for (const source of [
      'https://github.com/anomalyco/openmono',
      'https://github.com/Instrument/instrument-sans',
      'https://github.com/notofonts/noto-cjk',
      'https://github.com/vercel/geist-font',
    ]) {
      expect(licence, source).toContain(source);
    }
    expect(licence).toContain('SIL Open Font License, Version 1.1');
  });

  it('lists the six models the matrix columns name', () => {
    expect([...COLUMNS].sort()).toEqual([...KNOWN_MODELS].sort());
  });

  it('matches the capability matrix in protocol/model.ts', () => {
    const rows = matrixRows();
    expect(rows.map((row) => row.key)).toEqual(Object.keys(ROWS));
    for (const row of rows) {
      expect(row.cells, row.key).toHaveLength(COLUMNS.length);
      const expected = COLUMNS.map(ROWS[row.key] ?? (() => false));
      expect(row.cells, row.key).toEqual(expected);
    }
  });

  it('names every capability in the model matrix at least once', () => {
    const capabilities: Capability[] = [
      'brightness',
      'vibration',
      'flexpuff',
      'flexbattery',
      'smartgesture',
      'autostart',
      'lock',
      'charge-vibration',
    ];
    for (const capability of capabilities) {
      expect(COLUMNS.some((model) => supports(model, capability)), capability).toBe(true);
    }
  });
});
