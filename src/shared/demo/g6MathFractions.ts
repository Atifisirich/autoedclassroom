// Grade 6 Mathematics — Fractions: equal parts of a whole.
import type { BoardCommandInput, LessonScript } from '../types.ts';
import { alt, arrow, byId, highlight, math, mcq, numeric, page, poll, say, seg, shape, short, steps, stepsQ, syllabus, text, underline, withSimilar } from './build.ts';

const TOPIC = 'Fractions: equal parts of a whole';
const RECAP = [
  'A fraction describes EQUAL parts of a whole',
  'Denominator (bottom): how many equal parts the whole has',
  'Numerator (top): how many of those parts we take',
  'Number line: cut 0 to 1 into "denominator" equal parts, take "numerator" jumps',
];

/** A strip from x0, each part `w` wide, `n` parts, the first `shaded` filled in. */
function strip(x0: number, y0: number, w: number, h: number, n: number, shaded: number, fill: string): BoardCommandInput[] {
  return Array.from({ length: n }, (_, i) => shape('rect', [[x0 + i * w, y0], [x0 + (i + 1) * w, y0 + h]], i < shaded ? { fill } : {}));
}
const numberLine = (id: string, marks: { value: number; label?: string; colour?: 'blue' | 'red' | 'green' }[], jumps: { from: number; to: number; label?: string }[], stepSize: number, y = 420): BoardCommandInput =>
  ({ type: 'numberline', id, at: [200, y], width: 1200, min: 0, max: 1, step: stepSize, marks, jumps });

const stripOf4 = strip(140, 620, 200, 100, 4, 3, 'blue');
const stripOf5 = strip(150, 220, 200, 120, 5, 0, 'green');
const stripOf6 = strip(200, 140, 200, 80, 6, 5, 'orange');
const balls = Array.from({ length: 6 }, (_, i) => shape('circle', [[160 + i * 150, 300], [210 + i * 150, 300]], i < 2 ? { fill: 'green', colour: 'green' } : {}));

export const g6MathFractions: LessonScript = {
  v: 1, title: TOPIC, board: 'CBSE', grade: 6, subject: 'Mathematics', language: 'en',
  skills: [
    { id: 'frac-equal', name: 'Recognise that a fraction needs equal parts of a whole' },
    { id: 'frac-write', name: 'Read and write a fraction using numerator and denominator' },
    { id: 'frac-line', name: 'Place a fraction on the number line between 0 and 1' },
  ],
  segments: [
    seg('hook', 'hook', 'A fair share?', say(
      page('A fair share?'),
      'Namaste, class! Imagine four friends in Hyderabad order one big pizza after a cricket match.',
      shape('circle', [[360, 520], [570, 520]], { fill: 'orange' }),
      'Ravi picks up the knife and cuts it like this:',
      shape('line', [[360, 520], [557, 592]]), shape('line', [[360, 520], [465, 702]]), shape('line', [[360, 520], [324, 727]]), shape('line', [[360, 520], [199, 655]]),
      'one huge slice for himself and three tiny slices for his friends.',
      text('Ravi: 1 huge slice', [680, 250]), text('Friends: 3 tiny slices', [680, 320]),
      'He says, everybody got one slice out of four, so it is fair!',
      text('Is it fair?', [680, 420], { size: 80, colour: 'red', id: 'fair' }),
      'Is he right? Think for a moment. What must be true about the slices before we can call each one a quarter?',
      text('Fractions need EQUAL parts', [680, 600], { size: 56, colour: 'blue', id: 'idea' }),
      'Today we will learn exactly what a fraction means, how to write one, and where it sits on the number line.',
      underline('idea', 'orange'),
    )),

    seg('prior', 'prior', 'Do you remember?', say(
      page('Do you remember?'),
      'Before we begin, a quick warm-up from what you already know.',
      text('Warm-up: one roti, two equal pieces', [420, 120]),
      'Amma makes one roti and cuts it into two equal pieces, one for you and one for your sister. What do we call each piece?',
      poll('q-prior', [420, 200]),
      'Look at the four choices on the board and tap your answer on the tablet. Do not worry if you are unsure; this is only to help me know where to start. Ready? Choose now.',
    ), { question: 'q-prior' }),

    seg('step-equal', 'step', 'Equal parts make a fraction', say(
      page('Equal parts make a fraction'),
      "Let us fix Ravi's pizza. Here is one whole pizza.",
      { type: 'sim.start', id: 'pizza', simId: 'fraction_pizza', at: [80, 150], size: [640, 420], params: { numerator: 1, denominator: 4 } },
      'Watch as I cut it into four slices that are exactly the same size.',
      text('1 whole pizza', [800, 160]), text('4 equal slices', [800, 230], { colour: 'blue' }),
      'Because the parts are equal, each slice has a name: one-fourth, or a quarter.',
      math('\\frac{1}{4}', [820, 320], { size: 80, colour: 'red' }), text('one-fourth (a quarter)', [940, 390]),
      "If the slices were unequal, like Ravi's, we could not call them fourths at all. So here is our first rule:",
      text('Fraction = EQUAL parts of a whole', [80, 640], { size: 56, colour: 'blue', id: 'rule' }),
      'a fraction tells us about equal parts of a whole.',
      highlight('rule', 'orange'),
      'The whole can be a pizza, a roti, a ribbon, or even a bar of chocolate. Equal parts first, then the fraction.',
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 6 Mathematics — Fractions'),
      alt: [
        alt('local', say(
          page('The chocolate bar'),
          'Let us try this another way. Think of a bar of chocolate from the kirana shop near your house.',
          shape('rect', [[100, 240], [740, 560]]),
          'The company has already marked it into eight blocks, and every block is exactly the same size.',
          shape('line', [[260, 240], [260, 560]]), shape('line', [[420, 240], [420, 560]]), shape('line', [[580, 240], [580, 560]]), shape('line', [[100, 400], [740, 400]]),
          text('1 bar = 1 whole', [840, 240]), text('8 equal blocks', [840, 310], { colour: 'blue' }),
          'That is why sharing it is easy and nobody fights! Break off one block:',
          shape('rect', [[100, 240], [260, 400]], { fill: 'orange', colour: 'orange' }),
          'you are holding one out of eight equal parts, so we call it one-eighth.',
          math('\\frac{1}{8}', [860, 400], { size: 80, colour: 'red' }), text('one-eighth', [980, 470]),
          'If the blocks were different sizes, one block would not have a fair name. Equal parts give each part its name: halves, thirds, fourths, eighths.',
          text('Equal parts give each part its name', [100, 660], { size: 52, colour: 'blue' }),
        )),
        alt('diagram', say(
          page('The fraction wall'),
          'Here is a picture that mathematicians call a fraction wall.',
          { type: 'diagram.insert', id: 'wall', libraryId: 'fraction_bar', at: [60, 150], size: [820, 640], labels: [] },
          'The top row is one whole bar. In the next row, the same bar is cut into two equal parts, so each part is one-half. Below that it is cut into three equal parts, called thirds, then four equal parts, called fourths or quarters.',
          text('Every row is the same 1 whole', [940, 200], { width: 600 }),
          'Notice two things. First, in every row, all the pieces are the same size. Second, the more equal parts we cut, the smaller each part becomes:',
          text('More equal parts → smaller parts', [940, 330], { width: 600, colour: 'blue' }),
          'one-eighth is much smaller than one-half. Equal parts of the same whole: that is a fraction.',
          text('1/8 is smaller than 1/2', [940, 460], { width: 600, colour: 'red' }),
        )),
      ],
      translations: {
        hi: 'देखो बच्चो, भिन्न का मतलब है किसी पूरी चीज़ के बराबर हिस्से। अगर एक पिज़्ज़ा को चार बराबर टुकड़ों में काटें, तो हर टुकड़ा एक-चौथाई कहलाता है, जिसे हम 1/4 लिखते हैं। ध्यान रखो, टुकड़े बराबर होने चाहिए। अगर टुकड़े छोटे-बड़े हैं, तो उन्हें चौथाई नहीं कह सकते। पहले बराबर हिस्से, फिर भिन्न।',
        te: 'పిల్లలూ, భిన్నం అంటే ఒక పూర్తి వస్తువులోని సమాన భాగాలు. ఒక పిజ్జాను నాలుగు సమాన ముక్కలుగా కోస్తే, ప్రతి ముక్కను నాలుగో వంతు అంటాం, దాన్ని 1/4 అని రాస్తాం. గుర్తుంచుకోండి, ముక్కలు అన్నీ సమానంగా ఉండాలి. ముక్కలు చిన్నవి పెద్దవిగా ఉంటే వాటిని నాలుగో వంతు అనలేం. ముందు సమాన భాగాలు, తర్వాతే భిన్నం.',
      },
    }),

    seg('step-write', 'step', 'Numerator and denominator', say(
      page('Numerator and denominator'),
      'Now, how do we write a fraction? Let us write three-fourths.',
      math('\\frac{3}{4}', [140, 170], { size: 150, id: 'big' }),
      'A fraction has two numbers with a line between them. The bottom number is called the denominator.',
      text('Denominator: equal parts in the whole (4)', [520, 420], { colour: 'red', id: 'den' }), arrow([510, 448], [250, 440], { colour: 'red' }),
      'It tells us into how many equal parts the whole is divided: here, four.',
      'The top number is called the numerator.',
      text('Numerator: parts we take (3)', [520, 230], { colour: 'blue', id: 'num' }), arrow([510, 258], [250, 290], { colour: 'blue' }),
      'It tells us how many of those parts we are talking about: here, three.',
      ...stripOf4,
      text('3 of 4 equal parts shaded', [1000, 640]),
      'Look at this strip: four equal parts, three shaded. Three out of four, three-fourths.',
      'A simple way to remember: D for denominator, D for down.',
      text('D for Denominator, D for Down', [140, 770], { size: 48, colour: 'green', id: 'tip' }), underline('tip', 'green'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 6 Mathematics — Fractions'),
      alt: [
        alt('analogy', say(
          page('Fractions in a cricket over'),
          'Let us go to the cricket ground. One over has six balls: that is our whole.',
          text('1 over = 6 balls', [100, 150]), ...balls.map((b) => ({ ...b, fill: undefined, colour: undefined }) as BoardCommandInput),
          'The bowler has bowled two balls so far.',
          balls[0], balls[1],
          'What fraction of the over is finished? Two out of six, so we write two over six.',
          math('\\frac{2}{6}', [140, 420], { size: 90, colour: 'green' }), text('of the over is bowled', [260, 500]),
          'The six at the bottom, the denominator, is the total number of equal parts in the whole over. The two on top, the numerator, counts the balls already bowled.',
          'And what fraction is still left? Four balls out of six, four-sixths.',
          math('\\frac{4}{6}', [840, 420], { size: 90, colour: 'red' }), text('is still left', [960, 500]),
          'Top counts, bottom names the parts.',
          text('Top number counts. Bottom number names the equal parts.', [100, 700], { colour: 'blue' }),
        )),
        alt('diagram', say(
          page('A paper strip'),
          'Let me draw it slowly. Here is one long strip of paper: one whole. I fold it into five equal parts.',
          ...stripOf5,
          'Five equal parts, so the denominator, the number we write below the line, is five.',
          text('Denominator 5 = equal parts in all', [400, 570], { colour: 'red' }),
          'Now I colour two of the parts.',
          ...strip(150, 220, 200, 120, 2, 2, 'green'),
          'Two coloured parts, so the numerator, the number above the line, is two. The fraction coloured is two-fifths.',
          text('Numerator 2 = coloured parts', [400, 450], { colour: 'blue' }), math('\\frac{2}{5}', [200, 420], { size: 110 }),
          'Count again with me: bottom number, how many equal parts altogether; top number, how many we chose. And the uncoloured part? Three out of five: three-fifths.',
          text('Not coloured: 3 out of 5 = 3/5', [150, 740]),
        )),
      ],
      translations: {
        hi: 'भिन्न में दो संख्याएँ होती हैं। नीचे वाली संख्या को हर कहते हैं। यह बताती है कि पूरी चीज़ को कितने बराबर हिस्सों में बाँटा गया है। ऊपर वाली संख्या को अंश कहते हैं। यह बताती है कि हमने उनमें से कितने हिस्से लिए हैं। जैसे 3/4 में हर 4 है और अंश 3 है, यानी चार बराबर हिस्सों में से तीन हिस्से।',
        te: 'భిన్నంలో రెండు సంఖ్యలు ఉంటాయి. కింద ఉన్న సంఖ్యను హారం అంటారు. మొత్తం వస్తువును ఎన్ని సమాన భాగాలుగా విభజించామో అది చెబుతుంది. పైన ఉన్న సంఖ్యను లవం అంటారు. ఆ భాగాల్లో మనం ఎన్ని తీసుకున్నామో అది చెబుతుంది. ఉదాహరణకు 3/4 లో హారం 4, లవం 3. అంటే నాలుగు సమాన భాగాల్లో మూడు భాగాలు.',
      },
    }),

    seg('step-line', 'step', 'Fractions on the number line', say(
      page('Fractions on the number line'),
      'Fractions are numbers too, so they have their own place on the number line.',
      text('The distance from 0 to 1 is the whole', [200, 140], { colour: 'blue' }),
      'Here is the line from zero to one. The whole is now the distance from zero to one.',
      numberLine('line', [], [], 1),
      'To show fourths, I divide this distance into four equal parts.',
      numberLine('line', [{ value: 0.25, label: '1/4' }, { value: 0.5, label: '2/4' }, { value: 0.75, label: '3/4', colour: 'blue' }, { value: 1, label: '4/4' }], [{ from: 0, to: 0.25 }, { from: 0.25, to: 0.5 }, { from: 0.5, to: 0.75 }], 0.25),
      'One jump from zero lands on one-fourth. Two jumps land on two-fourths, which is exactly the halfway point. Three jumps land on three-fourths, and four jumps bring us to four-fourths, which is one whole.',
      text('Denominator → equal parts between 0 and 1', [200, 590], { colour: 'red' }),
      'So the denominator tells us how many equal parts to make between zero and one,',
      text('Numerator → number of jumps from 0', [200, 670], { colour: 'blue' }),
      'and the numerator tells us how many jumps to take.',
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 6 Mathematics — Fractions on the number line'),
      alt: [
        alt('local', say(
          page('The road to the bus stop'),
          'Imagine the straight road from your school gate to the bus stop is exactly one kilometre long.',
          text('School to bus stop = 1 km = the whole', [200, 160], { colour: 'blue' }),
          numberLine('road', [{ value: 0, label: 'School', colour: 'green' }, { value: 1, label: 'Bus stop', colour: 'green' }], [], 0.25, 450),
          'The whole road is our one whole. The tea stall stands exactly halfway: that is at one-half of a kilometre.',
          numberLine('road', [{ value: 0, label: 'School', colour: 'green' }, { value: 0.5, label: 'Tea stall 1/2' }, { value: 1, label: 'Bus stop', colour: 'green' }], [], 0.25, 450),
          'Now divide the road into four equal stretches. The temple is at the end of the first stretch, at one-fourth, and the ATM is at the end of the third stretch, at three-fourths.',
          numberLine('road', [{ value: 0, label: 'School', colour: 'green' }, { value: 0.25, label: 'Temple 1/4', colour: 'blue' }, { value: 0.5, label: 'Tea stall 1/2' }, { value: 0.75, label: 'ATM 3/4', colour: 'blue' }, { value: 1, label: 'Bus stop', colour: 'green' }], [], 0.25, 450),
          'See how every fraction is a real place on the road, somewhere between zero and one.',
          text('A bigger numerator = farther from school', [200, 620]),
          'A bigger numerator means you have walked farther from school.',
        )),
        alt('diagram', say(
          page('Marking three-fifths'),
          'Let us try a different fraction on the line: three-fifths.',
          math('\\frac{3}{5}', [200, 130], { size: 60, colour: 'red' }),
          'The denominator is five, so I cut the distance from zero to one into five equal parts.',
          numberLine('fifths', [], [], 0.2, 480),
          'Count the parts with me: one, two, three, four, five. Good, five equal parts. The numerator is three, so we start at zero and take three jumps:',
          numberLine('fifths', [{ value: 0.6, label: '3/5' }], [{ from: 0, to: 0.2, label: '1' }, { from: 0.2, to: 0.4, label: '2' }, { from: 0.4, to: 0.6, label: '3' }], 0.2, 480),
          'one-fifth, two-fifths, three-fifths. We stop here.',
          'Notice that three-fifths is a little more than halfway, and still less than one.',
          text('3/5 is between 1/2 and 1', [200, 640], { colour: 'blue' }),
          'Every fraction with a numerator smaller than its denominator lives between zero and one.',
        )),
      ],
      translations: {
        hi: 'भिन्न भी संख्याएँ हैं, इसलिए संख्या रेखा पर उनकी अपनी जगह होती है। शून्य से एक तक की दूरी को पूरा मानो। अगर हर 4 है, तो इस दूरी को चार बराबर भागों में बाँटो। अंश बताता है कि शून्य से कितनी छलाँगें लगानी हैं। तीन छलाँगें लगाओ तो तुम 3/4 पर पहुँचोगे। चार छलाँगों पर 4/4, यानी पूरा एक।',
        te: 'భిన్నాలు కూడా సంఖ్యలే, కాబట్టి సంఖ్యారేఖ మీద వాటికీ ఒక స్థానం ఉంటుంది. సున్నా నుంచి ఒకటి వరకు ఉన్న దూరాన్ని ఒక మొత్తంగా తీసుకోండి. హారం 4 అయితే ఆ దూరాన్ని నాలుగు సమాన భాగాలు చేయాలి. సున్నా నుంచి ఎన్ని అడుగులు వేయాలో లవం చెబుతుంది. మూడు అడుగులు వేస్తే 3/4 దగ్గరకు చేరుతాం. నాలుగు అడుగులు వేస్తే 4/4, అంటే ఒకటి.',
      },
    }),

    seg('worked', 'worked', 'Worked example: the chocolate bar', say(
      page('Worked example: the chocolate bar'),
      'Let us solve one together. A chocolate bar has eight equal pieces. Anil eats three of them. What fraction of the bar did he eat, and what fraction is left?',
      text('Bar: 8 equal pieces. Anil eats 3. Fraction eaten? Fraction left?', [80, 130], { size: 40 }),
      'Step one: find the whole. Eight equal pieces, so the denominator is eight.',
      steps([['\\text{Equal parts} = 8', 'so the denominator is 8']], [120, 220]),
      'Step two: pieces eaten, three. So the fraction eaten is three-eighths.',
      steps([['\\text{Eaten} = \\frac{3}{8}', '3 of the 8 pieces']], [120, 300], { colour: 'blue' }),
      'Step three: pieces left. Eight minus three is five, so five-eighths is left.',
      steps([['8 - 3 = 5', 'pieces left']], [120, 410]), steps([['\\text{Left} = \\frac{5}{8}', '5 of the 8 pieces']], [120, 490], { colour: 'red', id: 'left' }),
      'Quick check: three-eighths and five-eighths together make eight-eighths, the whole bar. It matches!',
      steps([['\\frac{3}{8} + \\frac{5}{8} = \\frac{8}{8} = 1', 'check: the whole bar']], [120, 610], { colour: 'green' }),
    )),

    seg('you-try', 'you_try', 'Your turn', say(
      page('Your turn'),
      'Now it is your turn. Look at the strip on the board.',
      ...stripOf6,
      'It is divided into six equal parts, and five of them are shaded. What fraction of the strip is shaded?',
      poll('q-try', [420, 260]),
      'Remember our two questions: how many equal parts are there in the whole, and how many of them are we talking about? Write the denominator first if that helps you. Choose your answer on the tablet. Take your time; I will wait for everyone.',
    ), { question: 'q-try' }),

    seg('check', 'check', 'Quick check', say(
      page('Quick check'),
      'Time for a quick check, to see if the number line idea is clear. Suppose I want to mark three-fourths on a number line.',
      text('Marking 3/4 on a number line', [420, 120], { colour: 'blue' }),
      'Into how many equal parts must I divide the distance from zero to one?',
      poll('q-check', [420, 200]),
      'Think about which number of the fraction decides the parts, the top one or the bottom one. Type just the number on your tablet. No peeking at your neighbour; this helps me decide whether to explain again.',
    ), { question: 'q-check' }),

    seg('recap', 'recap', 'Recap', say(
      { type: 'recap.build', id: 'recap', points: RECAP },
      'Let us collect what we learnt today. One: a fraction is about equal parts of a whole; if the parts are not equal, we cannot name them as halves or fourths. Two: the denominator, at the bottom, tells how many equal parts the whole has. Three: the numerator, on top, tells how many parts we take. Four: on the number line, we cut zero to one into as many equal parts as the denominator, and jump as many times as the numerator. Well done, everyone!',
    )),

    seg('exit-1', 'exit', 'Exit question 1', say(
      page('Exit question 1'),
      'Three short exit questions before the bell, and then we are done. Work on your own, because these tell me what to revise with you tomorrow.',
      math('\\frac{2}{7}', [180, 280], { size: 110, colour: 'blue' }),
      'Question one. Look at the fraction two-sevenths on the board. Which number is the denominator?',
      poll('q-exit1', [420, 200]),
      'Remember the little trick: D for denominator, D for down. Type only the number on your tablet and press submit when you are sure.',
    ), { question: 'q-exit1' }),

    seg('exit-2', 'exit', 'Exit question 2', say(
      page('Exit question 2'),
      'Question two. A pizza is cut into eight equal slices, and you eat three of them. What fraction of the pizza is left on the plate?',
      poll('q-exit2', [420, 200]),
      'Be careful: I am asking about the slices that are left, not the slices you ate. First find how many slices remain, then write that number over the total number of equal slices. Choose the correct option on your tablet.',
    ), { question: 'q-exit2' }),

    seg('exit-3', 'exit', 'Exit question 3', say(
      page('Exit question 3'),
      'Last question, and it needs a little thinking. A rectangle is cut into three pieces of different sizes, and one piece is shaded.',
      shape('rect', [[60, 300], [380, 500]]), shape('rect', [[60, 300], [120, 500]], { fill: 'purple' }), shape('line', [[200, 300], [200, 500]]),
      'Sana says the shaded part is one-third of the rectangle. Is she right?',
      poll('q-exit3', [420, 200]),
      'Remember the very first rule we wrote today about the parts of a whole. Read all the options carefully, pick the best one, and then you may close your tablets. Thank you, class!',
    ), { question: 'q-exit3' }),
  ],

  questions: byId([
    mcq('q-prior', 'A roti is cut into 2 equal pieces. What is each piece called?', ['One half', 'One third', 'One quarter', 'One whole'], 'One half',
      { hint: 'Two equal pieces make the whole roti.', explain: 'When a whole is cut into 2 equal parts, each part is one half (1/2).', skill: 'frac-equal' }),
    mcq('q-try', 'A strip is divided into 6 equal parts and 5 parts are shaded. What fraction of the strip is shaded?', ['5/6', '1/6', '6/5', '5/11'], '5/6',
      { hint: 'Denominator = equal parts in the whole. Numerator = shaded parts.', explain: 'There are 6 equal parts (denominator 6) and 5 are shaded (numerator 5), so the fraction is 5/6.', skill: 'frac-write' }),
    numeric('q-check', 'To mark 3/4 on a number line, into how many equal parts do we divide the distance from 0 to 1?', '4',
      { hint: 'Which number tells us the number of equal parts: the top or the bottom?', explain: 'The denominator, 4, tells us to divide the distance from 0 to 1 into 4 equal parts. Then we take 3 jumps.', skill: 'frac-line' }),
    numeric('q-exit1', 'In the fraction 2/7, which number is the denominator?', '7',
      { hint: 'D for denominator, D for down.', explain: 'The denominator is the bottom number, 7. It shows the whole has 7 equal parts.', skill: 'frac-write' }),
    mcq('q-exit2', 'A pizza is cut into 8 equal slices. You eat 3 slices. What fraction of the pizza is left?', ['5/8', '3/8', '5/3', '3/5'], '5/8',
      { hint: 'First find how many slices are left: 8 − 3.', explain: '8 − 3 = 5 slices are left out of 8 equal slices, so 5/8 of the pizza is left.', skill: 'frac-write' }),
    mcq('q-exit3', 'A rectangle is cut into 3 pieces of different sizes and one piece is shaded. Sana says the shaded part is 1/3. Is she right?',
      ['No, because the three parts are not equal', 'Yes, because 1 out of 3 parts is shaded', 'Yes, because the rectangle is one whole', 'No, because a rectangle cannot show thirds'], 'No, because the three parts are not equal',
      { hint: 'What must be true about the parts before we name a fraction?', explain: 'A part is one-third only when the whole is divided into 3 EQUAL parts. These parts are unequal, so the shaded part is not 1/3.', skill: 'frac-equal' }),
  ]),

  worksheets: { support: ['ws-1', 'ws-2', 'ws-3', 'ws-4'], core: ['wc-1', 'wc-2', 'wc-3', 'wc-4'], stretch: ['wx-1', 'wx-2', 'wx-3', 'wx-4'] },
  worksheetQuestions: byId([
    withSimilar(
      mcq('ws-1', 'A dosa is cut into 4 equal pieces. What fraction is each piece?', ['1/4', '1/2', '4/1', '1/3'], '1/4', { hint: 'How many equal pieces make the whole dosa?', explain: '4 equal pieces make the whole, so each piece is 1/4.', skill: 'frac-equal' }),
      mcq('', 'A cake is cut into 5 equal pieces. What fraction is each piece?', ['1/5', '1/4', '5/1', '1/2'], '1/5', { hint: 'How many equal pieces make the whole cake?', explain: '5 equal pieces make the whole, so each piece is 1/5.', skill: 'frac-equal' })),
    withSimilar(
      numeric('ws-2', 'In the fraction 3/5, what is the numerator?', '3', { hint: 'The numerator is the top number.', explain: 'The numerator is the number above the line: 3.', skill: 'frac-write' }),
      numeric('', 'In the fraction 4/9, what is the numerator?', '4', { hint: 'The numerator is the top number.', explain: 'The numerator is the number above the line: 4.', skill: 'frac-write' })),
    withSimilar(
      short('ws-3', 'Write the fraction for "two out of seven equal parts".', '2/7', { hint: 'Parts taken go on top, total equal parts go below.', explain: 'Two parts taken (numerator 2) out of seven equal parts (denominator 7): 2/7.', skill: 'frac-write' }),
      short('', 'Write the fraction for "five out of six equal parts".', '5/6', { hint: 'Parts taken go on top, total equal parts go below.', explain: 'Five parts taken (numerator 5) out of six equal parts (denominator 6): 5/6.', skill: 'frac-write' })),
    withSimilar(
      mcq('ws-4', 'A square sheet is folded exactly down the middle. The two parts are called', ['halves', 'thirds', 'quarters', 'unequal parts'], 'halves', { hint: 'Two equal parts of a whole.', explain: 'Two equal parts of a whole are called halves.', skill: 'frac-equal' }),
      mcq('', 'A circle is cut into 3 equal parts. The parts are called', ['thirds', 'halves', 'quarters', 'fifths'], 'thirds', { hint: 'Three equal parts of a whole.', explain: 'Three equal parts of a whole are called thirds.', skill: 'frac-equal' })),

    withSimilar(
      mcq('wc-1', 'A ribbon is cut into 10 equal parts and 7 parts are used. What fraction of the ribbon is used?', ['7/10', '3/10', '10/7', '7/3'], '7/10', { hint: 'Used parts on top, total equal parts below.', explain: '7 parts used out of 10 equal parts is 7/10.', skill: 'frac-write' }),
      mcq('', 'A rope is cut into 12 equal parts and 5 parts are used. What fraction of the rope is used?', ['5/12', '7/12', '12/5', '5/7'], '5/12', { hint: 'Used parts on top, total equal parts below.', explain: '5 parts used out of 12 equal parts is 5/12.', skill: 'frac-write' })),
    withSimilar(
      numeric('wc-2', 'The distance from 0 to 1 is divided into 6 equal parts. How many jumps from 0 do we take to reach 5/6?', '5', { hint: 'The numerator tells the number of jumps.', explain: 'Each jump is 1/6. The numerator is 5, so we take 5 jumps.', skill: 'frac-line' }),
      numeric('', 'The distance from 0 to 1 is divided into 8 equal parts. How many jumps from 0 do we take to reach 3/8?', '3', { hint: 'The numerator tells the number of jumps.', explain: 'Each jump is 1/8. The numerator is 3, so we take 3 jumps.', skill: 'frac-line' })),
    withSimilar(
      stepsQ('wc-3', 'A chocolate bar has 12 equal pieces. Meena eats 5 pieces. What fraction of the bar is left? Show your steps.', '7/12',
        [['Find the pieces left', 1, '12 - 5 = 7'], ['Write the fraction left', 1, '7/12']], { hint: 'First subtract to find the pieces left.', explain: '12 − 5 = 7 pieces are left out of 12 equal pieces, so 7/12 is left.', skill: 'frac-write' }),
      stepsQ('', 'A paratha is cut into 9 equal pieces. Imran eats 4 pieces. What fraction of the paratha is left? Show your steps.', '5/9',
        [['Find the pieces left', 1, '9 - 4 = 5'], ['Write the fraction left', 1, '5/9']], { hint: 'First subtract to find the pieces left.', explain: '9 − 4 = 5 pieces are left out of 9 equal pieces, so 5/9 is left.', skill: 'frac-write' })),
    withSimilar(
      short('wc-4', 'An over has 6 balls. 5 balls have been bowled. Write the fraction of the over that has been bowled.', '5/6', { hint: 'Balls bowled on top, balls in the whole over below.', explain: '5 balls out of 6 equal parts of the over: 5/6.', skill: 'frac-write' }),
      short('', 'A week has 7 days. 3 days have passed. Write the fraction of the week that has passed.', '3/7', { hint: 'Days passed on top, days in the whole week below.', explain: '3 days out of 7 equal parts of the week: 3/7.', skill: 'frac-write' })),

    withSimilar(
      mcq('wx-1', 'Which of these fractions is exactly at the halfway point between 0 and 1 on the number line?', ['2/4', '1/4', '3/4', '4/4'], '2/4', { hint: 'Cut 0 to 1 into 4 equal parts. Which jump lands in the middle?', explain: 'With 4 equal parts, 2 jumps reach the middle, so 2/4 is at the halfway point (the same point as 1/2).', skill: 'frac-line' }),
      mcq('', 'Which of these fractions is at the same point as 1 on the number line?', ['5/5', '1/5', '4/5', '0/5'], '5/5', { hint: 'Cut 0 to 1 into 5 equal parts. How many jumps reach 1?', explain: '5 jumps of 1/5 reach 1, so 5/5 is the same point as 1.', skill: 'frac-line' })),
    withSimilar(
      numeric('wx-2', 'A number line from 0 to 1 is divided into 8 equal parts. How many parts away from 0 is the halfway point?', '4', { hint: 'Half of the 8 parts.', explain: 'Half of 8 parts is 4 parts, so the halfway point is at 4/8.', skill: 'frac-line' }),
      numeric('', 'A number line from 0 to 1 is divided into 10 equal parts. How many parts away from 0 is the halfway point?', '5', { hint: 'Half of the 10 parts.', explain: 'Half of 10 parts is 5 parts, so the halfway point is at 5/10.', skill: 'frac-line' })),
    withSimilar(
      stepsQ('wx-3', 'A garden bed is divided into 9 equal plots. 2 plots have roses and 3 plots have marigolds. The rest are empty. What fraction of the bed is empty? Show your steps.', '4/9',
        [['Find the plots with flowers', 1, '2 + 3 = 5'], ['Find the empty plots', 1, '9 - 5 = 4'], ['Write the fraction that is empty', 1, '4/9']], { hint: 'Add the planted plots, then subtract from 9.', explain: '2 + 3 = 5 plots are planted, 9 − 5 = 4 are empty, so 4/9 of the bed is empty.', skill: 'frac-write' }),
      stepsQ('', 'A shelf is divided into 10 equal sections. 3 sections hold books and 4 sections hold toys. The rest are empty. What fraction of the shelf is empty? Show your steps.', '3/10',
        [['Find the sections in use', 1, '3 + 4 = 7'], ['Find the empty sections', 1, '10 - 7 = 3'], ['Write the fraction that is empty', 1, '3/10']], { hint: 'Add the sections in use, then subtract from 10.', explain: '3 + 4 = 7 sections are in use, 10 − 7 = 3 are empty, so 3/10 of the shelf is empty.', skill: 'frac-write' })),
    withSimilar(
      mcq('wx-4', 'Riya cuts a paratha into 4 pieces of different sizes and eats one piece. Which statement is true?',
        ['We cannot say she ate 1/4, because the pieces are not equal', 'She ate exactly 1/4', 'She ate exactly 1/2', 'She ate 4/1'], 'We cannot say she ate 1/4, because the pieces are not equal',
        { hint: 'Fractions need equal parts.', explain: 'One piece is 1/4 only if all 4 pieces are equal. Here they are not, so we cannot call it 1/4.', skill: 'frac-equal' }),
      mcq('', 'Sam cuts a cake into 6 pieces of different sizes and takes one piece. Which statement is true?',
        ['We cannot say he took 1/6, because the pieces are not equal', 'He took exactly 1/6', 'He took exactly 1/2', 'He took 6/1'], 'We cannot say he took 1/6, because the pieces are not equal',
        { hint: 'Fractions need equal parts.', explain: 'One piece is 1/6 only if all 6 pieces are equal. Here they are not, so we cannot call it 1/6.', skill: 'frac-equal' })),
  ]),

  recap: { points: RECAP },
  dinner: [
    'Ask your child to cut a roti or a fruit into equal parts and name each part (half, quarter, one-eighth).',
    'Ask: in the fraction 3/4, which number is the denominator, and what does it tell us?',
    'Ask: if a chocolate bar has 8 equal pieces and you eat 3, what fraction is left?',
  ],
};
