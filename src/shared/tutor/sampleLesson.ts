// A small, complete lesson used by the tests (and handy as a reference for the script format).
// Content: Class 6 Maths — adding fractions with unlike denominators.
import type { LessonScript, Question, Segment } from '../types.ts';

const src: Segment['sources'] = [{ type: 'textbook', ref: 'ncert-6-maths-ch7', label: 'NCERT Class 6 Maths, Fractions' }];
const mcq = (id: string, text: string, options: string[], answer: string, explain: string, hint: string): Question => ({ id, type: 'mcq', text, options, answer, explain, hint, skill: 'add-unlike-fractions', marks: 1 });

export const SAMPLE_LESSON: LessonScript = {
  v: 1, title: 'Adding fractions with unlike denominators', board: 'CBSE', grade: 6, subject: 'Mathematics', language: 'en',
  skills: [{ id: 'add-unlike-fractions', name: 'Add fractions with unlike denominators' }],
  segments: [
    {
      id: 'hook', kind: 'hook', title: 'Sharing rotis',
      narration: 'Good morning, everyone. Asha ate one half of a roti and her brother Ravi ate one third of a roti. How much roti did they eat altogether? We cannot just count the pieces, because the pieces are not the same size. Today we will learn how to add such fractions.',
      commands: [{ at: 0, cmd: { type: 'page.new', title: 'Adding fractions' } }, { at: 3, cmd: { type: 'text.write', id: 'hook-q', content: '1/2 + 1/3 = ?', at: [100, 200], size: 56 } }, { at: 30, cmd: { type: 'underline', target: 'hook-q', colour: 'orange' } }],
    },
    {
      id: 'prior', kind: 'prior', title: 'Numerator and denominator', question: 'q-prior',
      narration: 'First, a quick reminder. In a fraction, the number on top is the numerator and the number at the bottom is the denominator. The denominator tells us into how many equal parts the whole is cut. Now answer the question on the board.',
      commands: [{ at: 4, cmd: { type: 'text.write', id: 'prior-nd', content: 'numerator / denominator', at: [100, 340], size: 44, colour: 'purple' } }, { at: 36, cmd: { type: 'poll.show', questionId: 'q-prior', at: [200, 460] } }],
    },
    {
      id: 'step-1', kind: 'step', title: 'Like and unlike fractions', sources: src,
      narration: 'Step one. Fractions with the same denominator are called like fractions. Two fifths and one fifth are like fractions. Fractions with different denominators are called unlike fractions. One half and one third are unlike fractions, because the pieces are of different sizes. We can add like fractions directly, but unlike fractions must first be changed.',
      commands: [{ at: 0, cmd: { type: 'page.new', title: 'Step 1' } }, { at: 2, cmd: { type: 'text.write', id: 's1-like', content: 'Like: 2/5 and 1/5', at: [100, 180], size: 44 } }, { at: 22, cmd: { type: 'text.write', id: 's1-unlike', content: 'Unlike: 1/2 and 1/3', at: [100, 300], size: 44 } }, { at: 44, cmd: { type: 'highlight', target: 's1-unlike', colour: 'orange' } }],
      alt: [
        { style: 'analogy', narration: 'Think of money. You cannot add three rupees and two paise by saying five. You first change them to the same unit. Fractions are the same: the denominator is the unit, so both fractions need the same denominator.', commands: [{ at: 3, cmd: { type: 'text.write', id: 's1-a1', content: 'Same unit first!', at: [100, 480], size: 40, colour: 'purple' } }] },
        { style: 'diagram', narration: 'Look at these two pizzas. One is cut into two equal slices and the other into three equal slices. A slice from the first pizza is bigger than a slice from the second, so one slice plus one slice is not two slices of anything.', commands: [{ at: 4, cmd: { type: 'sim.start', id: 's1-pizza', simId: 'fraction_pizza', at: [820, 180], size: [640, 420], params: { denominators: [2, 3] } } }] },
      ],
      translations: { hi: 'जिन भिन्नों के हर समान होते हैं उन्हें समान भिन्न कहते हैं। जिनके हर अलग होते हैं उन्हें असमान भिन्न कहते हैं। असमान भिन्नों को जोड़ने से पहले उनके हर बराबर करने पड़ते हैं।', te: 'హారాలు సమానంగా ఉన్న భిన్నాలను సజాతి భిన్నాలు అంటారు. హారాలు వేరుగా ఉంటే విజాతి భిన్నాలు అంటారు. విజాతి భిన్నాలను కూడే ముందు హారాలను సమానం చేయాలి.' },
    },
    {
      id: 'step-2', kind: 'step', title: 'Finding a common denominator with the LCM', sources: src,
      narration: 'Step two. To make the denominators the same, we find the least common multiple, or LCM, of the denominators. The multiples of two are two, four, six, eight. The multiples of three are three, six, nine. The smallest multiple they share is six. So six is our common denominator.',
      commands: [{ at: 0, cmd: { type: 'page.new', title: 'Step 2' } }, { at: 20, cmd: { type: 'text.write', id: 's2-m2', content: 'Multiples of 2: 2, 4, 6, 8', at: [100, 180], size: 44 } }, { at: 30, cmd: { type: 'text.write', id: 's2-m3', content: 'Multiples of 3: 3, 6, 9', at: [100, 290], size: 44 } }, { at: 42, cmd: { type: 'text.write', id: 's2-lcm', content: 'LCM = 6', at: [100, 420], size: 52, colour: 'green' } }, { at: 46, cmd: { type: 'circle', target: 's2-lcm', colour: 'green' } }],
      alt: [
        { style: 'example', narration: 'Here is another example. For one fourth and one sixth, list the multiples of four: four, eight, twelve. List the multiples of six: six, twelve. The first number in both lists is twelve, so the common denominator is twelve.', commands: [{ at: 5, cmd: { type: 'text.write', id: 's2-a1', content: '1/4 and 1/6 → 12', at: [100, 560], size: 40, colour: 'purple' } }] },
        { style: 'diagram', narration: 'On this number line, watch the jumps of two and the jumps of three. They land together for the first time at six. That meeting point is the least common multiple.', commands: [{ at: 2, cmd: { type: 'numberline', id: 's2-nl', at: [300, 700], width: 1000, min: 0, max: 12, marks: [{ value: 6, label: 'LCM', colour: 'green' }], jumps: [{ from: 0, to: 2 }, { from: 2, to: 4 }, { from: 4, to: 6 }, { from: 0, to: 3 }, { from: 3, to: 6 }] } }] },
      ],
      translations: { hi: 'हरों को बराबर करने के लिए हम उनका लघुत्तम समापवर्त्य यानी एल सी एम निकालते हैं। दो और तीन का एल सी एम छह है, इसलिए छह हमारा समान हर है।', te: 'హారాలను సమానం చేయడానికి వాటి కనిష్ఠ సామాన్య గుణిజం అంటే క.సా.గు కనుక్కుంటాం. రెండు, మూడుల క.సా.గు ఆరు, కాబట్టి ఆరు మన ఉమ్మడి హారం.' },
    },
    {
      id: 'check-1', kind: 'check', title: 'Quick check', question: 'q-check-1',
      narration: 'Quick check. What is the least common multiple of four and six? Choose your answer.',
      commands: [{ at: 0, cmd: { type: 'page.new', title: 'Quick check' } }, { at: 2, cmd: { type: 'poll.show', questionId: 'q-check-1', at: [200, 220] } }],
    },
    {
      id: 'step-3', kind: 'step', title: 'Making equivalent fractions and adding', sources: src,
      narration: 'Step three. Now we change each fraction into an equivalent fraction with denominator six. For one half, multiply the numerator and the denominator by three to get three sixths. For one third, multiply both by two to get two sixths. Now the denominators are the same, so we add only the numerators. Three sixths plus two sixths is five sixths. The denominator stays the same.',
      commands: [{ at: 0, cmd: { type: 'page.new', title: 'Step 3' } }, { at: 16, cmd: { type: 'math.write', id: 's3-a', latex: '\\frac{1}{2} = \\frac{3}{6}', at: [100, 180] } }, { at: 34, cmd: { type: 'math.write', id: 's3-b', latex: '\\frac{1}{3} = \\frac{2}{6}', at: [100, 320] } }, { at: 58, cmd: { type: 'math.write', id: 's3-c', latex: '\\frac{3}{6} + \\frac{2}{6} = \\frac{5}{6}', at: [100, 480], colour: 'green' } }, { at: 62, cmd: { type: 'underline', target: 's3-c', colour: 'green' } }],
      alt: [
        { style: 'story', narration: 'Back to the rotis. Cut each roti into six equal pieces. Asha ate half, which is three of the six pieces. Ravi ate a third, which is two of the six pieces. Together they ate five pieces out of six, which is five sixths of a roti.', commands: [{ at: 4, cmd: { type: 'text.write', id: 's3-a1', content: '3 pieces + 2 pieces = 5 pieces of 6', at: [100, 640], size: 40, colour: 'purple' } }] },
        { style: 'example', narration: 'One more example. To add one fourth and one sixth, change them to twelfths. One fourth is three twelfths and one sixth is two twelfths. Add the numerators: three plus two is five. The answer is five twelfths.', commands: [{ at: 3, cmd: { type: 'math.write', id: 's3-a2', latex: '\\frac{3}{12} + \\frac{2}{12} = \\frac{5}{12}', at: [820, 480] } }] },
      ],
      translations: { hi: 'अब हर भिन्न को छह हर वाली तुल्य भिन्न में बदलते हैं। एक बटा दो बराबर तीन बटा छह और एक बटा तीन बराबर दो बटा छह। अब केवल अंश जोड़ते हैं: तीन जमा दो बराबर पाँच, उत्तर पाँच बटा छह।', te: 'ఇప్పుడు ప్రతి భిన్నాన్ని ఆరు హారంగా ఉన్న సమాన భిన్నంగా మారుస్తాం. ఒకటి బై రెండు అంటే మూడు బై ఆరు, ఒకటి బై మూడు అంటే రెండు బై ఆరు. ఇప్పుడు లవాలను మాత్రమే కూడుతాం: మూడు ప్లస్ రెండు అయిదు, జవాబు అయిదు బై ఆరు.' },
    },
    {
      id: 'worked', kind: 'worked', title: 'Worked example: 2/3 + 1/4', sources: src,
      narration: 'Let us work one out together. Add two thirds and one fourth. The LCM of three and four is twelve. Two thirds becomes eight twelfths, and one fourth becomes three twelfths. Eight twelfths plus three twelfths is eleven twelfths. A common mistake is to add the denominators and write three sevenths. Never add the denominators.',
      commands: [{ at: 0, cmd: { type: 'page.new', title: 'Worked example' } }, { at: 7, cmd: { type: 'math.write', id: 'w-q', latex: '\\frac{2}{3} + \\frac{1}{4}', at: [100, 160] } }, { at: 22, cmd: { type: 'math.write', id: 'w-1', latex: '= \\frac{8}{12} + \\frac{3}{12}', at: [100, 320] } }, { at: 38, cmd: { type: 'math.write', id: 'w-2', latex: '= \\frac{11}{12}', at: [100, 480], colour: 'green' } }, { at: 52, cmd: { type: 'circle', target: 'w-2', colour: 'green' } }],
    },
    {
      id: 'you-try', kind: 'you_try', title: 'You try', question: 'q-you-try',
      narration: 'Your turn. Add one half and one fifth in your notebook. Show each step, and raise your hand if you are stuck.',
      commands: [{ at: 0, cmd: { type: 'page.new', title: 'You try' } }, { at: 2, cmd: { type: 'poll.show', questionId: 'q-you-try', at: [200, 220] } }],
    },
    {
      id: 'check-2', kind: 'check', title: 'Spot the mistake', question: 'q-check-2',
      narration: 'One more check. Meena says one half plus one third is two fifths. What mistake did she make? Choose the best answer.',
      commands: [{ at: 0, cmd: { type: 'clear' } }, { at: 3, cmd: { type: 'poll.show', questionId: 'q-check-2', at: [200, 220] } }],
    },
    {
      id: 'recap', kind: 'recap', title: 'What we learnt today',
      narration: 'Let us go over today. Unlike fractions have different denominators. To add them, find the LCM of the denominators, change each fraction to an equivalent fraction with that denominator, and then add only the numerators. The denominator stays the same.',
      commands: [{ at: 0, cmd: { type: 'page.new', title: 'Recap' } }, { at: 5, cmd: { type: 'recap.build', id: 'recap-list' } }],
    },
    { id: 'exit-1', kind: 'exit', title: 'Exit question 1', question: 'q-exit-1', narration: 'Exit question one of three. Answer on your own.', commands: [{ at: 0, cmd: { type: 'page.new', title: 'Exit ticket' } }, { at: 1, cmd: { type: 'poll.show', questionId: 'q-exit-1', at: [200, 200] } }] },
    { id: 'exit-2', kind: 'exit', title: 'Exit question 2', question: 'q-exit-2', narration: 'Exit question two of three. Answer on your own.', commands: [{ at: 0, cmd: { type: 'clear' } }, { at: 1, cmd: { type: 'poll.show', questionId: 'q-exit-2', at: [200, 200] } }] },
    { id: 'exit-3', kind: 'exit', title: 'Exit question 3', question: 'q-exit-3', narration: 'Exit question three of three. Show your working for this one.', commands: [{ at: 0, cmd: { type: 'clear' } }, { at: 1, cmd: { type: 'poll.show', questionId: 'q-exit-3', at: [200, 200] } }] },
  ],
  questions: {
    'q-prior': mcq('q-prior', 'In the fraction 3/8, which number is the denominator?', ['8', '3', '11', '5'], '8', 'The denominator is the number at the bottom: 8.', 'It is the number at the bottom.'),
    'q-check-1': mcq('q-check-1', 'What is the LCM of 4 and 6?', ['12', '24', '10', '2'], '12', 'Multiples of 4: 4, 8, 12. Multiples of 6: 6, 12. The first common one is 12.', 'List the multiples of each number.'),
    'q-you-try': { id: 'q-you-try', type: 'steps', text: 'Find: 1/2 + 1/5', answer: '7/10', marks: 3, skill: 'add-unlike-fractions', hint: 'The LCM of 2 and 5 is 10.', explain: '1/2 = 5/10 and 1/5 = 2/10, so the sum is 7/10.', rubric: [{ step: 'Make the denominators the same', marks: 1, expect: '5/10 + 2/10' }, { step: 'Add the numerators', marks: 2, expect: '7/10' }] },
    'q-check-2': mcq('q-check-2', 'Meena says 1/2 + 1/3 = 2/5. What is her mistake?', ['She added the denominators', 'She forgot the numerators', 'She subtracted instead of adding', 'There is no mistake'], 'She added the denominators', 'We never add denominators. We make them the same and add only the numerators.', 'Look at how she got 5.'),
    'q-exit-1': mcq('q-exit-1', 'Which pair are unlike fractions?', ['1/2 and 1/3', '2/7 and 3/7', '1/5 and 4/5', '3/8 and 5/8'], '1/2 and 1/3', 'Unlike fractions have different denominators.', 'Compare the denominators.'),
    'q-exit-2': { id: 'q-exit-2', type: 'numeric', text: 'What common denominator would you use to add 1/3 and 1/5?', answer: '15', marks: 1, skill: 'add-unlike-fractions', explain: 'The LCM of 3 and 5 is 15.' },
    'q-exit-3': { id: 'q-exit-3', type: 'steps', text: 'Find: 1/4 + 2/3', answer: '11/12', marks: 3, skill: 'add-unlike-fractions', rubric: [{ step: 'Make the denominators the same', marks: 1, expect: '3/12 + 8/12' }, { step: 'Add the numerators', marks: 2, expect: '11/12' }] },
  },
  worksheets: { support: ['ws-s1', 'ws-s2', 'ws-s3', 'ws-s4'], core: ['ws-c1', 'ws-c2', 'ws-c3', 'ws-c4'], stretch: ['ws-x1', 'ws-x2', 'ws-x3', 'ws-x4'] },
  worksheetQuestions: {
    'ws-s1': { id: 'ws-s1', type: 'numeric', text: 'Find the LCM of 2 and 3.', answer: '6', marks: 1 },
    'ws-s2': { id: 'ws-s2', type: 'numeric', text: '1/5 + 2/5 = ?', answer: '3/5', marks: 1 },
    'ws-s3': { id: 'ws-s3', type: 'short', text: 'What do we call fractions with the same denominator?', answer: 'like fractions|like', marks: 1 },
    'ws-s4': { id: 'ws-s4', type: 'numeric', text: '1/2 = ?/6. Write the missing numerator.', answer: '3', marks: 1 },
    'ws-c1': { id: 'ws-c1', type: 'numeric', text: '1/2 + 1/4 = ?', answer: '3/4', marks: 1 },
    'ws-c2': { id: 'ws-c2', type: 'numeric', text: '1/3 + 1/6 = ?', answer: '1/2', marks: 1 },
    'ws-c3': { id: 'ws-c3', type: 'steps', text: 'Find: 2/5 + 1/2', answer: '9/10', marks: 3, rubric: [{ step: 'Make the denominators the same', marks: 1, expect: '4/10 + 5/10' }, { step: 'Add the numerators', marks: 2, expect: '9/10' }] },
    'ws-c4': { id: 'ws-c4', type: 'numeric', text: 'Ravi drank 1/4 litre of milk in the morning and 1/2 litre at night. How much milk did he drink in all (in litres)?', answer: '3/4', marks: 2 },
    'ws-x1': { id: 'ws-x1', type: 'steps', text: 'Find: 3/4 + 5/6', answer: '19/12|1 7/12', marks: 3, rubric: [{ step: 'Make the denominators the same', marks: 1, expect: '9/12 + 10/12' }, { step: 'Add the numerators', marks: 2, expect: '19/12' }] },
    'ws-x2': { id: 'ws-x2', type: 'numeric', text: '1/2 + 1/3 + 1/6 = ?', answer: '1', marks: 2 },
    'ws-x3': { id: 'ws-x3', type: 'short', text: 'Imran wrote 1/4 + 1/4 = 2/8. What should the numerator and denominator of the answer be? Write the fraction.', answer: '2/4|1/2', marks: 2 },
    'ws-x4': { id: 'ws-x4', type: 'long', text: 'Explain in your own words why we cannot add 1/2 and 1/3 by adding the numerators and the denominators.', marks: 4, rubric: [{ step: 'Pieces are of different sizes', marks: 2, expect: 'different size, unequal parts, not the same size' }, { step: 'Need a common denominator first', marks: 2, expect: 'common denominator, same denominator, LCM' }] },
  },
  recap: { points: ['Unlike fractions have different denominators.', 'Find the LCM of the denominators to get a common denominator.', 'Change each fraction to an equivalent fraction with the common denominator.', 'Add only the numerators; the denominator stays the same.'] },
  dinner: ['Ask your child: "How would you add half a roti and a third of a roti?"', 'Ask: "Why can we not just add the bottom numbers of two fractions?"'],
};
