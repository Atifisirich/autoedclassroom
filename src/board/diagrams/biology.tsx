import { Arrow, Oval, Sun, line, type DiagramDef } from './kit';

const chloro = (cx: number, cy: number, rot: number) => (
  <Oval cx={cx} cy={cy} rx={23} ry={11} rot={rot} fill="#8fd08a" stroke="#2d7a3a"><path d="M-14 0 H14 M-8 -5 V5 M0 -6 V6 M8 -5 V5" stroke="#2d7a3a" strokeWidth={1.6} fill="none" /></Oval>
);
const mito = (cx: number, cy: number, rot: number) => (
  <Oval cx={cx} cy={cy} rx={18} ry={9} rot={rot} fill="#f8cfa6" stroke="#c96a1b"><path d="M-12 0 l4 -5 l4 9 l4 -9 l4 9 l4 -9 l4 5" stroke="#c96a1b" strokeWidth={1.6} fill="none" /></Oval>
);

export const plantCell: DiagramDef = {
  id: 'plant_cell', title: 'Plant cell',
  art: (
    <g>
      <rect x={132} y={50} width={256} height={320} rx={28} fill="#d6ecc4" stroke="#3c8a3a" strokeWidth={7} />
      <rect x={144} y={62} width={232} height={296} rx={20} fill="#f6fbea" stroke="#c98a2b" strokeWidth={2.5} />
      <ellipse cx={252} cy={228} rx={72} ry={104} fill="#cfe6f7" stroke="#4a8fc4" strokeWidth={2.5} />
      <circle cx={334} cy={120} r={30} fill="#e3d0f0" stroke="#7a4fd6" strokeWidth={2.5} />
      <circle cx={340} cy={116} r={9} fill="#7a4fd6" />
      {chloro(184, 108, -20)}{chloro(350, 238, 72)}{chloro(180, 318, 28)}{chloro(322, 326, -24)}
      {mito(246, 92, 8)}{mito(348, 178, -35)}{mito(168, 214, 82)}
    </g>
  ),
  labels: [
    { key: 'Cell wall', at: [118, 70], to: [133, 82], anchor: 'end' },
    { key: 'Cell membrane', at: [118, 150], to: [145, 158], anchor: 'end' },
    { key: 'Mitochondrion', at: [118, 222], to: [160, 216], anchor: 'end' },
    { key: 'Chloroplast', at: [118, 312], to: [164, 314], anchor: 'end' },
    { key: 'Nucleus', at: [402, 104], to: [362, 114], anchor: 'start' },
    { key: 'Vacuole', at: [402, 212], to: [312, 222], anchor: 'start' },
    { key: 'Cytoplasm', at: [402, 292], to: [356, 286], anchor: 'start' },
  ],
};

export const animalCell: DiagramDef = {
  id: 'animal_cell', title: 'Animal cell',
  art: (
    <g>
      <path d="M150 200 C140 120 210 70 280 78 C350 82 395 140 388 215 C384 290 330 345 255 340 C185 338 155 280 150 200 Z" fill="#fdeee0" stroke="#c96a1b" strokeWidth={4} />
      <circle cx={265} cy={200} r={42} fill="#e3d0f0" stroke="#7a4fd6" strokeWidth={2.5} />
      <circle cx={275} cy={194} r={12} fill="#7a4fd6" />
      {mito(202, 142, 30)}{mito(334, 266, -30)}{mito(212, 284, 60)}
      <circle cx={332} cy={150} r={12} fill="#cfe6f7" stroke="#4a8fc4" strokeWidth={2.5} />
      <circle cx={298} cy={300} r={8} fill="#cfe6f7" stroke="#4a8fc4" strokeWidth={2.5} />
    </g>
  ),
  labels: [
    { key: 'Cell membrane', at: [130, 92], to: [184, 108], anchor: 'end' },
    { key: 'Cytoplasm', at: [130, 212], to: [182, 214], anchor: 'end' },
    { key: 'Mitochondrion', at: [130, 312], to: [200, 290], anchor: 'end' },
    { key: 'Vacuole', text: 'Small vacuole', at: [406, 124], to: [343, 147], anchor: 'start' },
    { key: 'Nucleus', at: [406, 204], to: [306, 202], anchor: 'start' },
  ],
};

const BLUE = '#86a9ea', RED = '#e88c8c';
export const heart: DiagramDef = {
  id: 'heart', title: 'Human heart (front view)',
  art: (
    <g>
      {/* viewer's left = the heart's right side (blood low in oxygen, shown blue) */}
      <path d="M260 130 C230 80 150 85 140 160 C132 230 200 300 260 360 Z" fill="#d5e3fb" />
      <path d="M260 130 C290 80 370 85 380 160 C388 230 320 300 260 360 Z" fill="#fbd9d9" />
      <g fill="none" strokeLinecap="round" strokeWidth={18}>
        <path d="M176 44 V150" stroke={BLUE} /><path d="M230 44 V236" stroke={BLUE} />
        <path d="M290 44 V236" stroke={RED} /><path d="M344 44 V150" stroke={RED} />
      </g>
      <path d="M260 130 C230 80 150 85 140 160 C132 230 200 300 260 360 C320 300 388 230 380 160 C370 85 290 80 260 130 Z" {...line} strokeWidth={3.5} />
      <path d="M260 130 V360" {...line} strokeWidth={3.5} />
      <path d="M143 200 H219 M241 200 H279 M301 200 H377" {...line} strokeDasharray="7 6" />
      <Arrow from={[176, 70]} to={[176, 120]} colour="#1d4fc0" /><Arrow from={[230, 120]} to={[230, 66]} colour="#1d4fc0" />
      <Arrow from={[290, 120]} to={[290, 66]} colour="#a52a2a" /><Arrow from={[344, 70]} to={[344, 120]} colour="#a52a2a" />
    </g>
  ),
  labels: [
    { key: 'Vena cava', at: [150, 40], to: [166, 52], anchor: 'end' },
    { key: 'Pulmonary artery', at: [236, 22], anchor: 'end' },
    { key: 'Aorta', at: [284, 22], anchor: 'start' },
    { key: 'Pulmonary vein', at: [370, 40], to: [355, 52], anchor: 'start' },
    { key: 'Right atrium', at: [124, 172], to: [190, 170], anchor: 'end' },
    { key: 'Right ventricle', at: [124, 272], to: [205, 262], anchor: 'end' },
    { key: 'Left atrium', at: [398, 172], to: [330, 170], anchor: 'start' },
    { key: 'Left ventricle', at: [398, 272], to: [315, 262], anchor: 'start' },
  ],
};

export const photosynthesis: DiagramDef = {
  id: 'photosynthesis', title: 'Photosynthesis',
  art: (
    <g>
      <rect x={0} y={322} width={520} height={98} fill="#ead8bb" />
      <path d="M0 322 H520" stroke="#8a5a2b" strokeWidth={3} />
      <path d="M260 322 C255 346 240 362 225 386 M260 322 C262 352 268 372 276 396 M260 322 C270 342 290 354 306 376 M243 356 l-16 4 M286 350 l14 -4" fill="none" stroke="#8a5a2b" strokeWidth={4} strokeLinecap="round" />
      <path d="M260 322 C258 260 262 200 260 130" fill="none" stroke="#2d7a3a" strokeWidth={7} strokeLinecap="round" />
      <path d="M260 232 C210 217 170 172 160 132 C215 137 250 177 260 232 Z M260 192 C300 182 345 142 360 97 C305 102 268 142 260 192 Z M260 132 C245 112 248 87 260 72 C272 87 275 112 260 132 Z" fill="#8fd08a" stroke="#2d7a3a" strokeWidth={2.5} strokeLinejoin="round" />
      <path d="M260 232 C235 200 200 165 160 132 M260 192 C290 165 330 130 360 97" fill="none" stroke="#2d7a3a" strokeWidth={1.8} />
      <Sun cx={70} cy={66} r={30} />
      <Arrow from={[108, 92]} to={[168, 128]} colour="#e07b1a" sw={4} />
      <Arrow from={[466, 166]} to={[342, 130]} colour="#66727f" sw={4} />
      <Arrow from={[190, 166]} to={[96, 204]} colour="#2563d9" sw={4} />
      <Arrow from={[420, 366]} to={[312, 366]} colour="#2563d9" sw={4} />
      <Arrow from={[284, 310]} to={[284, 248]} colour="#2563d9" sw={4} />
    </g>
  ),
  labels: [
    { key: 'Sunlight', at: [70, 136], anchor: 'middle' },
    { key: 'Carbon dioxide', text: 'Carbon dioxide (CO₂) in', at: [512, 204], to: [468, 172], anchor: 'end' },
    { key: 'Oxygen', text: 'Oxygen (O₂) out', at: [84, 236], anchor: 'middle' },
    { key: 'Water', text: 'Water', at: [428, 373], anchor: 'start' },
    { key: 'Glucose', text: 'Glucose (food)', at: [392, 62], to: [322, 124], anchor: 'start' },
    { key: 'Chlorophyll', text: 'Chlorophyll', at: [150, 298], to: [212, 186], anchor: 'end' },
  ],
};

export const digestiveSystem: DiagramDef = {
  id: 'digestive_system', title: 'Human digestive system',
  art: (
    <g>
      <circle cx={260} cy={50} r={36} fill="#fbf3ea" stroke="#d8c9b5" strokeWidth={2.5} />
      <path d="M222 92 C152 104 136 140 136 200 L150 398 H370 L384 200 C384 140 368 104 298 92 Z" fill="#fbf3ea" stroke="#d8c9b5" strokeWidth={2.5} />
      <ellipse cx={260} cy={66} rx={12} ry={5} fill="#d64545" />
      <path d="M260 72 V172" fill="none" stroke="#e9a0a0" strokeWidth={11} strokeLinecap="round" />
      <path d="M166 186 C200 162 244 166 254 186 C250 212 214 226 172 222 C160 212 158 196 166 186 Z" fill="#c4866a" stroke="#7a3f22" strokeWidth={2.5} />
      <path d="M258 170 C300 160 336 186 326 226 C318 256 284 262 262 246 C276 226 264 196 258 170 Z" fill="#f4b6a8" stroke="#b5503f" strokeWidth={2.5} />
      <path d="M192 368 C184 336 184 304 190 278 C230 266 300 266 334 278 C342 304 340 338 330 360 C320 380 284 376 262 384 V398" fill="none" stroke="#c58a5a" strokeWidth={17} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M264 250 C252 268 216 280 214 296 C212 310 308 302 308 314 C308 326 214 322 214 334 C214 346 300 340 296 352 C292 362 216 356 202 362" fill="none" stroke="#e58a6a" strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  ),
  labels: [
    { key: 'Mouth', at: [330, 46], to: [273, 66], anchor: 'start' },
    { key: 'Oesophagus', text: 'Food pipe (oesophagus)', at: [396, 122], to: [266, 126], anchor: 'start' },
    { key: 'Liver', at: [124, 196], to: [172, 202], anchor: 'end' },
    { key: 'Stomach', at: [396, 208], to: [322, 212], anchor: 'start' },
    { key: 'Small intestine', at: [124, 318], to: [216, 322], anchor: 'end' },
    { key: 'Large intestine', at: [394, 304], to: [344, 306], anchor: 'start' },
    { key: 'Anus', at: [394, 398], to: [270, 398], anchor: 'start' },
  ],
};

export const foodChain: DiagramDef = {
  id: 'food_chain', title: 'A grassland food chain',
  art: (
    <g>
      <Sun cx={80} cy={110} r={26} />
      <g fill="none" stroke="#2d7a3a" strokeWidth={5} strokeLinecap="round">
        <path d="M226 142 q5 -40 -8 -55 M238 142 q2 -50 8 -70 M250 142 q-2 -45 2 -76 M262 142 q6 -40 18 -60 M272 142 q10 -30 22 -38" />
        <path d="M212 142 H288" stroke="#8a5a2b" strokeWidth={3} />
      </g>
      <g stroke="#3d7a2a" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx={428} cy={112} rx={30} ry={10} fill="#9bcf6a" />
        <circle cx={461} cy={107} r={9} fill="#9bcf6a" />
        <path d="M418 112 L403 86 L394 128 M440 120 l4 14 M452 118 l8 12 M466 100 q10 -14 16 -10" fill="none" />
        <circle cx={464} cy={105} r={1.6} fill="#1b2430" stroke="none" />
      </g>
      <g stroke="#2f6b33" strokeWidth={2.5} strokeLinecap="round">
        <path d="M402 300 q-18 6 -12 20 M458 300 q18 6 12 20" fill="none" />
        <ellipse cx={430} cy={292} rx={34} ry={24} fill="#7cc77a" />
        <circle cx={414} cy={268} r={9} fill="#fff" /><circle cx={446} cy={268} r={9} fill="#fff" />
        <circle cx={414} cy={268} r={3} fill="#1b2430" stroke="none" /><circle cx={446} cy={268} r={3} fill="#1b2430" stroke="none" />
        <path d="M418 298 q12 8 24 0" fill="none" />
      </g>
      <g strokeLinecap="round">
        <path d="M212 302 C227 272 247 312 262 287 C277 262 290 297 300 279" fill="none" stroke="#c9933a" strokeWidth={12} />
        <circle cx={303} cy={275} r={9} fill="#c9933a" />
        <circle cx={306} cy={272} r={1.8} fill="#1b2430" /><path d="M311 278 l9 3 M311 278 l8 -3" stroke="#d64545" strokeWidth={1.8} fill="none" />
      </g>
      <g stroke="#5c4330" strokeWidth={2.5} strokeLinejoin="round">
        <path d="M62 282 C30 262 20 292 28 310 L56 300 Z M98 282 C130 262 140 292 132 310 L104 300 Z" fill="#a98463" />
        <ellipse cx={80} cy={294} rx={22} ry={30} fill="#8a6a4a" />
        <circle cx={80} cy={256} r={13} fill="#8a6a4a" />
        <path d="M76 258 l4 11 l4 -11 Z" fill="#f2b84b" />
        <circle cx={75} cy={252} r={1.8} fill="#fff" stroke="none" /><circle cx={85} cy={252} r={1.8} fill="#fff" stroke="none" />
      </g>
      <Arrow from={[122, 110]} to={[204, 110]} colour="#e07b1a" sw={4} />
      <Arrow from={[298, 110]} to={[386, 110]} sw={4} />
      <Arrow from={[430, 150]} to={[430, 238]} sw={4} />
      <Arrow from={[388, 290]} to={[324, 290]} sw={4} />
      <Arrow from={[198, 290]} to={[140, 290]} sw={4} />
    </g>
  ),
  labels: [
    { key: 'Sun', text: 'Sun (energy)', at: [80, 172], anchor: 'middle' },
    { key: 'Grass', text: 'Grass', at: [250, 30], anchor: 'middle' },
    { key: 'Producer', text: 'producer', at: [250, 52], anchor: 'middle' },
    { key: 'Grasshopper', at: [430, 30], anchor: 'middle' },
    { key: 'Primary consumer', text: 'primary consumer', at: [430, 52], anchor: 'middle' },
    { key: 'Frog', at: [430, 352], anchor: 'middle' },
    { key: 'Secondary consumer', text: 'secondary consumer', at: [430, 374], anchor: 'middle' },
    { key: 'Snake', at: [256, 352], anchor: 'middle' },
    { key: 'Tertiary consumer', text: 'tertiary consumer', at: [256, 374], anchor: 'middle' },
    { key: 'Hawk', at: [80, 352], anchor: 'middle' },
    { key: 'Top consumer', text: 'top consumer', at: [80, 374], anchor: 'middle' },
  ],
};
