// A short Grade 8 Science "command tour": it exercises every board command type the six full lessons leave
// out (Venn, timeline, image, geometry, zoom, erase, clear, stroke, page.goto, student work, poll and the
// pendulum / projectile / place-value / reaction simulations), so the whole board language is on show.
import type { BoardCommandInput, LessonScript } from '../types.ts';
import { circle, highlight, mcq, page, poll, say, seg, syllabus, text, underline } from './build.ts';

const TOPIC = 'Command tour: light, motion and matter';
const RECAP = [
  'Mercury is a metal, yet it is a liquid',
  'Angle of incidence equals angle of reflection',
  'A pendulum swings; a thrown ball follows a curve',
  'Speed = distance ÷ time',
];

const venn = (): BoardCommandInput => ({
  type: 'venn', id: 'venn', at: [80, 150], size: [720, 420],
  sets: [{ label: 'Metals', items: ['mercury', 'sodium'] }, { label: 'Solids at room temperature', items: ['sulphur', 'carbon'] }],
  both: ['iron', 'copper'],
});
const timeline = (): BoardCommandInput => ({
  type: 'timeline', id: 'tl', at: [100, 280], width: 1200,
  events: [
    { when: '1800', label: 'Volta makes the first battery' },
    { when: '1820', label: 'Oersted links current and magnetism' },
    { when: '1831', label: 'Faraday discovers induction' },
    { when: '1879', label: 'Edison improves the electric bulb' },
  ],
});
const mirror = (): BoardCommandInput => ({
  type: 'geometry.construct', id: 'mirror', at: [80, 150], size: [640, 480], bbox: [-5, 6.5, 5, -1],
  elements: [
    { el: 'segment', parents: [[-4, 0], [4, 0]], attrs: { strokeColor: '#1b2430' } },
    { el: 'point', parents: [0, 0], name: 'O', attrs: { fixed: true } },
    { el: 'point', parents: [0, 4], name: 'N', attrs: { fixed: true, visible: false } },
    { el: 'point', parents: [-3, 3], name: 'P', attrs: { fixed: true } },
    { el: 'point', parents: [3, 3], name: 'Q', attrs: { fixed: true } },
    { el: 'segment', parents: ['O', 'N'], attrs: { dash: 2, strokeColor: '#888' } },
    { el: 'segment', parents: ['P', 'O'], attrs: { strokeColor: '#2f6fed' } },
    { el: 'segment', parents: ['O', 'Q'], attrs: { strokeColor: '#d6453d' } },
    { el: 'angle', parents: ['N', 'O', 'P'], attrs: { name: 'i', radius: 1.2 } },
    { el: 'angle', parents: ['Q', 'O', 'N'], attrs: { name: 'r', radius: 1.2 } },
  ],
});

export const commandTour: LessonScript = {
  v: 1, title: TOPIC, board: 'CBSE', grade: 8, subject: 'Science', language: 'en',
  skills: [
    { id: 'tour-sort', name: 'Sort materials by their properties' },
    { id: 'tour-light', name: 'State the law of reflection' },
    { id: 'tour-speed', name: 'Calculate speed from distance and time' },
  ],
  segments: [
    seg('venn', 'hook', 'Sorting with a Venn diagram', say(
      page('Sorting with a Venn diagram'),
      'Welcome to the command tour. First, a Venn diagram: two overlapping circles show what things share.',
      venn(),
      'Metals sit on the left, solids on the right. Iron and copper are both, so they go in the middle.',
      text('Mercury is a metal, but it is a liquid!', [880, 220], { size: 48, width: 640, colour: 'red', id: 'merc' }),
      'Surprise: mercury is a metal that is not a solid, so it stays on the left only.',
      underline('merc', 'red'),
      { type: 'pointer.move', target: 'merc' },
      { type: 'stroke', points: [[880, 400], [980, 380], [1080, 410], [1180, 380], [1280, 410], [1380, 385]], colour: 'blue', width: 6 },
      'That wavy line was drawn freehand with a stroke command.',
    ), { sources: syllabus(TOPIC, 'CBSE Class 8 Science — Materials: metals and non-metals') }),

    seg('history', 'prior', 'A timeline of electricity', say(
      page('A timeline of electricity'),
      'Next, a timeline: events placed along a line in order of time.',
      timeline(),
      'Four discoveries over eighty years led from the first battery to the bulb in your home.',
      { type: 'image.insert', id: 'bulb', assetId: 'bulb', at: [100, 480], size: [400, 300], caption: 'The electric bulb' },
      'Pictures can be inserted too, with a caption.',
      circle('tl', 'orange'),
      text('Dates tell the story of science', [620, 560], { size: 48, width: 760, colour: 'blue', id: 'story' }),
      highlight('story', 'orange'),
    ), { sources: syllabus(TOPIC, 'CBSE Class 8 Science — Electricity and its effects') }),

    seg('reflection', 'step', 'Reflection of light', say(
      page('Reflection of light'),
      'Now a geometry construction. Light hits a mirror at the point O and bounces off.',
      mirror(),
      'The dotted line is the normal, at right angles to the mirror. The blue ray comes in, the red ray goes out.',
      text('Angle i is bigger than angle r', [780, 200], { size: 44, width: 760, id: 'draft' }),
      'Wait, that first note is wrong. Let me erase it.',
      { type: 'erase', target: 'draft' },
      text('Angle of incidence = angle of reflection', [780, 200], { size: 44, width: 760, colour: 'green', id: 'law' }),
      'The two angles are equal. This is the law of reflection.',
      { type: 'zoom', region: [80, 150, 640, 480] },
      'Zoom in on the mirror to see the angles up close.',
      { type: 'zoom', region: null },
      'Zoom back out.',
      { type: 'clear' },
      text('i = r', [600, 340], { size: 140, colour: 'green' }),
      'Clear wipes the page, leaving just the rule.',
    ), { sources: syllabus(TOPIC, 'CBSE Class 8 Science — Light') }),

    seg('motion', 'step', 'Motion in two pages', say(
      page('The pendulum'),
      'Two simulations, on two pages. First a pendulum: slide the length and watch the swing change.',
      { type: 'sim.start', id: 'pend', simId: 'pendulum', at: [60, 150], size: [640, 420], params: {} },
      page('The thrown ball'),
      'Page two is a projectile: change the angle and speed to see where the ball lands.',
      { type: 'sim.start', id: 'proj', simId: 'projectile', at: [60, 150], size: [900, 520], params: {} },
      'Now go back to page one.',
      { type: 'page.goto', page: 0 },
      text('A longer pendulum swings more slowly', [760, 250], { size: 44, width: 760, colour: 'blue' }),
    ), { sources: syllabus(TOPIC, 'CBSE Class 8 Science — Force and motion') }),

    seg('matter', 'step', 'Numbers and particles', say(
      page('Numbers and particles'),
      'Two more simulations. On the left, a place-value board; on the right, particles that react.',
      { type: 'sim.start', id: 'place', simId: 'place_value', at: [60, 150], size: [640, 420], params: { number: 345 } },
      { type: 'sim.start', id: 'react', simId: 'reaction', at: [820, 150], size: [640, 420], params: { a: 8, b: 8, reactants: ['H', 'Cl'], product: 'HCl' } },
      'Hydrogen and chlorine join to make hydrogen chloride. Turn up the heat and they collide more often.',
      text('Heat makes particles react faster', [60, 640], { size: 48, width: 1400, colour: 'purple' }),
    ), { sources: syllabus(TOPIC, 'CBSE Class 8 Science — Chemical effects') }),

    seg('student', 'check', "Asha's method", say(
      page("Asha's method"),
      "Last, a classmate's work on the board, and a quick poll.",
      { type: 'student_work.show', id: 'asha', submissionId: 'demo-asha', at: [80, 160], studentName: 'Asha', text: 'speed = 120 km ÷ 4 h = 30 km/h',
        strokes: [[[0.1, 0.3], [0.5, 0.3], [0.9, 0.3]], [[0.1, 0.6], [0.4, 0.55], [0.8, 0.6]]] },
      'Asha says a train covering one hundred and twenty kilometres in four hours has a speed of thirty kilometres an hour.',
      poll('q-speed', [800, 160]),
      'Is Asha right? Answer on your tablet.',
    ), { question: 'q-speed', sources: syllabus(TOPIC, 'CBSE Class 8 Science — Force and motion') }),

    seg('recap', 'recap', 'Recap', say(
      { type: 'recap.build', points: RECAP },
      'That is the tour. You have seen every kind of board command at work.',
    )),
  ],
  questions: {
    'q-speed': mcq('q-speed', 'A train covers 120 km in 4 hours. What is its speed?', ['30 km/h', '480 km/h', '0.03 km/h'], '30 km/h',
      { hint: 'Speed = distance ÷ time.', explain: '120 km ÷ 4 h = 30 km/h.', skill: 'tour-speed' }),
  },
  recap: { points: RECAP },
};
