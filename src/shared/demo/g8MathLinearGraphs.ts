// Grade 8 Mathematics — Linear graphs: y = mx + c.
import type { BoardCommandInput, LessonScript } from '../types.ts';
import { alt, byId, circle, highlight, math, mcq, numeric, page, poll, say, seg, short, steps, stepsQ, syllabus, table, text, underline, withSimilar } from './build.ts';

const TOPIC = 'Linear graphs: y = mx + c';
const RECAP = [
  'A linear graph is a straight line with the rule y = mx + c',
  'To draw it: make a table, plot the points, join them with a ruler',
  'm is the slope: the rise for each 1 step to the right',
  'Bigger m → steeper line; negative m → the line goes down',
  'c is the y-intercept: the line crosses the y-axis at (0, c)',
];

type Pt = [number, number];
type Fn = { expr: string; label?: string; colour?: 'blue' | 'red' | 'green' | 'purple' | 'orange' };
type GraphOpts = { fns?: Fn[]; points?: { x: number; y: number; label?: string }[]; x: Pt; y: Pt; sliders?: { name: string; min: number; max: number; value: number; step?: number }[] };
const graph = (id: string, at: Pt, size: Pt, o: GraphOpts): BoardCommandInput =>
  ({ type: 'graph.plot', id, at, size, fns: o.fns ?? [], points: o.points ?? [], axes: { x: o.x, y: o.y }, sliders: o.sliders ?? [] });

/** The slope explorer: y = mx with a slider for m (re-using the id moves the line). */
const slopeGraph = (m: number) => graph('slope', [80, 140], [700, 560], { fns: [{ expr: 'm*x', label: 'y = mx' }], x: [-5, 5], y: [-6, 6], sliders: [{ name: 'm', min: -3, max: 3, value: m, step: 0.5 }] });
/** The intercept explorer: y = mx + c with sliders for m and c. */
const interceptGraph = (c: number) => graph('intercept', [80, 140], [700, 560], {
  fns: [{ expr: 'm*x + c', label: 'y = mx + c' }], points: [{ x: 0, y: c, label: `(0, ${c < 0 ? '−' + -c : c})` }], x: [-5, 5], y: [-6, 6],
  sliders: [{ name: 'm', min: -3, max: 3, value: 2, step: 0.5 }, { name: 'c', min: -4, max: 4, value: c, step: 1 }],
});
const RULE_POINTS = [{ x: 0, y: 1, label: '(0, 1)' }, { x: 1, y: 3, label: '(1, 3)' }, { x: 2, y: 5, label: '(2, 5)' }, { x: 3, y: 7, label: '(3, 7)' }];

export const g8MathLinearGraphs: LessonScript = {
  v: 1, title: TOPIC, board: 'CBSE', grade: 8, subject: 'Mathematics', language: 'en',
  skills: [
    { id: 'lg-plot', name: 'Draw a straight-line graph from a rule using a table of values' },
    { id: 'lg-slope', name: 'Read m as the slope (steepness) of the line' },
    { id: 'lg-intercept', name: 'Read c as the point where the line crosses the y-axis' },
  ],
  segments: [
    seg('hook', 'hook', 'The run chase', say(
      page('The run chase'),
      'Namaste, class! It is the final at the Uppal stadium in Hyderabad. Our team already has twenty runs on the board,',
      text('Already scored: 20 runs', [100, 150]),
      'and from now on the batters score steadily, eight runs in every over.',
      text('Every over: + 8 runs', [100, 220], { colour: 'blue' }),
      'The coach wants to know: what will the score be after five overs? After ten overs? She could add eight again and again.',
      table([['Overs (x)', '0', '1', '2', '5'], ['Score (y)', '20', '28', '36', '60']], [100, 330], { id: 'score', colWidth: 180 }),
      'Or she could draw one straight line on a graph and read off any answer she likes. That line has a simple rule: y equals eight x plus twenty.',
      math('y = 8x + 20', [1080, 340], { size: 60, colour: 'red', id: 'rule' }), circle('rule', 'orange'),
      'Today you will learn to read and draw lines like this one.',
      text('Today: straight-line graphs, y = mx + c', [100, 560], { size: 56, colour: 'blue' }),
    )),

    seg('prior', 'prior', 'Do you remember?', say(
      page('Do you remember?'),
      'Before we draw lines, let us make sure we can find a single point on the graph paper.',
      text('Warm-up: naming a point', [420, 120]),
      'Remember, we always write the x-coordinate first and the y-coordinate second. Start at the origin. Walk three units to the right, and then two units up. What are the coordinates of the point where you are standing?',
      poll('q-prior', [420, 200]),
      'Tap your answer on the tablet. Be careful about the order of the two numbers; that is the usual trap here.',
    ), { question: 'q-prior' }),

    seg('step-plot', 'step', 'From a rule to a line', say(
      page('From a rule to a line'),
      'Every straight-line graph starts with a rule. Take y equals two x plus one.',
      math('y = 2x + 1', [80, 140], { size: 56, colour: 'blue', id: 'rule' }),
      'The rule says: choose any x, double it, add one, and you get y. Let us make a table.',
      table([['x', '0', '1', '2', '3'], ['y = 2x + 1', '1', '3', '5', '7']], [80, 260], { id: 'values', colWidth: 150 }),
      'When x is zero, y is one. When x is one, y is three. When x is two, y is five. When x is three, y is seven.',
      text('Each pair (x, y) is one point', [80, 420]),
      'Each pair gives one point on the graph. Now plot them.',
      graph('line', [880, 140], [640, 560], { points: RULE_POINTS, x: [-2, 5], y: [-2, 9] }),
      'Look, they stand in a perfectly straight row! Join them, and we have the graph of y equals two x plus one.',
      graph('line', [880, 140], [640, 560], { fns: [{ expr: '2x + 1', label: 'y = 2x + 1' }], points: RULE_POINTS, x: [-2, 5], y: [-2, 9] }),
      'That is why it is called a linear graph.',
      text('The points lie on ONE straight line: a linear graph', [80, 520], { size: 48, width: 720, colour: 'blue', id: 'straight' }), underline('straight', 'orange'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 8 Mathematics — Introduction to graphs'),
      alt: [
        alt('local', say(
          page('The auto fare line'),
          'Remember the auto-rickshaw? Suppose the fare is twenty rupees to start, plus ten rupees for every kilometre. Let x be the kilometres and y be the fare in rupees.',
          math('y = 10x + 20', [80, 140], { size: 56, colour: 'blue' }),
          'The rule is y equals ten x plus twenty. Zero kilometres, twenty rupees. One kilometre, thirty rupees. Two kilometres, forty. Three kilometres, fifty.',
          table([['km (x)', '0', '1', '2', '3'], ['Fare ₹ (y)', '20', '30', '40', '50']], [80, 260], { id: 'fare', colWidth: 150 }),
          'Every extra kilometre adds the same ten rupees. Plot kilometres along the x-axis and rupees up the y-axis, and the points climb in equal steps, like a staircase.',
          graph('fare-line', [880, 140], [640, 560], { fns: [{ expr: '10x + 20', label: 'y = 10x + 20' }], points: [{ x: 0, y: 20 }, { x: 1, y: 30 }, { x: 2, y: 40 }, { x: 3, y: 50 }], x: [0, 5], y: [0, 80] }),
          'Join them and you get one straight line. Equal steps always give a straight line.',
          text('Equal steps → a straight line', [80, 440], { size: 52, colour: 'blue' }),
        )),
        alt('diagram', say(
          page('Four steps to any line'),
          'Let us do a different line slowly, step by step: y equals x plus two. Step one: choose easy values of x, say zero, one, two and three.',
          text('1. Choose x:  0, 1, 2, 3', [80, 160]),
          'Step two: use the rule to find each y. Zero plus two is two. One plus two is three. Two plus two is four. Three plus two is five.',
          text('2. Calculate y = x + 2:  2, 3, 4, 5', [80, 240]),
          'Step three: plot each pair as a point: go x steps to the right, then y steps up.',
          text('3. Plot the points', [80, 320]),
          graph('steps-line', [880, 140], [640, 560], { points: [{ x: 0, y: 2 }, { x: 1, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 5 }], x: [-3, 5], y: [-2, 8] }),
          'Step four: lay your ruler along the points and draw the line through all of them, extending it both ways.',
          text('4. Join with a ruler', [80, 400]),
          graph('steps-line', [880, 140], [640, 560], { fns: [{ expr: 'x + 2', label: 'y = x + 2' }], points: [{ x: 0, y: 2 }, { x: 1, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 5 }], x: [-3, 5], y: [-2, 8] }),
          'Choose, calculate, plot, join. Four steps for any linear graph.',
          text('Choose → Calculate → Plot → Join', [80, 540], { size: 50, colour: 'blue' }),
        )),
      ],
      translations: {
        hi: 'हर सीधी रेखा के ग्राफ़ के पीछे एक नियम होता है। जैसे y = 2x + 1। इसका मतलब है: x का कोई भी मान लो, उसे दुगुना करो और 1 जोड़ दो, तो y मिलेगा। x = 0 पर y = 1, x = 1 पर y = 3, x = 2 पर y = 5। हर जोड़ा ग्राफ़ पर एक बिंदु है। इन बिंदुओं को अंकित करके मिलाओ, तो एक सीधी रेखा बनती है। इसीलिए इसे रैखिक ग्राफ़ कहते हैं।',
        te: 'ప్రతి సరళరేఖ గ్రాఫ్ వెనుక ఒక నియమం ఉంటుంది. ఉదాహరణకు y = 2x + 1. అంటే x కు ఏ విలువ తీసుకున్నా, దాన్ని రెట్టింపు చేసి 1 కలిపితే y వస్తుంది. x = 0 అయితే y = 1, x = 1 అయితే y = 3, x = 2 అయితే y = 5. ప్రతి జత గ్రాఫ్ మీద ఒక బిందువు అవుతుంది. ఈ బిందువులను గుర్తించి కలిపితే ఒక సరళరేఖ వస్తుంది. అందుకే దీన్ని రేఖీయ గ్రాఫ్ అంటారు.',
      },
    }),

    seg('step-slope', 'step', 'm: how steep is the line?', say(
      page('m: how steep is the line?'),
      'In the rule y equals m x plus c, the number m multiplying x controls the steepness. We call it the slope.',
      text('m is the slope: the rise for each 1 step to the right', [860, 520], { size: 50, width: 660, colour: 'blue', id: 'slope-rule' }),
      'Start with m equal to one: for every one step to the right, the line rises one step.',
      slopeGraph(1), text('m = 1: right 1, up 1', [860, 170]),
      'Now I make m two. For every step right, the line rises two; it is steeper.',
      slopeGraph(2), text('m = 2: right 1, up 2', [860, 250]),
      'With m equal to three it is steeper still, like the climb up to Golconda Fort.',
      slopeGraph(3), text('m = 3: steeper still', [860, 330]),
      'And what if m is negative, say minus one? Now for every step right the line goes down one step, so it slopes downhill.',
      slopeGraph(-1), text('m = −1: the line goes DOWN', [860, 410], { colour: 'red' }),
      'Bigger m, steeper line; negative m, falling line.',
      highlight('slope-rule', 'orange'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 8 Mathematics — Linear graphs'),
      alt: [
        alt('analogy', say(
          page('Slope is the run rate'),
          'Think of two batters. Rohit scores four runs every over; Surya scores ten runs every over. Put overs on the x-axis and runs on the y-axis.',
          graph('rates', [80, 140], [700, 600], { fns: [{ expr: '4x', label: 'Rohit: y = 4x' }, { expr: '10x', label: 'Surya: y = 10x' }], points: [{ x: 1, y: 4 }, { x: 1, y: 10 }], x: [0, 6], y: [0, 60] }),
          'The line for Rohit is y equals four x, and the line for Surya is y equals ten x. Both begin at zero, but after one over the Surya line has climbed ten and the Rohit line only four. The Surya line is much steeper.',
          text('Slope m = run rate', [860, 200], { size: 52, colour: 'blue' }),
          'The slope m is simply the run rate: how much y grows for each one step of x. A bigger run rate gives a steeper line.',
          text('Bigger m → steeper line', [860, 300]),
          'And a slope of zero? No runs at all: a flat line.',
          text('m = 0 → a flat line', [860, 380], { colour: 'red' }),
        )),
        alt('diagram', say(
          page('Three slopes on one graph'),
          'Here are three lines on the same graph, all passing through the origin.',
          graph('three', [80, 140], [720, 620], { fns: [{ expr: 'x', label: 'y = x' }, { expr: '3x', label: 'y = 3x' }, { expr: '-2x', label: 'y = −2x' }], x: [-4, 4], y: [-6, 6] }),
          'The blue one is y equals x. Start anywhere on it, move one square right, and you climb one square up.',
          text('y = x: right 1, up 1 → m = 1', [860, 200], { colour: 'blue' }),
          'The red one is y equals three x: one square right, three squares up. See how much steeper it is.',
          text('y = 3x: right 1, up 3 → m = 3', [860, 280], { colour: 'red' }),
          'The green one is y equals minus two x: one square right, two squares down, so it falls as we move right.',
          text('y = −2x: right 1, down 2 → m = −2', [860, 360], { colour: 'green' }),
          'To find the slope of any line, do the same thing: step one to the right and count how far the line rises or falls. That count is m.',
          text('Step 1 right, count the rise or fall: that is m', [860, 480], { size: 48, width: 660 }),
        )),
      ],
      translations: {
        hi: 'y = mx + c में m रेखा की ढाल बताता है, यानी रेखा कितनी खड़ी है। अगर m = 1 है, तो दाईं ओर एक कदम चलने पर रेखा एक कदम ऊपर चढ़ती है। अगर m = 2 है, तो दो कदम ऊपर चढ़ती है, इसलिए रेखा ज़्यादा खड़ी होती है। m जितना बड़ा, रेखा उतनी खड़ी। अगर m ऋणात्मक है, जैसे −1, तो दाईं ओर बढ़ने पर रेखा नीचे उतरती है।',
        te: 'y = mx + c లో m రేఖ వాలును చెబుతుంది, అంటే రేఖ ఎంత నిటారుగా ఉందో తెలుపుతుంది. m = 1 అయితే కుడివైపు ఒక అడుగు వేస్తే రేఖ ఒక అడుగు పైకి ఎక్కుతుంది. m = 2 అయితే రెండు అడుగులు పైకి ఎక్కుతుంది, కాబట్టి రేఖ మరింత నిటారుగా ఉంటుంది. m ఎంత పెద్దదైతే రేఖ అంత నిటారుగా ఉంటుంది. m రుణ సంఖ్య అయితే, ఉదాహరణకు −1, కుడివైపు వెళ్లే కొద్దీ రేఖ కిందికి దిగుతుంది.',
      },
    }),

    seg('step-intercept', 'step', 'c: where the line crosses the y-axis', say(
      page('c: where the line crosses the y-axis'),
      'Now the last letter, c. Keep the slope fixed at two and watch what c does. With c equal to zero, the line passes through the origin.',
      interceptGraph(0), text('c = 0: crosses at (0, 0)', [860, 170]),
      'Make c three: the whole line slides up, and now it crosses the y-axis at three.',
      interceptGraph(3), text('c = 3: crosses at (0, 3)', [860, 250]),
      'Make c minus two: it slides down and crosses at minus two. The steepness never changed!',
      interceptGraph(-2), text('c = −2: crosses at (0, −2)', [860, 330]),
      'Why does this happen? Put x equal to zero in the rule: y equals m times zero plus c, which is just c.',
      math('x = 0 \\;\\Rightarrow\\; y = m(0) + c = c', [860, 420], { size: 44, colour: 'red' }),
      'So the line always cuts the y-axis at the point zero comma c. We call c the y-intercept.',
      text('c is the y-intercept: the line cuts the y-axis at (0, c)', [860, 540], { size: 50, width: 660, colour: 'blue', id: 'c-rule' }), highlight('c-rule', 'orange'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 8 Mathematics — Linear graphs'),
      alt: [
        alt('analogy', say(
          page('Two piggy banks'),
          'Two friends save money. Both add fifty rupees to their piggy banks every week, so both lines have the same slope, fifty.',
          'But Anjali started with two hundred rupees already inside, and Bharat started with nothing.',
          graph('savings', [80, 140], [700, 600], { fns: [{ expr: '50x', label: 'Bharat: y = 50x' }, { expr: '50x + 200', label: 'Anjali: y = 50x + 200' }], points: [{ x: 0, y: 0, label: 'c = 0' }, { x: 0, y: 200, label: 'c = 200' }], x: [0, 8], y: [0, 700] }),
          'After x weeks, Bharat has fifty x rupees, and Anjali has fifty x plus two hundred. On a graph, the two lines climb side by side, never meeting, with the line for Anjali always two hundred higher.',
          text('Starting amount = c', [860, 200], { size: 52, colour: 'blue' }),
          'The starting amount is c. It tells us where the line begins on the y-axis, at week zero.',
          text('At week 0 (x = 0), y = c', [860, 300]),
          'Same slope, different c: parallel lines.',
          text('Same m, different c → parallel lines', [860, 380], { colour: 'red' }),
        )),
        alt('diagram', say(
          page('Three parallel lines'),
          'Look at these three lines. They are all equally steep, because in each rule the slope m is one. The only difference is the last number.',
          graph('parallel', [80, 140], [720, 620], { fns: [{ expr: 'x + 3', label: 'y = x + 3' }, { expr: 'x', label: 'y = x' }, { expr: 'x - 3', label: 'y = x − 3' }], points: [{ x: 0, y: 3, label: '(0, 3)' }, { x: 0, y: 0 }, { x: 0, y: -3, label: '(0, −3)' }], x: [-6, 6], y: [-6, 6] }),
          'The middle line is y equals x, with c equal to zero; it passes through the origin. The top line is y equals x plus three; it cuts the y-axis at three. The bottom line is y equals x minus three; it cuts the y-axis at minus three.',
          text('y = x + 3 → crosses at (0, 3)', [860, 200], { colour: 'blue' }), text('y = x → crosses at (0, 0)', [860, 280], { colour: 'red' }), text('y = x − 3 → crosses at (0, −3)', [860, 360], { colour: 'green' }),
          'So to read c from any graph, just look at the y-axis and see where the line crosses it. Changing c lifts or lowers the line without turning it.',
          text('Changing c lifts or lowers the line; it does not turn it', [860, 480], { size: 48, width: 660 }),
        )),
      ],
      translations: {
        hi: 'अब c को देखो। c बताता है कि रेखा y-अक्ष को कहाँ काटती है। नियम में x = 0 रखो, तो y = c मिलता है। इसलिए रेखा हमेशा बिंदु (0, c) से गुज़रती है। अगर c = 3 है, तो रेखा y-अक्ष को 3 पर काटती है। अगर c = −2 है, तो −2 पर काटती है। c बदलने से रेखा ऊपर या नीचे खिसकती है, लेकिन उसकी ढाल नहीं बदलती। c को y-अंतःखंड कहते हैं।',
        te: 'ఇప్పుడు c ని చూద్దాం. రేఖ y-అక్షాన్ని ఎక్కడ ఖండిస్తుందో c చెబుతుంది. నియమంలో x = 0 అని రాస్తే y = c వస్తుంది. అందుకే రేఖ ఎప్పుడూ (0, c) బిందువు గుండా పోతుంది. c = 3 అయితే రేఖ y-అక్షాన్ని 3 దగ్గర ఖండిస్తుంది. c = −2 అయితే −2 దగ్గర ఖండిస్తుంది. c మారితే రేఖ పైకి లేదా కిందికి జరుగుతుంది, కానీ దాని వాలు మారదు. c ని y-అంతరఖండం అంటారు.',
      },
    }),

    seg('worked', 'worked', 'Worked example: draw y = 3x − 2', say(
      page('Worked example: draw y = 3x − 2'),
      'Let us draw the graph of y equals three x minus two. First, read the rule.',
      math('y = 3x - 2', [80, 140], { size: 56, colour: 'blue' }),
      'The slope m is three, and c is minus two. So we already know two things: the line cuts the y-axis at zero comma minus two, and it rises three for every step to the right.',
      steps([['m = 3', 'up 3 for each 1 step right'], ['c = -2', 'crosses the y-axis at (0, −2)']], [80, 250], { size: 40 }),
      'Start at zero comma minus two. One step right, three up: we reach one comma one. Again: two comma four.',
      table([['x', '0', '1', '2'], ['y', '−2', '1', '4']], [80, 420], { id: 'pts', colWidth: 150 }),
      graph('worked', [880, 140], [640, 580], { points: [{ x: 0, y: -2, label: '(0, −2)' }, { x: 1, y: 1, label: '(1, 1)' }, { x: 2, y: 4, label: '(2, 4)' }], x: [-3, 4], y: [-5, 7] }),
      'Check with the rule: three times two is six, minus two is four. Correct!',
      steps([['3(2) - 2 = 4', 'check the point (2, 4)']], [80, 580], { size: 40, colour: 'green' }),
      'Join the points with a ruler. A positive slope, so the line climbs from left to right.',
      graph('worked', [880, 140], [640, 580], { fns: [{ expr: '3x - 2', label: 'y = 3x − 2' }], points: [{ x: 0, y: -2, label: '(0, −2)' }, { x: 1, y: 1, label: '(1, 1)' }, { x: 2, y: 4, label: '(2, 4)' }], x: [-3, 4], y: [-5, 7] }),
    )),

    seg('you-try', 'you_try', 'Your turn', say(
      page('Your turn'),
      'Your turn. Here is a rule: y equals four x plus three.',
      math('y = 4x + 3', [420, 105], { size: 54, colour: 'blue' }),
      'Without drawing anything, tell me the y-intercept of this line, that is, the value of c. Remember what c means: it is the value of y where the line crosses the y-axis, when x is zero.',
      poll('q-try', [420, 220]),
      'Compare the rule with y equals m x plus c, and match the letters. Type the number on your tablet when you are sure.',
    ), { question: 'q-try' }),

    seg('check', 'check', 'Quick check', say(
      page('Quick check'),
      'Quick check on slope. I will show you four rules, and you will not need to draw any of them.',
      text('Which line is the steepest?', [420, 120], { colour: 'blue' }),
      'Which of these four lines is the steepest? Think carefully about which number in each rule controls the steepness. One of the options has a very big number in it just to tempt you!',
      poll('q-check', [420, 200]),
      'Look at the number multiplying x, not the number added at the end. Tap your answer on the tablet now.',
    ), { question: 'q-check' }),

    seg('recap', 'recap', 'Recap', say(
      { type: 'recap.build', id: 'recap', points: RECAP },
      'Let us draw today together in one straight line. One: a linear graph is a straight line with the rule y equals m x plus c. Two: to draw it, make a table, plot the points and join them with a ruler. Three: m is the slope, the rise for each one step to the right. Four: a bigger m gives a steeper line, and a negative m makes the line go down. Five: c is the y-intercept, where the line crosses the y-axis, at zero comma c. Superb work!',
    )),

    seg('exit-1', 'exit', 'Exit question 1', say(
      page('Exit question 1'),
      'Three exit questions now. Please work on your own; your answers tell me what we should practise in the next class.',
      math('y = 2x + 5', [420, 105], { size: 54, colour: 'blue' }),
      'Question one. Look at the rule y equals two x plus five. Find the value of y when x is three.',
      poll('q-exit1', [420, 220]),
      'Put three in place of x, multiply first, and then add. Type the value of y on your tablet and press submit.',
    ), { question: 'q-exit1' }),

    seg('exit-2', 'exit', 'Exit question 2', say(
      page('Exit question 2'),
      'Question two. Look at this rule: y equals minus x plus four.',
      math('y = -x + 4', [420, 105], { size: 54, colour: 'blue' }),
      'Here the slope m is minus one, because minus x means minus one times x. Imagine walking along this line from left to right. What does the line do?',
      poll('q-exit2', [420, 220]),
      'Think about what a negative slope told us in the slider experiment. Choose the correct option on your tablet.',
    ), { question: 'q-exit2' }),

    seg('exit-3', 'exit', 'Exit question 3', say(
      page('Exit question 3'),
      'Last question, and this time you work backwards, from the line to the rule.',
      text('From the line to its rule', [420, 120], { colour: 'blue' }),
      'A straight line crosses the y-axis at the point zero comma minus three. For every one unit we move to the right, the line rises two units. Which rule describes this line?',
      poll('q-exit3', [420, 200]),
      'Find c from the crossing point and m from the rise, and then put them in the right places. Submit your answer, and then you may close your tablets. Well done, class!',
    ), { question: 'q-exit3' }),
  ],

  questions: byId([
    mcq('q-prior', 'A point is 3 units to the right of the origin and 2 units up. What are its coordinates?', ['(3, 2)', '(2, 3)', '(3, −2)', '(−3, 2)'], '(3, 2)',
      { hint: 'Write the x-coordinate (right) first, then the y-coordinate (up).', explain: '3 to the right gives x = 3 and 2 up gives y = 2, so the point is (3, 2).', skill: 'lg-plot' }),
    numeric('q-try', 'What is the y-intercept (the value of c) of the line y = 4x + 3?', '3',
      { hint: 'Compare with y = mx + c. Which number is added at the end?', explain: 'In y = 4x + 3, m = 4 and c = 3. The line crosses the y-axis at (0, 3).', skill: 'lg-intercept' }),
    mcq('q-check', 'Which of these lines is the steepest?', ['y = 5x + 1', 'y = 2x + 9', 'y = x + 20', 'y = 3x'], 'y = 5x + 1',
      { hint: 'Steepness depends on m, the number multiplying x.', explain: 'The slopes are 5, 2, 1 and 3. The biggest slope is 5, so y = 5x + 1 is the steepest.', skill: 'lg-slope' }),
    numeric('q-exit1', 'For the line y = 2x + 5, find y when x = 3.', '11',
      { hint: 'Put 3 in place of x: 2 × 3 + 5.', explain: 'y = 2 × 3 + 5 = 6 + 5 = 11.', skill: 'lg-plot' }),
    mcq('q-exit2', 'As we move from left to right, the line y = −x + 4', ['goes down', 'goes up', 'stays flat', 'is vertical'], 'goes down',
      { hint: 'The slope is −1. What does a negative slope do?', explain: 'The slope m = −1 is negative, so the line falls 1 unit for every 1 unit to the right.', skill: 'lg-slope' }),
    mcq('q-exit3', 'A line crosses the y-axis at (0, −3) and rises 2 units for every 1 unit to the right. Its equation is', ['y = 2x − 3', 'y = −3x + 2', 'y = 2x + 3', 'y = 3x − 2'], 'y = 2x − 3',
      { hint: 'The crossing point gives c. The rise for each 1 step right gives m.', explain: 'c = −3 (crosses at (0, −3)) and m = 2 (rises 2 per step), so y = 2x − 3.', skill: 'lg-intercept' }),
  ]),

  worksheets: { support: ['ws-1', 'ws-2', 'ws-3', 'ws-4'], core: ['wc-1', 'wc-2', 'wc-3', 'wc-4'], stretch: ['wx-1', 'wx-2', 'wx-3', 'wx-4'] },
  worksheetQuestions: byId([
    withSimilar(
      numeric('ws-1', 'For y = 2x + 1, find y when x = 4.', '9', { hint: 'Put 4 in place of x.', explain: 'y = 2 × 4 + 1 = 9.', skill: 'lg-plot' }),
      numeric('', 'For y = 3x + 2, find y when x = 2.', '8', { hint: 'Put 2 in place of x.', explain: 'y = 3 × 2 + 2 = 8.', skill: 'lg-plot' })),
    withSimilar(
      numeric('ws-2', 'What is the slope (m) of the line y = 5x + 2?', '5', { hint: 'm is the number multiplying x.', explain: 'Comparing with y = mx + c, m = 5.', skill: 'lg-slope' }),
      numeric('', 'What is the slope (m) of the line y = 7x + 1?', '7', { hint: 'm is the number multiplying x.', explain: 'Comparing with y = mx + c, m = 7.', skill: 'lg-slope' })),
    withSimilar(
      mcq('ws-3', 'The line y = 3x + 4 crosses the y-axis at', ['(0, 4)', '(4, 0)', '(0, 3)', '(3, 4)'], '(0, 4)', { hint: 'Put x = 0 in the rule.', explain: 'When x = 0, y = 4, so the line crosses the y-axis at (0, 4).', skill: 'lg-intercept' }),
      mcq('', 'The line y = 2x + 6 crosses the y-axis at', ['(0, 6)', '(6, 0)', '(0, 2)', '(2, 6)'], '(0, 6)', { hint: 'Put x = 0 in the rule.', explain: 'When x = 0, y = 6, so the line crosses the y-axis at (0, 6).', skill: 'lg-intercept' })),
    withSimilar(
      short('ws-4', 'The point (3, __) lies on the line y = x + 2. Write the missing number.', '5', { hint: 'Put x = 3 in the rule.', explain: 'y = 3 + 2 = 5, so the point is (3, 5).', skill: 'lg-plot' }),
      short('', 'The point (2, __) lies on the line y = x + 4. Write the missing number.', '6', { hint: 'Put x = 2 in the rule.', explain: 'y = 2 + 4 = 6, so the point is (2, 6).', skill: 'lg-plot' })),

    withSimilar(
      stepsQ('wc-1', 'For the line y = 2x + 3, find y when x = 0, x = 1 and x = 2. Show each calculation.', '3, 5, 7',
        [['y when x = 0', 1, '2 × 0 + 3 = 3'], ['y when x = 1', 1, '2 × 1 + 3 = 5'], ['y when x = 2', 1, '2 × 2 + 3 = 7']], { hint: 'Put each value of x into the rule, one at a time.', explain: 'The points are (0, 3), (1, 5) and (2, 7).', skill: 'lg-plot' }),
      stepsQ('', 'For the line y = 3x + 1, find y when x = 0, x = 1 and x = 2. Show each calculation.', '1, 4, 7',
        [['y when x = 0', 1, '3 × 0 + 1 = 1'], ['y when x = 1', 1, '3 × 1 + 1 = 4'], ['y when x = 2', 1, '3 × 2 + 1 = 7']], { hint: 'Put each value of x into the rule, one at a time.', explain: 'The points are (0, 1), (1, 4) and (2, 7).', skill: 'lg-plot' })),
    withSimilar(
      mcq('wc-2', 'Which of these lines is the steepest?', ['y = 4x', 'y = 2x + 7', 'y = x + 10', 'y = 3x + 1'], 'y = 4x', { hint: 'Compare the numbers multiplying x.', explain: 'The slopes are 4, 2, 1 and 3. The biggest is 4.', skill: 'lg-slope' }),
      mcq('', 'Which of these lines is the steepest?', ['y = 6x + 1', 'y = 5x + 9', 'y = 2x + 30', 'y = x'], 'y = 6x + 1', { hint: 'Compare the numbers multiplying x.', explain: 'The slopes are 6, 5, 2 and 1. The biggest is 6.', skill: 'lg-slope' })),
    withSimilar(
      numeric('wc-3', 'What is the y-intercept (c) of the line y = 2x − 5?', '-5', { hint: 'y = 2x − 5 is the same as y = 2x + (−5).', explain: 'c = −5. The line crosses the y-axis at (0, −5).', skill: 'lg-intercept' }),
      numeric('', 'What is the y-intercept (c) of the line y = 3x − 4?', '-4', { hint: 'y = 3x − 4 is the same as y = 3x + (−4).', explain: 'c = −4. The line crosses the y-axis at (0, −4).', skill: 'lg-intercept' })),
    withSimilar(
      mcq('wc-4', 'Which of these lines goes down as we move from left to right?', ['y = −2x + 1', 'y = 2x − 1', 'y = x', 'y = 3x + 2'], 'y = −2x + 1', { hint: 'Look for a negative slope.', explain: 'y = −2x + 1 has slope −2, which is negative, so the line falls.', skill: 'lg-slope' }),
      mcq('', 'Which of these lines goes down as we move from left to right?', ['y = −x + 5', 'y = x − 5', 'y = 4x', 'y = 2x + 2'], 'y = −x + 5', { hint: 'Look for a negative slope.', explain: 'y = −x + 5 has slope −1, which is negative, so the line falls.', skill: 'lg-slope' })),

    withSimilar(
      stepsQ('wx-1', 'A cab charges ₹50 to start and ₹20 for every km. Write the fare y (in ₹) for x km as a rule, then find the fare for 6 km.', '₹170',
        [['Write the rule', 1, 'y = 20x + 50'], ['Put x = 6', 1, 'y = 20 × 6 + 50'], ['Find the fare', 1, 'y = 170']], { hint: 'The charge per km is the slope; the starting charge is c.', explain: 'y = 20x + 50. For 6 km: y = 120 + 50 = 170, so the fare is ₹170.', skill: 'lg-plot' }),
      stepsQ('', 'An auto charges ₹40 to start and ₹15 for every km. Write the fare y (in ₹) for x km as a rule, then find the fare for 4 km.', '₹100',
        [['Write the rule', 1, 'y = 15x + 40'], ['Put x = 4', 1, 'y = 15 × 4 + 40'], ['Find the fare', 1, 'y = 100']], { hint: 'The charge per km is the slope; the starting charge is c.', explain: 'y = 15x + 40. For 4 km: y = 60 + 40 = 100, so the fare is ₹100.', skill: 'lg-plot' })),
    withSimilar(
      short('wx-2', 'A line has slope 3 and crosses the y-axis at (0, 2). Write its equation in the form y = mx + c.', 'y = 3x + 2|y=3x+2', { hint: 'm = 3 and c = 2.', explain: 'Put m = 3 and c = 2 into y = mx + c: y = 3x + 2.', skill: 'lg-intercept' }),
      short('', 'A line has slope 2 and crosses the y-axis at (0, 5). Write its equation in the form y = mx + c.', 'y = 2x + 5|y=2x+5', { hint: 'm = 2 and c = 5.', explain: 'Put m = 2 and c = 5 into y = mx + c: y = 2x + 5.', skill: 'lg-intercept' })),
    withSimilar(
      mcq('wx-3', 'The lines y = 2x + 1 and y = 2x + 4 are', ['parallel, because they have the same slope', 'the same line', 'both passing through the origin', 'crossing each other at (0, 1)'], 'parallel, because they have the same slope',
        { hint: 'Compare m and c for the two lines.', explain: 'Both have slope 2 but different values of c, so they are equally steep and never meet: they are parallel.', skill: 'lg-slope' }),
      mcq('', 'The lines y = 3x and y = 3x − 2 are', ['parallel, because they have the same slope', 'the same line', 'both passing through the origin', 'crossing each other at (0, −2)'], 'parallel, because they have the same slope',
        { hint: 'Compare m and c for the two lines.', explain: 'Both have slope 3 but different values of c, so they are equally steep and never meet: they are parallel.', skill: 'lg-slope' })),
    withSimilar(
      numeric('wx-4', 'A straight line passes through (0, 1) and (2, 7). What is its slope m?', '3', { hint: 'How much does y rise, and over how many steps of x? Divide.', explain: 'y rises 7 − 1 = 6 while x increases by 2, so the rise for each 1 step is 6 ÷ 2 = 3.', skill: 'lg-slope' }),
      numeric('', 'A straight line passes through (0, 2) and (3, 8). What is its slope m?', '2', { hint: 'How much does y rise, and over how many steps of x? Divide.', explain: 'y rises 8 − 2 = 6 while x increases by 3, so the rise for each 1 step is 6 ÷ 3 = 2.', skill: 'lg-slope' })),
  ]),

  recap: { points: RECAP },
  dinner: [
    'Ask: in y = 2x + 3, what do the 2 and the 3 tell you about the line?',
    'Take an auto or cab fare (a fixed charge plus a charge per km). Ask your child to write it as y = mx + c.',
    'Ask: which line is steeper, y = 3x or y = x + 10, and why?',
  ],
};
