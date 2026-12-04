// Grade 7 Science — Electric current and circuits.
import type { BoardCommandInput, LessonScript } from '../types.ts';
import { alt, arrow, byId, circle, diagram, highlight, mcq, numeric, page, poll, say, seg, shape, short, stepsQ, syllabus, table, text, underline, withSimilar } from './build.ts';

const TOPIC = 'Electric current and circuits';
const RECAP = [
  'A circuit is a complete path for current: cell, wires, bulb and switch',
  'Current flows only in a closed circuit; any gap makes it an open circuit',
  'Current goes from the + terminal, round the circuit, to the − terminal',
  'Conductors (metals) let current pass; insulators (plastic, rubber) do not',
  'Experiment only with cells, never with mains electricity',
];

/** The torch circuit drawn with symbols: cell on the left, switch on top, bulb on the right. */
function schematic(open: boolean): BoardCommandInput[] {
  return [
    shape('line', [[250, 440], [350, 440]]), shape('line', [[275, 470], [325, 470]]),
    text('+', [205, 392], { size: 36 }), text('−', [205, 446], { size: 36 }), text('Cell', [80, 425], { colour: 'blue' }),
    shape('polyline', [[300, 440], [300, 250], [620, 250]]),
    open ? shape('line', [[620, 250], [740, 180]], { colour: 'red' }) : shape('line', [[620, 250], [760, 250]], { colour: 'green' }),
    shape('circle', [[620, 250], [628, 250]], { fill: 'ink' }), shape('circle', [[760, 250], [768, 250]], { fill: 'ink' }),
    shape('polyline', [[760, 250], [1100, 250], [1100, 400]]),
    shape('circle', [[1100, 450], [1150, 450]], open ? {} : { fill: 'orange', colour: 'orange' }),
    text('Bulb', [1180, 425], { colour: 'blue' }),
    shape('polyline', [[1100, 500], [1100, 650], [300, 650], [300, 470]]),
  ];
}

export const g7SciCircuits: LessonScript = {
  v: 1, title: TOPIC, board: 'CBSE', grade: 7, subject: 'Science', language: 'en',
  skills: [
    { id: 'ec-parts', name: 'Name the parts of a simple circuit and say what each one does' },
    { id: 'ec-closed', name: 'Explain closed and open circuits and the direction of current' },
    { id: 'ec-conduct', name: 'Classify materials as conductors or insulators' },
  ],
  segments: [
    seg('hook', 'hook', 'The torch in a power cut', say(
      page('The torch in a power cut'),
      'Good morning, class! Last night there was a power cut in my colony in Hyderabad. Everything went dark.',
      'I felt around for my torch, slid the switch forward, and click, there was light!',
      { type: 'image.insert', id: 'bulb-pic', assetId: 'bulb', at: [100, 200], size: [420, 315], caption: 'Click... and there is light!' },
      'Slide it back, and the light goes off. But think about it. The cells were inside the torch the whole time.',
      text('Cells: inside the whole time', [640, 220]),
      'The bulb was there the whole time.',
      text('Bulb: there the whole time', [640, 300]),
      'So why does the bulb glow only when I push that little switch? What is the switch really doing inside?',
      text('What does the switch do?', [640, 430], { size: 60, colour: 'red', id: 'ask' }),
      'Today we open up the torch and find out.',
      underline('ask', 'orange'),
    )),

    seg('prior', 'prior', 'Do you remember?', say(
      page('Do you remember?'),
      'Let us start with what you already know from using torches, clocks and TV remotes at home.',
      text('Warm-up: inside a torch', [420, 120]),
      'All of them need something inside to work, and when it gets used up, the gadget stops working until you replace it. So here is my warm-up question. In a torch, what supplies the electricity?',
      poll('q-prior', [420, 200]),
      'Look at the choices on the board and tap your answer on the tablet. This is not a test; it only tells me where to begin today.',
    ), { question: 'q-prior' }),

    seg('step-parts', 'step', 'The parts of a circuit', say(
      page('The parts of a circuit'),
      'An electric circuit is a path around which electric current can flow. Let us meet the four parts.',
      diagram('simple_circuit', [60, 140], [760, 620], [], 'circuit'),
      'First, the cell. It is the source of electricity, and it has two ends called terminals: a positive terminal and a negative terminal.',
      table([['Part', 'Its job'], ['Cell', 'source: pushes the current'], ['Bulb', 'glows when current passes'], ['Wires', 'carry the current'], ['Switch', 'opens or closes the path']], [880, 180], { id: 'parts', colWidth: 330 }),
      'Second, the bulb, which glows when current passes through its thin wire, the filament. Third, the connecting wires, usually copper, which carry the current from one part to the next. And fourth, the switch, which we use to open or close the path.',
      text('A cell has two terminals: + and −', [880, 560], { width: 660, colour: 'blue', id: 'terminals' }),
      'Join them in a loop, and we have a simple circuit.',
      underline('terminals', 'orange'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Science — Electricity and circuits'),
      alt: [
        alt('local', say(
          page('The water motor at home'),
          'Many houses in Hyderabad have a motor that pumps water from the sump up to the tank on the terrace. Think of an electric circuit like that water system.',
          table([['Water system', 'Electric circuit'], ['Pump (motor)', 'Cell'], ['Pipes', 'Wires'], ['Tap', 'Switch'], ['Water wheel turns', 'Bulb glows']], [100, 190], { id: 'water', colWidth: 400 }),
          'The pump pushes the water: that is the cell, which pushes the current. The pipes carry the water: those are the wires. The tap can stop or allow the flow: that is the switch. And the water turning a small wheel as it flows is like current making the bulb glow.',
          text('Broken pipe or closed tap → no flow', [100, 580]),
          'If any pipe is broken or the tap is shut, the flow stops. Same with a circuit.',
          text('Broken wire or open switch → no current', [100, 660], { colour: 'red' }),
        )),
        alt('diagram', say(
          page('Drawing a circuit with symbols'),
          'Scientists draw circuits with simple symbols instead of pictures, so that anyone in the world can read them. Let me draw our torch circuit this way.',
          ...schematic(false),
          'The straight lines are the connecting wires. This pair of lines, one long and one short, is the cell: the longer line is the positive terminal, and the shorter line is the negative terminal.',
          text('Long line = +   Short line = −', [420, 720], { colour: 'blue' }),
          'This circle is the bulb. And here, on the top wire, is the switch, shown closed.',
          text('Switch (closed)', [580, 150], { colour: 'green' }),
          'Follow the loop with your finger: from the cell, through the switch, through the bulb, and back to the cell.',
          arrow([500, 310], [800, 310], { label: 'current', colour: 'red' }),
        )),
      ],
      translations: {
        hi: 'विद्युत परिपथ वह रास्ता है जिसमें विद्युत धारा बहती है। इसके चार मुख्य भाग हैं। सेल बिजली का स्रोत है, और इसके दो सिरे होते हैं: धन सिरा और ऋण सिरा। बल्ब में से धारा गुज़रती है तो वह जलता है। तार धारा को एक भाग से दूसरे भाग तक ले जाते हैं। स्विच से हम रास्ते को जोड़ते या तोड़ते हैं। इन सबको एक घेरे में जोड़ने पर सरल परिपथ बनता है।',
        te: 'విద్యుత్ వలయం అంటే విద్యుత్ ప్రవాహం ప్రయాణించే దారి. దీనిలో నాలుగు ముఖ్య భాగాలు ఉంటాయి. ఘటం విద్యుత్తును ఇస్తుంది; దానికి ధన ధ్రువం, రుణ ధ్రువం అనే రెండు కొనలు ఉంటాయి. విద్యుత్ ప్రవహించినప్పుడు బల్బు వెలుగుతుంది. తీగలు విద్యుత్తును ఒక భాగం నుంచి మరో భాగానికి తీసుకెళ్తాయి. స్విచ్‌తో మనం దారిని కలుపుతాం లేదా తెంచుతాం. వీటన్నింటినీ ఒక వలయంగా కలిపితే సరళ వలయం తయారవుతుంది.',
      },
    }),

    seg('step-closed', 'step', 'Closed and open circuits', say(
      page('Closed and open circuits'),
      'Current flows only when the path is complete, with no gap anywhere. We call that a closed circuit.',
      diagram('simple_circuit', [60, 140], [700, 580], ['Switch', 'Current', 'Cell'], 'circuit'),
      'In this diagram the switch is on, so the path is complete, and the bulb glows.',
      table([['Switch', 'Circuit', 'Bulb'], ['ON', 'closed (complete)', 'glows'], ['OFF', 'open (broken)', 'does not glow']], [820, 190], { id: 'on-off', colWidth: 240 }),
      'By agreement, we say the current flows from the positive terminal of the cell, through the wires and the bulb, and back to the negative terminal.',
      text('Current: from + terminal, round the circuit, to − terminal', [820, 540], { width: 700, id: 'direction' }),
      'Now imagine I switch off. The switch lifts and leaves a gap. The path is broken; we call it an open circuit. No current flows, and the bulb goes off.',
      text('Current flows only in a closed circuit', [820, 430], { width: 720, colour: 'blue', id: 'rule' }),
      'That is all a switch does: it closes or opens the path.',
      highlight('rule', 'orange'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Science — Electricity and circuits'),
      alt: [
        alt('local', say(
          page('A train on a loop'),
          'Think of the Hyderabad Metro, and imagine a train running round and round on a loop of track.',
          shape('ellipse', [[450, 430], [750, 600]], { id: 'track' }),
          'As long as the loop is complete, the train keeps going, and every station gets its train.',
          text('Complete loop → the train runs', [860, 250], { colour: 'green' }),
          'Now suppose a small piece of track is lifted out.',
          shape('rect', [[400, 235], [500, 285]], { colour: 'red', fill: '#fbf8ef', label: 'gap' }),
          'Can the train complete its round? No. It stops, and it stops everywhere, not just near the gap.',
          text('Gap in the track → the train stops', [860, 330], { colour: 'red' }),
          'An electric circuit is the same. Current needs a complete loop from the cell and back to the cell.',
          text('Closed circuit → current flows', [860, 470], { colour: 'green' }), text('Open circuit → no current', [860, 550], { colour: 'red' }),
          'A switch is like that removable piece of track: in place, current flows; lifted out, everything stops.',
        )),
        alt('diagram', say(
          page('Tracing an open circuit'),
          'Here is our circuit in symbols again, but look closely at the switch.',
          ...schematic(true),
          'This time the switch is open: its arm is lifted, and there is a gap in the top wire.',
          text('Switch: OPEN', [580, 110], { colour: 'red' }),
          'Start at the positive terminal of the cell and try to trace the path with your eyes. You go along the wire, reach the switch, and you are stuck. There is no way across the gap.',
          arrow([340, 220], [580, 220], { colour: 'red' }),
          'Because the loop is not complete, no current flows anywhere in the circuit, and the bulb stays dark.',
          text('Gap → no current anywhere → bulb is dark', [300, 720], { colour: 'red' }),
          'Close the switch, the gap disappears, the loop is complete, and the bulb glows at once.',
        )),
      ],
      translations: {
        hi: 'धारा तभी बहती है जब रास्ता पूरा हो और कहीं कोई खाली जगह न हो। इसे बंद परिपथ कहते हैं। स्विच ऑन करने पर परिपथ पूरा हो जाता है और बल्ब जलता है। धारा सेल के धन सिरे से निकलकर तार और बल्ब से होती हुई ऋण सिरे तक जाती है। स्विच ऑफ़ करने पर रास्ता टूट जाता है। इसे खुला परिपथ कहते हैं। तब धारा नहीं बहती और बल्ब बुझ जाता है।',
        te: 'దారి పూర్తిగా కలిసి ఉన్నప్పుడు మాత్రమే విద్యుత్ ప్రవహిస్తుంది. దీన్ని మూసిన వలయం అంటారు. స్విచ్ ఆన్ చేస్తే వలయం పూర్తవుతుంది, బల్బు వెలుగుతుంది. విద్యుత్ ప్రవాహం ఘటం యొక్క ధన ధ్రువం నుంచి తీగలు, బల్బు గుండా రుణ ధ్రువానికి చేరుతుంది. స్విచ్ ఆఫ్ చేస్తే దారిలో ఖాళీ ఏర్పడుతుంది. దీన్ని తెరిచిన వలయం అంటారు. అప్పుడు విద్యుత్ ప్రవహించదు, బల్బు ఆరిపోతుంది.',
      },
    }),

    seg('step-conduct', 'step', 'Conductors and insulators', say(
      page('Conductors and insulators'),
      'Not every material lets current pass through it. Materials that allow current to flow easily are called conductors. Metals are good conductors: copper, iron, aluminium, steel.',
      table([['Conductors (current passes)', 'Insulators (current does not pass)'], ['Copper wire', 'Plastic'], ['Iron nail', 'Rubber'], ['Aluminium foil', 'Dry wood'], ['Steel spoon', 'Glass']], [100, 170], { id: 'materials', colWidth: 480 }),
      'Materials that do not allow current to pass are called insulators: plastic, rubber, dry wood, glass.',
      'We can test any object by placing it in a gap in our circuit. If the bulb glows, the object is a conductor; if not, it is an insulator.',
      text('Test: put it in the gap. Bulb glows → conductor', [100, 540]),
      'Now you know why wires are made of copper but covered in plastic,',
      text('Wires: copper inside, plastic outside', [100, 620], { colour: 'blue', id: 'wire' }),
      'and why we never touch switches with wet hands.',
      text('Safety: never touch switches with wet hands', [100, 700], { colour: 'red', id: 'safe' }), underline('safe', 'red'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Science — Conductors and insulators'),
      alt: [
        alt('local', say(
          page('The electrician and his tools'),
          'Watch an electrician working on a switchboard in your street. He wears rubber gloves and rubber-soled shoes. His screwdriver and pliers have thick plastic handles. Why?',
          shape('rect', [[150, 240], [470, 340]], { fill: 'orange', colour: 'orange', label: 'handle' }), shape('rect', [[470, 275], [860, 305]], { fill: 'grey' }),
          'The metal parts of his tools are conductors, so current can pass through them easily.',
          text('Metal tip = conductor (carries current)', [150, 400]),
          'Rubber and plastic are insulators; current cannot pass through them. They stand between the body of the electrician and the current, and keep him safe.',
          text('Plastic handle = insulator (protects)', [150, 480], { colour: 'orange' }),
          'Look at any wire or plug at home: metal inside to carry the current, plastic outside to protect you.',
          text('Conductors carry. Insulators protect.', [150, 620], { size: 56, colour: 'blue' }),
          'Conductors do the carrying; insulators do the protecting.',
        )),
        alt('example', say(
          page('The tester experiment'),
          'Let us do the tester experiment in our minds. Take the simple circuit and cut one wire, leaving a small gap with two free ends. The bulb goes off, of course.',
          'Now bridge the gap with different objects and watch the bulb.',
          table([['Object in the gap', 'Bulb', 'So it is a...'], ['Steel key', 'glows', 'conductor'], ['Eraser', 'no glow', 'insulator'], ['Coin', 'glows', 'conductor'], ['Plastic scale', 'no glow', 'insulator'], ['Pencil lead', 'glows', 'conductor']], [100, 170], { id: 'tester', colWidth: 340 }),
          'A steel key: the bulb glows, so steel is a conductor. An eraser: no glow, so rubber is an insulator. A coin: glows. A plastic scale: no glow. A pencil lead, made of graphite: surprise, it glows!',
          'Graphite is not a metal, yet it conducts. So we do not guess; we test, observe and then decide.',
          text('Do not guess: test, observe, then decide', [100, 620], { size: 52, colour: 'blue' }),
        )),
      ],
      translations: {
        hi: 'हर पदार्थ में से धारा नहीं बह सकती। जिन पदार्थों में से धारा आसानी से बहती है, उन्हें चालक कहते हैं। ताँबा, लोहा, एल्युमिनियम जैसी धातुएँ अच्छी चालक हैं। जिन पदार्थों में से धारा नहीं बहती, उन्हें कुचालक या विद्युतरोधी कहते हैं, जैसे प्लास्टिक, रबड़, सूखी लकड़ी और काँच। इसीलिए तार अंदर से ताँबे के होते हैं और बाहर से प्लास्टिक से ढके होते हैं। गीले हाथों से स्विच कभी मत छुओ।',
        te: 'అన్ని పదార్థాల గుండా విద్యుత్ ప్రవహించదు. విద్యుత్తును సులభంగా ప్రవహించనిచ్చే పదార్థాలను వాహకాలు అంటారు. రాగి, ఇనుము, అల్యూమినియం వంటి లోహాలు మంచి వాహకాలు. విద్యుత్తును ప్రవహించనివ్వని పదార్థాలను అవాహకాలు లేదా బంధకాలు అంటారు; ప్లాస్టిక్, రబ్బరు, ఎండిన కర్ర, గాజు వంటివి. అందుకే తీగల లోపల రాగి ఉంటుంది, పైన ప్లాస్టిక్ తొడుగు ఉంటుంది. తడి చేతులతో స్విచ్‌లను ఎప్పుడూ ముట్టుకోకండి.',
      },
    }),

    seg('worked', 'worked', 'Worked example: why will the bulb not glow?', say(
      page('Worked example: why will the bulb not glow?'),
      'Asha builds a circuit with a cell, a bulb, two wires and a switch. She switches on, but the bulb does not glow.',
      text('Switch is ON, but the bulb does not glow. Find the fault.', [100, 130], { size: 40 }),
      'Let us find the fault like detectives. Check one: is the switch really closed? Yes.',
      table([['Check', 'Result'], ['Switch closed?', 'Yes'], ['Wires joined tightly?', 'Yes'], ['Bulb filament whole?', 'No: it is broken']], [100, 210], { id: 'checks', colWidth: 400 }),
      'Check two: are the wires firmly joined to both terminals of the cell and to the bulb? Yes, all tight. Check three: the bulb. Asha looks closely and sees that the thin filament inside is broken.',
      text('Broken filament = a gap = open circuit', [100, 510], { colour: 'red', id: 'fault' }), circle('fault', 'red'),
      'A broken filament is a gap in the path, so the circuit is open even with the switch on. We say the bulb is fused.',
      text('A fused bulb cannot glow. Replace the bulb.', [100, 630], { colour: 'green' }),
      'A new bulb, and it glows!',
    )),

    seg('you-try', 'you_try', 'Your turn', say(
      page('Your turn'),
      'Now you try. Picture the simple circuit from the board: one cell, one bulb, wires and a switch, all joined in a loop.',
      text('The switch is moved to OFF', [420, 120], { colour: 'blue' }),
      'I move the switch to the off position. What happens, and why?',
      poll('q-try', [420, 200]),
      'Read each option fully, because I am looking for the reason as well as the result. Think about whether the path is complete or broken. Tap your answer on the tablet when you are ready.',
    ), { question: 'q-try' }),

    seg('check', 'check', 'Quick check', say(
      page('Quick check'),
      'Quick check on our last idea. Imagine the tester circuit with a small gap in it.',
      text('Which object makes the bulb glow?', [420, 120], { colour: 'blue' }),
      'I have four objects on my table, and I place each one across the gap in turn. Only one of them will make the bulb glow, because only one of them is a conductor. Which one is it?',
      poll('q-check', [420, 200]),
      'Remember which family of materials conducts well. Choose your answer on the tablet now.',
    ), { question: 'q-check' }),

    seg('recap', 'recap', 'Recap', say(
      { type: 'recap.build', id: 'recap', points: RECAP },
      'Let us switch on our memory. One: a circuit is a complete path for current, made of a cell, wires, a bulb and a switch. Two: current flows only in a closed circuit; any gap makes it an open circuit and the bulb goes off. Three: we say the current goes from the positive terminal, round the circuit, to the negative terminal. Four: conductors such as metals let current pass, and insulators such as plastic and rubber do not. Five, for safety: experiment only with cells, never with the mains.',
    )),

    seg('exit-1', 'exit', 'Exit question 1', say(
      page('Exit question 1'),
      'Three exit questions, and then we are done for today. Work alone and quietly, please; your answers help me plan what to revise.',
      text('Exit ticket: 3 questions', [420, 120], { colour: 'blue' }),
      'Question one is about direction. In a closed circuit, which way do we say the current flows?',
      poll('q-exit1', [420, 200]),
      'Think of the two terminals of the cell, and where the current starts and where it returns. Tap the best answer on your tablet.',
    ), { question: 'q-exit1' }),

    seg('exit-2', 'exit', 'Exit question 2', say(
      page('Exit question 2'),
      'Question two is a quick one with a number for an answer.',
      text('Think of the cell', [420, 120], { colour: 'blue' }),
      'Think of the electric cell we used in our circuit today, the kind you put in a torch or a wall clock. How many terminals does one electric cell have?',
      poll('q-exit2', [420, 200]),
      'Remember the two signs that are printed on every cell. Type just the number on your tablet and press submit.',
    ), { question: 'q-exit2' }),

    seg('exit-3', 'exit', 'Exit question 3', say(
      page('Exit question 3'),
      'Last question for today. Pick up any wire at home, such as a phone charger cable, and you will find metal inside and a plastic covering outside.',
      text('Metal inside, plastic outside. Why?', [420, 120], { colour: 'blue' }),
      'Why are electric wires covered with plastic?',
      poll('q-exit3', [420, 200]),
      'Use the two new words from today, conductor and insulator, to help you decide. Choose the best reason, submit it, and then you may close your tablets. Thank you, everyone!',
    ), { question: 'q-exit3' }),
  ],

  questions: byId([
    mcq('q-prior', 'In a torch, what supplies the electricity?', ['The cells', 'The glass cover', 'The plastic body', 'The switch'], 'The cells',
      { hint: 'What do we replace when the torch stops working?', explain: 'The cells are the source of electricity in a torch.', skill: 'ec-parts' }),
    mcq('q-try', 'The switch in a simple circuit is moved to OFF. What happens?',
      ['The circuit is open, so the bulb does not glow', 'The circuit is closed, so the bulb glows', 'The current flows backwards', 'The bulb glows more brightly'], 'The circuit is open, so the bulb does not glow',
      { hint: 'Is the path complete or broken when the switch is off?', explain: 'Switching off leaves a gap. The circuit is open, no current flows and the bulb does not glow.', skill: 'ec-closed' }),
    mcq('q-check', 'Which of these is a conductor of electricity?', ['An iron nail', 'A plastic scale', 'A rubber eraser', 'A glass rod'], 'An iron nail',
      { hint: 'Metals are good conductors.', explain: 'Iron is a metal and conducts electricity. Plastic, rubber and glass are insulators.', skill: 'ec-conduct' }),
    mcq('q-exit1', 'In a closed circuit, the current flows',
      ['from the positive terminal, through the circuit, to the negative terminal', 'from the negative terminal, through the circuit, to the positive terminal', 'from the bulb to both terminals', 'only inside the switch'], 'from the positive terminal, through the circuit, to the negative terminal',
      { hint: 'It leaves from the + terminal.', explain: 'By convention, current flows from the positive terminal of the cell, through the circuit, and back to the negative terminal.', skill: 'ec-closed' }),
    numeric('q-exit2', 'How many terminals does one electric cell have?', '2',
      { hint: 'Think of the + and − signs on a cell.', explain: 'A cell has 2 terminals: a positive (+) terminal and a negative (−) terminal.', skill: 'ec-parts' }),
    mcq('q-exit3', 'Why are electric wires covered with plastic?',
      ['Plastic is an insulator and protects us from electric shock', 'Plastic is a conductor and carries more current', 'Plastic makes the bulb brighter', 'Plastic keeps the wire warm'], 'Plastic is an insulator and protects us from electric shock',
      { hint: 'Does current pass through plastic?', explain: 'Plastic is an insulator. The covering stops the current from passing to our body when we touch the wire.', skill: 'ec-conduct' }),
  ]),

  worksheets: { support: ['ws-1', 'ws-2', 'ws-3', 'ws-4'], core: ['wc-1', 'wc-2', 'wc-3', 'wc-4'], stretch: ['wx-1', 'wx-2', 'wx-3', 'wx-4'] },
  worksheetQuestions: byId([
    withSimilar(
      mcq('ws-1', 'Which part of a circuit is the source of electricity?', ['Cell', 'Bulb', 'Switch', 'Wire'], 'Cell', { hint: 'It has a + and a − terminal.', explain: 'The cell is the source: it pushes the current round the circuit.', skill: 'ec-parts' }),
      mcq('', 'Which part of a circuit is used to open or close the path?', ['Switch', 'Cell', 'Bulb', 'Wire'], 'Switch', { hint: 'You press or slide it.', explain: 'The switch opens or closes the path for the current.', skill: 'ec-parts' })),
    withSimilar(
      numeric('ws-2', 'A torch uses 2 cells. Each cell has 2 terminals. How many terminals are there altogether?', '4', { hint: 'Multiply the number of cells by 2.', explain: '2 cells × 2 terminals = 4 terminals.', skill: 'ec-parts' }),
      numeric('', 'A radio uses 3 cells. Each cell has 2 terminals. How many terminals are there altogether?', '6', { hint: 'Multiply the number of cells by 2.', explain: '3 cells × 2 terminals = 6 terminals.', skill: 'ec-parts' })),
    withSimilar(
      short('ws-3', 'What do we call a material that allows electric current to pass through it?', 'conductor|a conductor|conductors', { hint: 'Metals belong to this group.', explain: 'A material that lets current pass is called a conductor.', skill: 'ec-conduct' }),
      short('', 'What do we call a material that does not allow electric current to pass through it?', 'insulator|an insulator|insulators', { hint: 'Plastic and rubber belong to this group.', explain: 'A material that does not let current pass is called an insulator.', skill: 'ec-conduct' })),
    withSimilar(
      mcq('ws-4', 'When the switch is ON, the circuit is', ['closed', 'open', 'broken', 'empty'], 'closed', { hint: 'Is the path complete?', explain: 'With the switch on, the path is complete: a closed circuit.', skill: 'ec-closed' }),
      mcq('', 'When the switch is OFF, the circuit is', ['open', 'closed', 'complete', 'full'], 'open', { hint: 'Is there a gap in the path?', explain: 'With the switch off, there is a gap in the path: an open circuit.', skill: 'ec-closed' })),

    withSimilar(
      mcq('wc-1', 'Which of these is an insulator?', ['Rubber', 'Copper', 'Iron', 'Aluminium'], 'Rubber', { hint: 'Three of these are metals.', explain: 'Rubber does not let current pass, so it is an insulator. The others are metals and conduct.', skill: 'ec-conduct' }),
      mcq('', 'Which of these is a conductor?', ['Copper', 'Plastic', 'Dry wood', 'Glass'], 'Copper', { hint: 'Look for the metal.', explain: 'Copper is a metal and a very good conductor.', skill: 'ec-conduct' })),
    withSimilar(
      short('wc-2', 'Name the thin wire inside a bulb that glows when current passes through it.', 'filament|the filament', { hint: 'It starts with the letter f.', explain: 'The thin wire that glows inside a bulb is the filament.', skill: 'ec-parts' }),
      short('', 'Name the two ends of an electric cell to which wires are connected.', 'terminals|terminal|the terminals', { hint: 'One is marked + and the other −.', explain: 'The two ends of a cell are its terminals: positive and negative.', skill: 'ec-parts' })),
    withSimilar(
      mcq('wc-3', 'A bulb in a circuit does not glow although the switch is on, the wires are tight and the cell is new. What is the most likely reason?',
        ['The bulb is fused (its filament is broken)', 'The switch is closed', 'The wires are made of copper', 'The cell has two terminals'], 'The bulb is fused (its filament is broken)',
        { hint: 'Where could there be a hidden gap in the path?', explain: 'A broken filament is a gap in the path, so the circuit is open and the bulb cannot glow.', skill: 'ec-closed' }),
      mcq('', 'A torch has a good bulb and tight connections, but it does not light when switched on. What is the most likely reason?',
        ['The cells are used up', 'The switch is closed', 'The bulb has a filament', 'The wires are made of metal'], 'The cells are used up',
        { hint: 'What is the source of electricity in the torch?', explain: 'If the cells are used up, they cannot push current round the circuit, so the bulb does not light.', skill: 'ec-closed' })),
    withSimilar(
      numeric('wc-4', 'One torch needs 2 cells. How many cells are needed for 6 such torches?', '12', { hint: 'Multiply.', explain: '6 × 2 = 12 cells.', skill: 'ec-parts' }),
      numeric('', 'One toy car needs 3 cells. How many cells are needed for 5 such toy cars?', '15', { hint: 'Multiply.', explain: '5 × 3 = 15 cells.', skill: 'ec-parts' })),

    withSimilar(
      stepsQ('wx-1', 'For a circuit project, a cell costs ₹15 and a bulb costs ₹10. Find the cost of 2 cells and 1 bulb. Show your steps.', '₹40',
        [['Cost of 2 cells', 1, '2 × 15 = 30'], ['Total cost with the bulb', 1, '30 + 10 = 40']], { hint: 'Find the cost of the cells first, then add the bulb.', explain: '2 × 15 = 30, and 30 + 10 = 40. The parts cost ₹40.', skill: 'ec-parts' }),
      stepsQ('', 'For a circuit project, a cell costs ₹12 and a bulb costs ₹8. Find the cost of 3 cells and 1 bulb. Show your steps.', '₹44',
        [['Cost of 3 cells', 1, '3 × 12 = 36'], ['Total cost with the bulb', 1, '36 + 8 = 44']], { hint: 'Find the cost of the cells first, then add the bulb.', explain: '3 × 12 = 36, and 36 + 8 = 44. The parts cost ₹44.', skill: 'ec-parts' })),
    withSimilar(
      mcq('wx-2', 'Ravi puts a pencil lead (graphite) across the gap in a tester circuit and the bulb glows. What does this show?',
        ['Graphite is a conductor, even though it is not a metal', 'Graphite is an insulator', 'Only metals can conduct electricity', 'The bulb is fused'], 'Graphite is a conductor, even though it is not a metal',
        { hint: 'The bulb glows only if current passes through the object.', explain: 'The bulb glows, so current passes through graphite. Graphite is a conductor although it is not a metal.', skill: 'ec-conduct' }),
      mcq('', 'Sana puts a dry wooden stick across the gap in a tester circuit and the bulb does not glow. What does this show?',
        ['Dry wood is an insulator', 'Dry wood is a conductor', 'The cell has no terminals', 'Wood is a metal'], 'Dry wood is an insulator',
        { hint: 'The bulb glows only if current passes through the object.', explain: 'No glow means no current passes through the stick. Dry wood is an insulator.', skill: 'ec-conduct' })),
    withSimilar(
      short('wx-3', 'From which terminal of the cell do we say the current leaves to flow through the circuit?', 'positive|positive terminal|the positive terminal|+', { hint: 'It is marked with a plus sign.', explain: 'By convention the current leaves from the positive (+) terminal.', skill: 'ec-closed' }),
      short('', 'To which terminal of the cell do we say the current returns after flowing through the circuit?', 'negative|negative terminal|the negative terminal|-', { hint: 'It is marked with a minus sign.', explain: 'By convention the current returns to the negative (−) terminal.', skill: 'ec-closed' })),
    withSimilar(
      mcq('wx-4', 'Two bulbs are joined one after the other in a single loop with a cell. One bulb fuses. What happens to the other bulb?',
        ['It goes off, because the loop is broken', 'It glows more brightly', 'It keeps glowing as before', 'It fuses too'], 'It goes off, because the loop is broken',
        { hint: 'A fused bulb is a gap. What does a gap do to the whole loop?', explain: 'The fused bulb leaves a gap in the only path. The circuit is open, so no current flows and the other bulb goes off.', skill: 'ec-closed' }),
      mcq('', 'In a single-loop circuit, one wire comes loose from the cell. What happens to the bulb?',
        ['It goes off, because the loop is broken', 'It glows more brightly', 'It keeps glowing as before', 'It glows dimly'], 'It goes off, because the loop is broken',
        { hint: 'A loose wire is a gap in the path.', explain: 'The loose wire leaves a gap. The circuit is open, so no current flows and the bulb goes off.', skill: 'ec-closed' })),
  ]),

  recap: { points: RECAP },
  dinner: [
    'Open a torch together and find the cells, the bulb and the switch. Ask: what does the switch do?',
    'Ask: why are wires made of copper inside but covered with plastic outside?',
    'Ask: what happens to the bulb if there is a gap anywhere in the circuit?',
  ],
};
