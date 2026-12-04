import { T, line, type DiagramDef } from './kit';

type Pt = [number, number];
/** n short strokes across the middle of side pq (marks equal sides). */
function Ticks({ p, q, n }: { p: Pt; q: Pt; n: number }) {
  const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
  const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  return (
    <g>
      {Array.from({ length: n }, (_, i) => {
        const o = (i - (n - 1) / 2) * 7;
        const cx = mx + ux * o, cy = my + uy * o;
        return <line key={i} x1={cx - uy * 8} y1={cy + ux * 8} x2={cx + uy * 8} y2={cy - ux * 8} stroke="#d64545" strokeWidth={2.5} strokeLinecap="round" />;
      })}
    </g>
  );
}
const tri = (pts: Pt[], fill: string) => <polygon points={pts.map((p) => p.join(',')).join(' ')} fill={fill} stroke="#1b2430" strokeWidth={3} strokeLinejoin="round" />;
const EQ: Pt[] = [[45, 172], [145, 172], [95, 85.4]];
const ISO: Pt[] = [[220, 172], [300, 172], [260, 66]];
const SCA: Pt[] = [[370, 172], [490, 172], [470, 96]];
const ACU: Pt[] = [[45, 362], [145, 362], [105, 272]];
const RIG: Pt[] = [[220, 362], [300, 362], [220, 266]];
const OBT: Pt[] = [[390, 362], [480, 362], [350, 287]];

export const triangleTypes: DiagramDef = {
  id: 'triangle_types', title: 'Types of triangles',
  art: (
    <g>
      <T x={16} y={40} anchor="start" size={24} fill="#2563d9">By sides</T>
      <T x={16} y={236} anchor="start" size={24} fill="#2563d9">By angles</T>
      {tri(EQ, 'rgba(47,111,237,.14)')}<Ticks p={EQ[0]} q={EQ[1]} n={1} /><Ticks p={EQ[1]} q={EQ[2]} n={1} /><Ticks p={EQ[2]} q={EQ[0]} n={1} />
      {tri(ISO, 'rgba(31,157,107,.16)')}<Ticks p={ISO[1]} q={ISO[2]} n={2} /><Ticks p={ISO[2]} q={ISO[0]} n={2} />
      {tri(SCA, 'rgba(242,154,48,.2)')}<Ticks p={SCA[0]} q={SCA[1]} n={1} /><Ticks p={SCA[1]} q={SCA[2]} n={2} /><Ticks p={SCA[2]} q={SCA[0]} n={3} />
      {tri(ACU, 'rgba(47,111,237,.14)')}
      {tri(RIG, 'rgba(31,157,107,.16)')}<path d="M220 346 H236 V362" {...line} stroke="#d64545" />
      {tri(OBT, 'rgba(242,154,48,.2)')}<path d="M408 362 A18 18 0 0 0 381.5 346" {...line} stroke="#d64545" />
    </g>
  ),
  labels: [
    { key: 'Equilateral', text: 'Equilateral', at: [95, 202], anchor: 'middle' },
    { key: 'Isosceles', text: 'Isosceles', at: [260, 202], anchor: 'middle' },
    { key: 'Scalene', text: 'Scalene', at: [430, 202], anchor: 'middle' },
    { key: 'Acute', text: 'Acute-angled', at: [95, 392], anchor: 'middle' },
    { key: 'Right', text: 'Right-angled', at: [260, 392], anchor: 'middle' },
    { key: 'Obtuse', text: 'Obtuse-angled', at: [430, 392], anchor: 'middle' },
  ],
};

const WALL: { n: number; fill: string; name: string }[] = [
  { n: 1, fill: '#ffe08a', name: '1 whole' }, { n: 2, fill: '#f9b9a0', name: 'halves' }, { n: 3, fill: '#bfe3b4', name: 'thirds' },
  { n: 4, fill: '#a9d4f5', name: 'quarters' }, { n: 6, fill: '#d9c6f2', name: 'sixths' }, { n: 8, fill: '#f6c7dd', name: 'eighths' },
];
export const fractionBar: DiagramDef = {
  id: 'fraction_bar', title: 'Fraction wall',
  art: (
    <g>
      {WALL.map((row, r) => Array.from({ length: row.n }, (_, i) => {
        const w = 400 / row.n, x = 104 + i * w, y = 34 + r * 60;
        return (
          <g key={`${r}-${i}`}>
            <rect x={x} y={y} width={w} height={50} fill={row.fill} stroke="#1b2430" strokeWidth={2.5} />
            <T x={x + w / 2} y={y + 33} size={row.n > 6 ? 20 : 24}>{row.n === 1 ? '1' : `1/${row.n}`}</T>
          </g>
        );
      }))}
    </g>
  ),
  labels: WALL.map((row, r) => ({ key: row.name, at: [94, 67 + r * 60] as Pt, anchor: 'end' as const })),
};

// Very simplified outline of India (mainland only; islands not shown). Longitude, latitude pairs.
const INDIA: Pt[] = [
  [73.0, 36.4], [74.7, 37.0], [77.8, 35.5], [80.3, 35.4], [79.3, 32.6], [78.7, 31.3], [81.0, 30.2], [80.1, 28.8], [82.0, 27.9], [84.1, 27.4],
  [85.8, 26.6], [88.1, 26.4], [88.1, 27.9], [88.9, 27.3], [89.8, 26.7], [92.1, 26.9], [91.6, 27.8], [93.5, 28.9], [95.5, 29.2], [97.3, 28.3],
  [96.9, 27.3], [95.2, 26.6], [94.7, 25.3], [94.1, 23.9], [93.3, 23.0], [92.9, 22.0], [92.4, 23.2], [91.6, 23.0], [91.2, 24.0], [92.2, 24.9],
  [92.0, 25.2], [89.9, 25.3], [89.8, 26.1], [88.7, 26.1], [88.2, 25.7], [88.9, 25.2], [88.1, 24.6], [88.7, 24.2], [88.9, 23.2], [89.0, 22.0],
  [88.8, 21.6], [87.5, 21.6], [86.9, 20.8], [86.4, 19.9], [85.1, 19.5], [84.1, 18.3], [83.3, 17.7], [82.3, 16.6], [81.3, 16.3], [80.3, 15.5],
  [80.1, 14.0], [80.3, 13.1], [79.8, 11.9], [79.9, 10.4], [78.9, 9.3], [78.2, 8.9], [77.5, 8.1], [76.6, 8.9], [76.2, 10.0], [75.6, 11.6],
  [74.8, 13.0], [74.3, 14.5], [73.5, 16.0], [73.0, 18.0], [72.8, 19.0], [72.7, 20.5], [72.6, 22.2], [72.1, 21.2], [71.0, 20.7], [70.2, 21.0],
  [69.0, 22.3], [70.2, 22.9], [68.6, 23.4], [68.2, 23.8], [68.8, 24.3], [71.0, 24.5], [70.6, 25.7], [70.1, 26.5], [69.6, 27.2], [70.5, 28.0],
  [71.9, 28.0], [72.9, 29.0], [73.4, 29.9], [74.5, 30.9], [74.6, 31.9], [75.3, 32.3], [74.6, 32.8], [74.0, 33.2], [73.5, 34.3], [72.8, 35.2],
  [72.5, 36.0],
];
const geo = (lon: number, lat: number): Pt => [Math.round((70 + (lon - 68) * 12.6) * 10) / 10, Math.round((12 + (37.2 - lat) * 13.4) * 10) / 10];
const city = (lon: number, lat: number) => geo(lon, lat);
export const indiaMap: DiagramDef = {
  id: 'india_map_outline', title: 'Outline map of India (simplified)',
  art: (
    <g>
      <polygon points={INDIA.map(([a, b]) => geo(a, b).join(',')).join(' ')} fill="#f4ecd2" stroke="#1b2430" strokeWidth={2.5} strokeLinejoin="round" />
      <path d="M440 60 V28 M440 28 l-7 12 M440 28 l7 12" {...line} />
      <T x={440} y={82} size={22}>N</T>
    </g>
  ),
  labels: [
    { key: 'New Delhi', at: [104, 124], to: city(77.2, 28.6), anchor: 'end' },
    { key: 'Mumbai', at: [112, 262], to: city(72.9, 19.1), anchor: 'end' },
    { key: 'Hyderabad', at: [300, 292], to: city(78.5, 17.4), anchor: 'start' },
    { key: 'Kolkata', at: [344, 246], to: city(88.4, 22.6), anchor: 'start' },
    { key: 'Chennai', at: [248, 344], to: city(80.3, 13.1), anchor: 'start' },
    { key: 'Arabian Sea', at: [62, 330], anchor: 'middle' },
    { key: 'Bay of Bengal', at: [376, 376], anchor: 'middle' },
    { key: 'Indian Ocean', at: [200, 412], anchor: 'middle' },
  ],
};

export const sentenceDiagram: DiagramDef = {
  id: 'sentence_diagram', title: 'Parts of a sentence',
  art: (
    <g>
      <T x={260} y={46} size={28}>“The clever girl solved the puzzle quickly.”</T>
      <path d="M70 180 H450 M200 146 V212 M330 146 V180" {...line} strokeWidth={3.5} />
      <T x={135} y={170} size={32}>girl</T>
      <T x={265} y={170} size={32}>solved</T>
      <T x={390} y={170} size={32}>puzzle</T>
      <path d="M88 180 L130 244 M136 180 L178 244 M236 180 L284 252 M352 180 L394 244" {...line} />
      <T x={104} y={196} size={24} anchor="start" rot={57}>The</T>
      <T x={152} y={196} size={24} anchor="start" rot={57}>clever</T>
      <T x={252} y={196} size={24} anchor="start" rot={57}>quickly</T>
      <T x={368} y={196} size={24} anchor="start" rot={57}>the</T>
    </g>
  ),
  labels: [
    { key: 'Subject', text: 'Subject (noun)', at: [135, 114], to: [135, 140], anchor: 'middle' },
    { key: 'Verb', at: [265, 114], to: [265, 140], anchor: 'middle' },
    { key: 'Object', at: [390, 114], to: [390, 140], anchor: 'middle' },
    { key: 'Article', at: [84, 300], to: [124, 250], anchor: 'middle' },
    { key: 'Adjective', at: [186, 300], to: [176, 252], anchor: 'middle' },
    { key: 'Adverb', at: [300, 308], to: [286, 260], anchor: 'middle' },
  ],
};
