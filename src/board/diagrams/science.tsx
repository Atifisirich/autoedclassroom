import { Arrow, Sun, T, line, type DiagramDef } from './kit';

export const simpleCircuit: DiagramDef = {
  id: 'simple_circuit', title: 'A simple electric circuit',
  art: (
    <g>
      {/* wires */}
      <path d="M120 205 V110 H220 M280 110 H400 V187 M400 243 V320 H120 V229" {...line} strokeWidth={4} />
      {/* cell: long thin plate = positive, short thick plate = negative */}
      <path d="M94 205 H146" {...line} strokeWidth={4} />
      <path d="M106 229 H134" {...line} strokeWidth={9} />
      <T x={164} y={204} size={26} fill="#d64545">+</T>
      <T x={164} y={240} size={26} fill="#2563d9">−</T>
      {/* closed switch */}
      <path d="M220 110 L280 110" {...line} strokeWidth={5} />
      <circle cx={220} cy={110} r={6} fill="#1b2430" /><circle cx={280} cy={110} r={6} fill="#1b2430" />
      {/* glowing bulb */}
      {Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2 + 0.39; return <line key={i} x1={400 + 36 * Math.cos(a)} y1={215 + 36 * Math.sin(a)} x2={400 + 48 * Math.cos(a)} y2={215 + 48 * Math.sin(a)} stroke="#e0a51a" strokeWidth={3} strokeLinecap="round" />; })}
      <circle cx={400} cy={215} r={28} fill="#ffe27a" stroke="#1b2430" strokeWidth={3.5} />
      <path d="M380 195 L420 235 M420 195 L380 235" {...line} strokeWidth={3} />
      {/* conventional current: from + round the circuit to − */}
      <Arrow from={[318, 110]} to={[352, 110]} colour="#d64545" sw={5} />
      <Arrow from={[286, 320]} to={[252, 320]} colour="#d64545" sw={5} />
    </g>
  ),
  labels: [
    { key: 'Cell', at: [78, 222], to: [96, 216], anchor: 'end' },
    { key: 'Switch', text: 'Switch (closed)', at: [250, 66], to: [250, 100], anchor: 'middle' },
    { key: 'Current', text: 'Current', at: [336, 150], to: [336, 120], anchor: 'middle' },
    { key: 'Bulb', at: [458, 222], to: [432, 216], anchor: 'start' },
    { key: 'Wire', text: 'Connecting wire', at: [180, 372], to: [180, 326], anchor: 'middle' },
  ],
};

export const waterCycle: DiagramDef = {
  id: 'water_cycle', title: 'The water cycle',
  art: (
    <g>
      <Sun cx={56} cy={56} r={26} />
      <path d="M230 345 L330 300 L400 150 L440 215 L470 180 L520 262 V420 H250 Z" fill="#dbe9c8" stroke="#5a8a3c" strokeWidth={2.5} strokeLinejoin="round" />
      <path d="M386 180 L400 150 L414 173 L404 168 L398 178 L392 170 Z" fill="#fff" stroke="#5a8a3c" strokeWidth={1.5} strokeLinejoin="round" />
      <path d="M0 332 q20 -10 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 L262 420 H0 Z" fill="#a9d4f5" stroke="#2f7fc4" strokeWidth={2.5} />
      <path d="M262 100 a26 26 0 0 1 14 -48 a40 40 0 0 1 74 -12 a32 32 0 0 1 44 60 Z" fill="#eef2f6" stroke="#7b8794" strokeWidth={2.5} strokeLinejoin="round" />
      <path d="M300 112 l-7 20 M326 112 l-7 20 M352 112 l-7 20 M378 112 l-7 20 M313 138 l-7 20 M339 138 l-7 20 M365 138 l-7 20" stroke="#2f7fc4" strokeWidth={3.5} strokeLinecap="round" />
      <path d="M392 196 C372 240 340 280 300 310 C280 325 262 335 246 340" fill="none" stroke="#2f7fc4" strokeWidth={5} strokeLinecap="round" />
      <Arrow from={[84, 312]} to={[88, 226]} colour="#e07b1a" sw={4} bend={10} />
      <Arrow from={[136, 312]} to={[140, 226]} colour="#e07b1a" sw={4} bend={-10} />
      <Arrow from={[118, 196]} to={[254, 84]} colour="#66727f" sw={4} bend={-26} />
    </g>
  ),
  labels: [
    { key: 'Evaporation', at: [164, 272], anchor: 'start' },
    { key: 'Condensation', at: [206, 156], anchor: 'start' },
    { key: 'Cloud', at: [330, 82], anchor: 'middle' },
    { key: 'Precipitation', text: 'Precipitation (rain)', at: [512, 132], to: [384, 126], anchor: 'end' },
    { key: 'Runoff', text: 'Runoff to the sea', at: [384, 312], to: [322, 294], anchor: 'start' },
    { key: 'Sea', at: [110, 386], anchor: 'middle' },
  ],
};

const NUCLEONS: [number, number, boolean][] = [
  [0, 0, true], [17, 3, false], [-16, 6, false], [8, -15, false], [-9, -14, true], [9, 17, true],
  [-8, 19, false], [25, -12, true], [-25, -8, true], [26, 18, false], [-24, 20, true], [0, -30, false],
];
const electrons: [number, number][] = [[220, 130], [220, 290], [319, 111], [121, 111], [121, 309], [319, 309]];
export const atom: DiagramDef = {
  id: 'atom', title: 'Model of a carbon atom',
  art: (
    <g>
      <circle cx={220} cy={210} r={80} fill="none" stroke="#7b8794" strokeWidth={2} strokeDasharray="6 6" />
      <circle cx={220} cy={210} r={140} fill="none" stroke="#7b8794" strokeWidth={2} strokeDasharray="6 6" />
      {NUCLEONS.map(([dx, dy, proton], i) => (
        <g key={i}>
          <circle cx={220 + dx} cy={210 + dy} r={10} fill={proton ? '#ec7474' : '#c3cad1'} stroke="#1b2430" strokeWidth={1.6} />
          {proton && <text x={220 + dx} y={215 + dy} fontSize={15} fontWeight={700} textAnchor="middle" fill="#fff" fontFamily="Inter, sans-serif">+</text>}
        </g>
      ))}
      {electrons.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={10} fill="#5b8def" stroke="#1b2430" strokeWidth={1.6} />
          <text x={x} y={y + 5} fontSize={16} fontWeight={700} textAnchor="middle" fill="#fff" fontFamily="Inter, sans-serif">−</text>
        </g>
      ))}
      <circle cx={398} cy={300} r={9} fill="#ec7474" stroke="#1b2430" strokeWidth={1.6} />
      <circle cx={398} cy={334} r={9} fill="#c3cad1" stroke="#1b2430" strokeWidth={1.6} />
      <circle cx={398} cy={368} r={9} fill="#5b8def" stroke="#1b2430" strokeWidth={1.6} />
    </g>
  ),
  labels: [
    { key: 'Nucleus', at: [388, 128], to: [246, 196], anchor: 'start' },
    { key: 'Shell', text: 'Electron shell', at: [388, 218], to: [362, 212], anchor: 'start' },
    { key: 'Proton', text: 'Proton (+)', at: [414, 307], anchor: 'start' },
    { key: 'Neutron', text: 'Neutron', at: [414, 341], anchor: 'start' },
    { key: 'Electron', text: 'Electron (−)', at: [414, 375], anchor: 'start' },
  ],
};
