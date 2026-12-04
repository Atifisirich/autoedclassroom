// Grade 7 Mathematics — Solving simple equations.
import type { BoardCommandInput, LessonScript } from '../types.ts';
import { alt, arrow, byId, circle, highlight, math, mcq, numeric, page, poll, say, seg, shape, short, steps, stepsQ, syllabus, table, text, underline, withSimilar } from './build.ts';

const TOPIC = 'Solving simple equations';
const RECAP = [
  'An equation is a balance: both sides are equal',
  'Golden rule: do the same thing to both sides',
  'Undo with the opposite operation: + and −, × and ÷',
  'For 2x + 3 = 11: undo the + 3 first, then the × 2',
  'Always check by putting your value back in the equation',
];

/** The number balance: each pan holds the listed weights. Re-using the id swaps the weights in place. */
const balance = (left: number[], right: number[]): BoardCommandInput =>
  ({ type: 'sim.start', id: 'balance', simId: 'number_balance', at: [80, 150], size: [680, 440], params: { left, right } });

export const g7MathEquations: LessonScript = {
  v: 1, title: TOPIC, board: 'CBSE', grade: 7, subject: 'Mathematics', language: 'en',
  skills: [
    { id: 'eq-balance', name: 'Understand an equation as a balance and keep both sides equal' },
    { id: 'eq-one-step', name: 'Solve one-step equations using the opposite operation' },
    { id: 'eq-two-step', name: 'Solve two-step equations and check the solution' },
  ],
  segments: [
    seg('hook', 'hook', 'The auto-rickshaw puzzle', say(
      page('The auto-rickshaw puzzle'),
      'Namaste, class! Here is a puzzle from the streets of Hyderabad. Kiran takes an auto-rickshaw from Charminar.',
      text('Auto fare from Charminar', [100, 150], { size: 56, colour: 'blue' }),
      'The driver charges thirty rupees to start, plus fifteen rupees for every kilometre.',
      text('To start: ₹30', [100, 260]), text('Every km: ₹15', [100, 330]),
      'At the end, Kiran pays exactly ninety rupees.',
      text('Kiran pays: ₹90', [100, 400], { colour: 'red' }),
      'The driver smiles and asks, can you tell me how far we travelled?',
      text('How many km?', [100, 500], { size: 64, colour: 'red', id: 'ask' }),
      'Kiran has no map and no meter reading. But Kiran knows a little algebra, and that is enough.',
      math('30 + 15x = 90', [820, 300], { size: 64, id: 'fare' }),
      'By the end of this period, you will solve this puzzle in three lines, and you can check your answer too.',
      circle('fare', 'orange'),
    )),

    seg('prior', 'prior', 'Do you remember?', say(
      page('Do you remember?'),
      'Before we solve equations, let us warm up with something you learnt last year: putting a value into an expression.',
      math('3x + 2 \\quad \\text{when } x = 4', [420, 105], { size: 50 }),
      'Look at the expression three x plus two. Remember, three x means three times x. If x is equal to four, what is the value of the whole expression?',
      poll('q-prior', [420, 210]),
      'Work it out in your notebook, multiply first and then add, and type the number on your tablet. This tells me whether we are ready to go further.',
    ), { question: 'q-prior' }),

    seg('step-balance', 'step', 'An equation is a balance', say(
      page('An equation is a balance'),
      'An equation says that two things are equal, and the best picture for it is a weighing balance.',
      balance([5, 3], [8]),
      'On the left pan we have weights of five and three. On the right pan, a weight of eight. Five plus three equals eight, so the pans are level.',
      'Now watch: I take three away from the left pan only.',
      balance([5], [8]),
      'The balance tips! To level it, I must take three from the right pan as well.',
      balance([5], [5]),
      'That is the golden rule: whatever you do to one side, do the same to the other.',
      text('Whatever you do to one side, do the same to the other side', [80, 650], { colour: 'blue', id: 'rule' }), highlight('rule', 'orange'),
      'So if x plus three equals eight,',
      math('x + 3 = 8', [820, 160], { size: 60, id: 'eq1' }),
      'we subtract three from both sides,',
      steps([['x + 3 - 3 = 8 - 3', 'take 3 from both sides']], [820, 300], { size: 40 }),
      'and x equals five.',
      steps([['x = 5', 'still balanced!']], [820, 380], { size: 40, colour: 'green', id: 'ans1' }),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 7 Mathematics — Simple equations'),
      alt: [
        alt('local', say(
          page('At the kirana shop'),
          'Go to any kirana shop in your colony and watch the shopkeeper weigh sugar on the old two-pan scale.',
          shape('line', [[180, 330], [720, 330]]), shape('polygon', [[450, 330], [400, 460], [500, 460]], { fill: 'grey' }),
          shape('rect', [[130, 250], [330, 330]], { fill: 'blue', label: 'packet + 200 g' }), shape('rect', [[600, 250], [760, 330]], { fill: 'orange', label: '500 g' }),
          'On one pan he puts the sugar packet; on the other, iron weights. When the pans are level, both sides weigh the same.',
          text('Level pans = equal sides', [840, 260], { colour: 'blue' }),
          'Suppose the packet and a two hundred gram weight together balance a five hundred gram weight.',
          steps([['p + 200 = 500']], [100, 520], { size: 40 }),
          'If he lifts two hundred grams off the left, he must lift two hundred grams off the right too, or the scale tips.',
          steps([['p + 200 - 200 = 500 - 200', 'lift 200 g off both pans']], [100, 590], { size: 40 }),
          'What stays? The packet on one side, three hundred grams on the other. An equation works the same way.',
          steps([['p = 300', 'the packet weighs 300 g']], [100, 660], { size: 40, colour: 'green' }),
        )),
        alt('diagram', say(
          page('Two equal bars'),
          'Here is another way to see it, with two bars.',
          shape('rect', [[200, 200], [700, 300]], { fill: 'blue', label: 'x' }), shape('rect', [[700, 200], [1000, 300]], { label: '3' }),
          'The top bar is made of two pieces: an unknown piece called x, and a piece of length three.',
          shape('rect', [[200, 340], [1000, 440]], { fill: 'orange', label: '8' }),
          'The bottom bar has length eight. The two bars are exactly the same length, and that is what the equals sign says: x plus three equals eight.',
          math('x + 3 = 8', [1080, 280], { size: 54 }),
          'Now cover the piece of length three on top, and cut off three from the bottom bar as well.',
          shape('line', [[700, 180], [700, 460]], { dashed: true, colour: 'red' }),
          'What is left on top? Only x. What is left below? Eight minus three, which is five.',
          text('Top: x      Bottom: 8 − 3 = 5', [200, 520]),
          'So x equals five.',
          math('x = 5', [200, 620], { size: 64, colour: 'green' }),
        )),
      ],
      translations: {
        hi: 'समीकरण एक तराज़ू की तरह होता है। बराबर के निशान के दोनों तरफ़ का मान बराबर होता है, जैसे तराज़ू के दोनों पलड़े बराबर होते हैं। सुनहरा नियम याद रखो: जो काम एक तरफ़ करो, वही काम दूसरी तरफ़ भी करो। x + 3 = 8 में दोनों तरफ़ से 3 घटाओ। बाईं तरफ़ सिर्फ़ x बचेगा और दाईं तरफ़ 5 बचेगा। इसलिए x = 5।',
        te: 'సమీకరణం ఒక త్రాసు లాంటిది. సమాన గుర్తుకు రెండు వైపులా విలువలు సమానంగా ఉంటాయి, త్రాసు రెండు పళ్లేలు సమానంగా ఉన్నట్టే. బంగారు నియమం గుర్తుంచుకోండి: ఒక వైపు ఏ పని చేస్తే, రెండో వైపు కూడా అదే పని చేయాలి. x + 3 = 8 లో రెండు వైపుల నుంచి 3 తీసేయండి. ఎడమ వైపు x మాత్రమే మిగులుతుంది, కుడి వైపు 5 మిగులుతుంది. కాబట్టి x = 5.',
      },
    }),

    seg('step-one', 'step', 'One-step equations: undo the operation', say(
      page('One-step equations: undo the operation'),
      'To get x alone, we undo whatever has been done to it, using the opposite operation, and we do it on both sides.',
      text('Opposites:  + and −     × and ÷', [100, 770], { size: 48, colour: 'blue', id: 'opp' }),
      'First: x plus seven equals twelve. Seven is added, so we subtract seven from both sides; x equals five.',
      steps([['x + 7 = 12'], ['x = 12 - 7', 'subtract 7 from both sides'], ['x = 5']], [100, 160], { size: 40 }),
      'Second: x minus four equals nine. Four is subtracted, so we add four to both sides; x equals thirteen.',
      steps([['x - 4 = 9'], ['x = 9 + 4', 'add 4 to both sides'], ['x = 13']], [840, 160], { size: 40 }),
      'Third: three x equals fifteen. Here x is multiplied by three, so we divide both sides by three; x equals five.',
      steps([['3x = 15'], ['x = \\frac{15}{3}', 'divide both sides by 3'], ['x = 5']], [100, 460], { size: 40 }),
      'Fourth: x divided by two equals six. We multiply both sides by two; x equals twelve.',
      steps([['\\frac{x}{2} = 6'], ['x = 6 \\times 2', 'multiply both sides by 2'], ['x = 12']], [840, 460], { size: 40 }),
      underline('opp', 'orange'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 7 Mathematics — Simple equations'),
      alt: [
        alt('analogy', say(
          page('Every action has an undo'),
          'Think about your morning. You put on your shoes; to undo that, you take them off. You walk five steps forward; to come back, you walk five steps backward. You switch the fan on; to undo, you switch it off.',
          table([['Action', 'Undo'], ['Shoes on', 'Shoes off'], ['5 steps forward', '5 steps back'], ['+ 7', '− 7'], ['× 3', '÷ 3']], [100, 180], { id: 'undo', colWidth: 340 }),
          'Every action has an opposite that undoes it. Numbers work the same way. Adding seven is undone by subtracting seven. Multiplying by three is undone by dividing by three.',
          'So when an equation says some operation has been done to x, we simply do the opposite operation on both sides, and x is free again.',
          steps([['x + 7 = 12'], ['x = 12 - 7', 'undo the + 7'], ['x = 5']], [900, 200], { size: 44 }),
          text('Do the opposite on BOTH sides', [100, 600], { size: 52, colour: 'blue' }),
        )),
        alt('example', say(
          page('Pocket-money equations'),
          'Let us use pocket money. Sita had some rupees in her purse; call that amount x. Her grandmother gave her twenty rupees more, and now she has fifty rupees.',
          text('Sita: some money + ₹20 = ₹50', [100, 150], { colour: 'blue' }),
          'As an equation: x plus twenty equals fifty. To find what she had at first, we take away the twenty rupees that were added: fifty minus twenty is thirty. So x equals thirty rupees.',
          steps([['x + 20 = 50'], ['x = 50 - 20', 'take away the ₹20 added'], ['x = 30', 'Sita had ₹30']], [100, 220], { size: 40 }),
          'Another one: three friends share the cost of a cricket ball equally, each paying x rupees, and the ball costs sixty rupees.',
          text('3 friends share a ₹60 cricket ball', [100, 450], { colour: 'blue' }),
          'Three x equals sixty; divide by three, and each friend pays twenty rupees.',
          steps([['3x = 60'], ['x = \\frac{60}{3}', 'share equally among 3'], ['x = 20', 'each pays ₹20']], [100, 520], { size: 40 }),
        )),
      ],
      translations: {
        hi: 'x को अकेला करने के लिए हम उल्टी क्रिया करते हैं, और दोनों तरफ़ करते हैं। जोड़ का उल्टा घटाना है, और गुणा का उल्टा भाग है। अगर x + 7 = 12 है, तो दोनों तरफ़ से 7 घटाओ, x = 5 मिलेगा। अगर 3x = 15 है, तो दोनों तरफ़ 3 से भाग दो, x = 5 मिलेगा। अगर x में से 4 घटाया गया है, तो दोनों तरफ़ 4 जोड़ दो।',
        te: 'x ను ఒంటరిగా చేయడానికి వ్యతిరేక క్రియ చేస్తాం, అదీ రెండు వైపులా చేస్తాం. కూడికకు వ్యతిరేకం తీసివేత, గుణకారానికి వ్యతిరేకం భాగహారం. x + 7 = 12 అయితే రెండు వైపుల నుంచి 7 తీసేయండి, x = 5 వస్తుంది. 3x = 15 అయితే రెండు వైపులా 3 తో భాగించండి, x = 5 వస్తుంది. x నుంచి 4 తీసేసి ఉంటే, రెండు వైపులా 4 కలపండి.',
      },
    }),

    seg('step-two', 'step', 'Two-step equations and checking', say(
      page('Two-step equations and checking'),
      'Now two things have been done to x. Look: two x plus three equals eleven.',
      steps([['2x + 3 = 11']], [100, 160], { size: 44, id: 'start' }),
      'First x was multiplied by two, and then three was added. To undo, we go in the reverse order, like removing shoes before socks.',
      text('Undo in reverse order:', [940, 180], { colour: 'blue' }), text('1. undo + 3     2. undo × 2', [940, 250]),
      'Step one: undo the plus three. Subtract three from both sides: two x equals eight.',
      steps([['2x = 11 - 3', 'subtract 3 from both sides'], ['2x = 8']], [100, 240], { size: 44 }),
      'Step two: undo the times two. Divide both sides by two: x equals four.',
      steps([['x = \\frac{8}{2}', 'divide both sides by 2'], ['x = 4']], [100, 400], { size: 44, id: 'ans' }),
      'Always check. Put four back in place of x: two times four is eight, plus three is eleven.',
      steps([['2(4) + 3 = 8 + 3 = 11', 'check: left side = right side']], [100, 640], { size: 44, colour: 'green', id: 'chk' }),
      'Left side equals right side, so our answer is correct.',
      underline('chk', 'green'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 7 Mathematics — Simple equations'),
      alt: [
        alt('story', say(
          page('The number trick'),
          'Let me play a number trick. Think of a number, but do not tell me. Multiply it by two. Now add three. Tell me your answer. Eleven?',
          text('x', [160, 230], { size: 64 }), arrow([230, 270], [480, 270], { label: '× 2', colour: 'blue' }), text('2x', [510, 230], { size: 64 }),
          arrow([620, 270], [880, 270], { label: '+ 3', colour: 'blue' }), text('11', [910, 230], { size: 64, colour: 'red' }),
          'Then your number was four! How did I know? I simply walked backwards through your steps.',
          'You added three last, so I subtract three first: eleven minus three is eight.',
          text('11', [910, 430], { size: 64, colour: 'red' }), arrow([880, 470], [620, 470], { label: '− 3', colour: 'green' }), text('8', [530, 430], { size: 64 }),
          'You multiplied by two first, so I divide by two last: eight divided by two is four.',
          arrow([480, 470], [230, 470], { label: '÷ 2', colour: 'green' }), text('4', [160, 430], { size: 64, colour: 'green', id: 'four' }), circle('four', 'green'),
          'That is exactly how we solve two x plus three equals eleven.',
          text('Last step done = first step undone', [160, 640], { size: 52, colour: 'blue' }),
          'Last step done is the first step undone.',
        )),
        alt('diagram', say(
          page('Boxes and bars'),
          'Let us draw it. Two x plus three means two equal boxes, each hiding x, and three extra.',
          shape('rect', [[200, 200], [520, 300]], { fill: 'blue', label: 'x' }), shape('rect', [[520, 200], [840, 300]], { fill: 'blue', label: 'x' }), shape('rect', [[840, 200], [1080, 300]], { label: '3' }),
          'Together they are as long as eleven.',
          shape('rect', [[200, 340], [1080, 440]], { fill: 'orange', label: '11' }),
          'First cut off the three from both bars. The top bar now has just two boxes, and the bottom bar is eight long.',
          shape('line', [[840, 180], [840, 460]], { dashed: true, colour: 'red' }), text('2x = 11 − 3 = 8', [200, 510]),
          'Two equal boxes make eight, so one box is eight divided by two, which is four. So x equals four.',
          text('x = 8 ÷ 2 = 4', [200, 590], { colour: 'green' }),
          'See the order? We removed the extra three first, and only then shared equally between the two boxes. Subtract first, divide second.',
          text('Subtract first, divide second', [200, 710], { size: 52, colour: 'blue' }),
        )),
      ],
      translations: {
        hi: 'जब x पर दो क्रियाएँ हुई हों, तो उन्हें उल्टे क्रम में हटाते हैं। 2x + 3 = 11 में पहले x को 2 से गुणा किया गया, फिर 3 जोड़ा गया। इसलिए पहले दोनों तरफ़ से 3 घटाओ, तो 2x = 8 मिलेगा। फिर दोनों तरफ़ 2 से भाग दो, तो x = 4 मिलेगा। अंत में जाँच ज़रूर करो: 2 गुणा 4 बराबर 8, और 8 जमा 3 बराबर 11। उत्तर सही है।',
        te: 'x మీద రెండు క్రియలు జరిగి ఉంటే, వాటిని వెనుక నుంచి ముందుకు తొలగించాలి. 2x + 3 = 11 లో ముందు x ను 2 తో గుణించారు, తర్వాత 3 కలిపారు. కాబట్టి ముందుగా రెండు వైపుల నుంచి 3 తీసేయండి, 2x = 8 వస్తుంది. తర్వాత రెండు వైపులా 2 తో భాగించండి, x = 4 వస్తుంది. చివరగా సరిచూసుకోండి: 2 సార్లు 4 అంటే 8, దానికి 3 కలిపితే 11. జవాబు సరైనదే.',
      },
    }),

    seg('worked', 'worked', 'Worked example: the auto fare', say(
      page('Worked example: the auto fare'),
      'Back to Kiran and the auto. Let x be the number of kilometres.',
      text('₹30 to start + ₹15 per km = ₹90.   Let x = number of km', [100, 125], { size: 40 }),
      'The fare is thirty rupees to start plus fifteen rupees for each kilometre, and the total is ninety. So our equation is thirty plus fifteen x equals ninety.',
      steps([['30 + 15x = 90', 'the fare equation']], [100, 200], { size: 44 }),
      'Step one: subtract thirty from both sides. Fifteen x equals sixty.',
      steps([['15x = 90 - 30', 'subtract 30 from both sides'], ['15x = 60']], [100, 280], { size: 44 }),
      'Step two: divide both sides by fifteen. x equals four. So Kiran travelled four kilometres.',
      steps([['x = \\frac{60}{15}', 'divide both sides by 15'], ['x = 4', 'Kiran travelled 4 km']], [100, 440], { size: 44, id: 'km' }),
      'Check: fifteen times four is sixty, plus thirty is ninety rupees. It matches the fare.',
      steps([['30 + 15(4) = 30 + 60 = 90', 'check: matches the fare']], [100, 670], { size: 44, colour: 'green' }),
      'Three lines, and the puzzle is solved!',
    )),

    seg('you-try', 'you_try', 'Your turn', say(
      page('Your turn'),
      'Your turn now. Here is a two-step equation: three x minus five equals sixteen.',
      math('3x - 5 = 16', [420, 105], { size: 54, colour: 'blue' }),
      'Work in your notebook and write every line, just as we did on the board. Ask yourself: what was done to x first, and what was done last? Undo the last thing first, and remember to do the same on both sides.',
      poll('q-try', [420, 220]),
      'When you have x, check it by putting it back into the equation. Then type your value of x on the tablet.',
    ), { question: 'q-try' }),

    seg('check', 'check', 'Quick check', say(
      page('Quick check'),
      'Quick check time. I am not asking you to solve this one; I only want the first move.',
      math('\\frac{x}{4} = 5', [120, 300], { size: 80, colour: 'blue' }),
      'Look at the equation: x divided by four equals five. Here x has been divided by four. Which operation will undo that and leave x alone?',
      poll('q-check', [420, 200]),
      'And remember, whatever we choose, we do it to both sides of the equation. Tap the correct option on your tablet. This helps me see whether the idea of opposite operations is clear to everyone.',
    ), { question: 'q-check' }),

    seg('recap', 'recap', 'Recap', say(
      { type: 'recap.build', id: 'recap', points: RECAP },
      'Let us put today in our pocket. One: an equation is a balance, and both sides are equal. Two: the golden rule, do the same thing to both sides. Three: to free x, undo with the opposite operation; addition and subtraction undo each other, and so do multiplication and division. Four: in an equation like two x plus three equals eleven, undo the plus three first and the times two after that. Five: always check by putting your value back. Kiran would be proud of you!',
    )),

    seg('exit-1', 'exit', 'Exit question 1', say(
      page('Exit question 1'),
      'Three exit questions to finish. Solve them on your own in your notebook, and type only the value of x. These help me plan the next class, so please do not copy.',
      math('x + 9 = 15', [420, 105], { size: 54, colour: 'blue' }),
      'Question one: x plus nine equals fifteen. Only one thing has been done to x here.',
      poll('q-exit1', [420, 220]),
      'Decide which opposite operation you need, do it on both sides, and type your answer. Check it quickly by adding nine to your answer.',
    ), { question: 'q-exit1' }),

    seg('exit-2', 'exit', 'Exit question 2', say(
      page('Exit question 2'),
      'Question two: five x equals thirty-five.',
      math('5x = 35', [420, 105], { size: 54, colour: 'blue' }),
      'Remember that five x means five multiplied by x. So x has been multiplied by five. Which operation undoes multiplication?',
      poll('q-exit2', [420, 220]),
      'Use it on both sides of the equation, and write the line in your notebook before you type. Then check: five times your answer should give thirty-five. Type the value of x on your tablet and press submit.',
    ), { question: 'q-exit2' }),

    seg('exit-3', 'exit', 'Exit question 3', say(
      page('Exit question 3'),
      'Last one, and it has two steps: four x plus two equals twenty-six.',
      math('4x + 2 = 26', [420, 105], { size: 54, colour: 'blue' }),
      'Think of the reverse order. What was done to x last? Undo that first, on both sides. What was done first? Undo that next.',
      poll('q-exit3', [420, 220]),
      'Write each line neatly, one below the other, with the equals signs in a column. Finally, put your answer back in the equation to check. Type the value of x, and then you may close your tablets. Well done today!',
    ), { question: 'q-exit3' }),
  ],

  questions: byId([
    numeric('q-prior', 'Find the value of 3x + 2 when x = 4.', '14',
      { hint: '3x means 3 × x. Multiply first, then add.', explain: '3 × 4 = 12, and 12 + 2 = 14.', skill: 'eq-balance' }),
    numeric('q-try', 'Solve 3x − 5 = 16. What is the value of x?', '7',
      { hint: 'Undo the − 5 first (add 5 to both sides), then divide by 3.', explain: '3x − 5 = 16 → 3x = 21 → x = 7. Check: 3 × 7 − 5 = 16.', skill: 'eq-two-step' }),
    mcq('q-check', 'To solve x ÷ 4 = 5, what should we do to both sides?', ['Multiply by 4', 'Divide by 4', 'Add 4', 'Subtract 4'], 'Multiply by 4',
      { hint: 'Which operation undoes division?', explain: 'x is divided by 4, so we multiply both sides by 4: x = 5 × 4 = 20.', skill: 'eq-one-step' }),
    numeric('q-exit1', 'Solve x + 9 = 15. What is the value of x?', '6',
      { hint: 'Subtract 9 from both sides.', explain: 'x = 15 − 9 = 6. Check: 6 + 9 = 15.', skill: 'eq-one-step' }),
    numeric('q-exit2', 'Solve 5x = 35. What is the value of x?', '7',
      { hint: 'Divide both sides by 5.', explain: 'x = 35 ÷ 5 = 7. Check: 5 × 7 = 35.', skill: 'eq-one-step' }),
    numeric('q-exit3', 'Solve 4x + 2 = 26. What is the value of x?', '6',
      { hint: 'Subtract 2 from both sides first, then divide by 4.', explain: '4x + 2 = 26 → 4x = 24 → x = 6. Check: 4 × 6 + 2 = 26.', skill: 'eq-two-step' }),
  ]),

  worksheets: { support: ['ws-1', 'ws-2', 'ws-3', 'ws-4'], core: ['wc-1', 'wc-2', 'wc-3', 'wc-4'], stretch: ['wx-1', 'wx-2', 'wx-3', 'wx-4'] },
  worksheetQuestions: byId([
    withSimilar(
      numeric('ws-1', 'Solve: x + 4 = 10. What is x?', '6', { hint: 'Subtract 4 from both sides.', explain: 'x = 10 − 4 = 6.', skill: 'eq-one-step' }),
      numeric('', 'Solve: x + 6 = 14. What is x?', '8', { hint: 'Subtract 6 from both sides.', explain: 'x = 14 − 6 = 8.', skill: 'eq-one-step' })),
    withSimilar(
      numeric('ws-2', 'Solve: x − 3 = 8. What is x?', '11', { hint: 'Add 3 to both sides.', explain: 'x = 8 + 3 = 11.', skill: 'eq-one-step' }),
      numeric('', 'Solve: x − 5 = 7. What is x?', '12', { hint: 'Add 5 to both sides.', explain: 'x = 7 + 5 = 12.', skill: 'eq-one-step' })),
    withSimilar(
      mcq('ws-3', 'To solve 6x = 42, we should', ['divide both sides by 6', 'multiply both sides by 6', 'add 6 to both sides', 'subtract 6 from both sides'], 'divide both sides by 6', { hint: 'x is multiplied by 6. What undoes multiplication?', explain: 'Division undoes multiplication: x = 42 ÷ 6 = 7.', skill: 'eq-balance' }),
      mcq('', 'To solve x + 8 = 20, we should', ['subtract 8 from both sides', 'add 8 to both sides', 'multiply both sides by 8', 'divide both sides by 8'], 'subtract 8 from both sides', { hint: '8 is added to x. What undoes addition?', explain: 'Subtraction undoes addition: x = 20 − 8 = 12.', skill: 'eq-balance' })),
    withSimilar(
      short('ws-4', 'Solve 2x = 18. Write your answer as x = ...', 'x = 9|9', { hint: 'Divide both sides by 2.', explain: 'x = 18 ÷ 2 = 9.', skill: 'eq-one-step' }),
      short('', 'Solve 4x = 28. Write your answer as x = ...', 'x = 7|7', { hint: 'Divide both sides by 4.', explain: 'x = 28 ÷ 4 = 7.', skill: 'eq-one-step' })),

    withSimilar(
      stepsQ('wc-1', 'Solve 2x + 5 = 17. Show each step.', 'x = 6', [['Subtract 5 from both sides', 1, '2x = 12'], ['Divide both sides by 2', 1, 'x = 6']], { hint: 'Undo the + 5 first, then the × 2.', explain: '2x + 5 = 17 → 2x = 12 → x = 6. Check: 2 × 6 + 5 = 17.', skill: 'eq-two-step' }),
      stepsQ('', 'Solve 3x + 4 = 19. Show each step.', 'x = 5', [['Subtract 4 from both sides', 1, '3x = 15'], ['Divide both sides by 3', 1, 'x = 5']], { hint: 'Undo the + 4 first, then the × 3.', explain: '3x + 4 = 19 → 3x = 15 → x = 5. Check: 3 × 5 + 4 = 19.', skill: 'eq-two-step' })),
    withSimilar(
      numeric('wc-2', 'Solve: 5x − 10 = 25. What is x?', '7', { hint: 'Add 10 to both sides, then divide by 5.', explain: '5x = 35, so x = 7.', skill: 'eq-two-step' }),
      numeric('', 'Solve: 4x − 8 = 12. What is x?', '5', { hint: 'Add 8 to both sides, then divide by 4.', explain: '4x = 20, so x = 5.', skill: 'eq-two-step' })),
    withSimilar(
      mcq('wc-3', 'Which value of x makes 3x + 1 = 16 true?', ['5', '4', '6', '15'], '5', { hint: 'Put each value in place of x and check.', explain: '3 × 5 + 1 = 16, so x = 5.', skill: 'eq-two-step' }),
      mcq('', 'Which value of x makes 2x + 7 = 15 true?', ['4', '3', '8', '11'], '4', { hint: 'Put each value in place of x and check.', explain: '2 × 4 + 7 = 15, so x = 4.', skill: 'eq-two-step' })),
    withSimilar(
      numeric('wc-4', 'Solve: x ÷ 3 = 7. What is x?', '21', { hint: 'Multiply both sides by 3.', explain: 'x = 7 × 3 = 21.', skill: 'eq-one-step' }),
      numeric('', 'Solve: x ÷ 5 = 6. What is x?', '30', { hint: 'Multiply both sides by 5.', explain: 'x = 6 × 5 = 30.', skill: 'eq-one-step' })),

    withSimilar(
      stepsQ('wx-1', 'An auto charges ₹25 to start and ₹12 for every km. Ravi pays ₹85. Let x be the number of km. Form the equation and solve it.', 'x = 5',
        [['Form the equation', 1, '25 + 12x = 85'], ['Subtract 25 from both sides', 1, '12x = 60'], ['Divide both sides by 12', 1, 'x = 5']], { hint: 'Fare = starting charge + (charge per km × number of km).', explain: '25 + 12x = 85 → 12x = 60 → x = 5. Ravi travelled 5 km.', skill: 'eq-two-step' }),
      stepsQ('', 'A taxi charges ₹20 to start and ₹10 for every km. Asha pays ₹90. Let x be the number of km. Form the equation and solve it.', 'x = 7',
        [['Form the equation', 1, '20 + 10x = 90'], ['Subtract 20 from both sides', 1, '10x = 70'], ['Divide both sides by 10', 1, 'x = 7']], { hint: 'Fare = starting charge + (charge per km × number of km).', explain: '20 + 10x = 90 → 10x = 70 → x = 7. Asha travelled 7 km.', skill: 'eq-two-step' })),
    withSimilar(
      numeric('wx-2', 'I think of a number, multiply it by 4 and subtract 6. The answer is 30. What is my number?', '9', { hint: 'Work backwards: add 6, then divide by 4.', explain: '4x − 6 = 30 → 4x = 36 → x = 9.', skill: 'eq-two-step' }),
      numeric('', 'I think of a number, multiply it by 3 and add 5. The answer is 26. What is my number?', '7', { hint: 'Work backwards: subtract 5, then divide by 3.', explain: '3x + 5 = 26 → 3x = 21 → x = 7.', skill: 'eq-two-step' })),
    withSimilar(
      mcq('wx-3', 'Meena solved 3x + 6 = 21 and wrote 3x = 27 as her next line. What was her mistake?',
        ['She added 6 instead of subtracting 6', 'She divided by 3 too early', 'She forgot to multiply by 3', 'She made no mistake'], 'She added 6 instead of subtracting 6',
        { hint: 'To undo + 6 we must subtract 6 from both sides.', explain: '21 − 6 = 15, so the next line should be 3x = 15. She added 6 to the right side instead.', skill: 'eq-balance' }),
      mcq('', 'Arif solved 2x − 4 = 10 and wrote 2x = 6 as his next line. What was his mistake?',
        ['He subtracted 4 instead of adding 4', 'He divided by 2 too early', 'He forgot to multiply by 2', 'He made no mistake'], 'He subtracted 4 instead of adding 4',
        { hint: 'To undo − 4 we must add 4 to both sides.', explain: '10 + 4 = 14, so the next line should be 2x = 14. He subtracted 4 from the right side instead.', skill: 'eq-balance' })),
    withSimilar(
      short('wx-4', 'Solve x ÷ 2 + 3 = 8. Write your answer as x = ...', 'x = 10|10', { hint: 'Subtract 3 from both sides first, then multiply by 2.', explain: 'x ÷ 2 = 5, so x = 10. Check: 10 ÷ 2 + 3 = 8.', skill: 'eq-two-step' }),
      short('', 'Solve x ÷ 3 + 2 = 6. Write your answer as x = ...', 'x = 12|12', { hint: 'Subtract 2 from both sides first, then multiply by 3.', explain: 'x ÷ 3 = 4, so x = 12. Check: 12 ÷ 3 + 2 = 6.', skill: 'eq-two-step' })),
  ]),

  recap: { points: RECAP },
  dinner: [
    'Play the number trick: "Think of a number, double it, add 3 and tell me the answer." Let your child find the number by working backwards.',
    'Ask: what is the golden rule when we solve an equation? (Do the same thing to both sides.)',
    'Ask your child to solve 2x + 3 = 11 aloud and then check the answer.',
  ],
};
