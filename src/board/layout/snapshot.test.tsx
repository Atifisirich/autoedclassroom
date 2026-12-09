// Renders three sample beats through the real BoardStage (server-side) and checks them with the critic.
// Set LAYOUT_SNAPSHOT_DIR (see scripts/layout-snapshot.mjs) to also write the boards as SVG files.
// @ts-ignore -- node types are not part of the app's tsconfig
import { mkdirSync, writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Beat } from '../../shared/teaching/types';
import { BoardStage } from '../BoardStage';
import { BoardEngine } from '../engine';
import { beatToSegment, critiqueScene, newLayoutState } from './index';

const beats: { name: string; beats: Beat[] }[] = [
  { name: 'fractions-halves', beats: [{
    id: 'f1', move: 'explain', narration: 'Today we learn equivalent fractions. Look at half a roti. If we cut it into four equal parts, two parts are the same as one half.',
    ops: [
      { at: 0, op: { op: 'title', text: 'Equivalent fractions' } },
      { at: 7, op: { op: 'line', id: 'rule', text: 'Equal fractions name the same amount', role: 'rule' } },
      { at: 12, op: { op: 'figure', id: 'bars', kind: 'bars', spec: { values: [1, 2, 4], labels: ['1/2', '2/4', '4/8'] }, caption: 'Same height, same amount' } },
      { at: 20, op: { op: 'math', id: 'eq', steps: [{ latex: '\\frac{1}{2} = \\frac{2}{4}', reason: 'multiply top and bottom by 2' }, { latex: '\\frac{2}{4} = \\frac{4}{8}', reason: 'multiply by 2 again' }] } },
      { at: 22, op: { op: 'circle', target: 'eq', colour: 'red' } },
      { at: 26, op: { op: 'callout', id: 'tip', tone: 'tip', text: 'Whatever you do to the top, do to the bottom' } },
    ] }] },
  { name: 'split-rule-example', beats: [{
    id: 's1', move: 'worked', narration: 'Here is the rule on the left and an example on the right. Say we solve two x plus three equals eleven.',
    ops: [
      { at: 0, op: { op: 'split', left: 'The rule', right: 'Example' } },
      { at: 2, op: { op: 'line', id: 'r1', text: 'Do the same to both sides', role: 'rule' } },
      { at: 5, op: { op: 'line', id: 'r2', text: 'Undo adding by subtracting', role: 'note' } },
      { at: 10, op: { op: 'math', id: 'w', steps: [{ latex: '2x + 3 = 11' }, { latex: '2x = 8', reason: 'take 3 from both sides' }, { latex: 'x = 4', reason: 'divide by 2' }] } },
      { at: 17, op: { op: 'underline', target: 'r2', colour: 'orange' } },
      { at: 18, op: { op: 'parking', text: 'What if x is on both sides?' } },
    ] }] },
  { name: 'timeline-and-cell', beats: [{
    id: 't1', move: 'explain', narration: 'The cell is the smallest unit of life. Robert Hooke first saw cells in nineteen sixty five, I mean sixteen sixty five.',
    ops: [
      { at: 0, op: { op: 'title', text: 'The cell' } },
      { at: 3, op: { op: 'figure', id: 'cell', kind: 'diagram', spec: { libraryId: 'plant_cell', labels: ['Nucleus', 'Cell wall'] }, caption: 'A plant cell' } },
      { at: 5, op: { op: 'point', target: 'cell' } },
      { at: 12, op: { op: 'line', id: 'h', text: 'Robert Hooke saw the first cells', role: 'rule' } },
      { at: 14, op: { op: 'figure', id: 'tl', kind: 'timeline', spec: { events: [{ when: '1665', label: 'Hooke sees cells' }, { when: '1838', label: 'Cell theory' }, { when: '1953', label: 'DNA shape' }] } } },
    ] }] },
];

describe('layout snapshots', () => {
  for (const sample of beats) {
    it(`${sample.name} lays out cleanly and renders`, () => {
      const dir = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env.LAYOUT_SNAPSHOT_DIR;
      let state = newLayoutState();
      const engine = new BoardEngine();
      for (const beat of sample.beats) {
        const r = beatToSegment(beat, state);
        expect(r.warnings).toEqual([]);
        expect(critiqueScene(r.segment.commands, { initial: state }).errors).toEqual([]);
        for (const c of r.segment.commands) engine.apply(c.cmd, { instant: true });
        state = r.state;
      }
      const html = renderToStaticMarkup(<BoardStage engine={engine} />);
      const svg = /<svg[\s\S]*<\/svg>/.exec(html)?.[0] ?? '';
      expect(svg).toContain('data-el-id');
      if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(`${dir}/${sample.name}.svg`, svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" ')); }
    });
  }
});
