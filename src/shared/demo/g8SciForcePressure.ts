// Grade 8 Science — Force and pressure.
import type { LessonScript } from '../types.ts';
import { alt, arrow, byId, circle, highlight, math, mcq, numeric, page, poll, say, seg, shape, short, steps, stepsQ, syllabus, table, text, underline, withSimilar } from './build.ts';

const TOPIC = 'Force and pressure';
const RECAP = [
  'A force is a push or a pull, measured in newtons (N)',
  'Pressure = force ÷ area',
  'Unit of pressure: N/m², called the pascal (Pa)',
  'Smaller area → more pressure (knife edge, nail tip, needle)',
  'Larger area → less pressure (camel feet, broad straps, wide tyres)',
];

export const g8SciForcePressure: LessonScript = {
  v: 1, title: TOPIC, board: 'CBSE', grade: 8, subject: 'Science', language: 'en',
  skills: [
    { id: 'fp-force', name: 'Describe a force as a push or a pull with a size (in newtons) and a direction' },
    { id: 'fp-pressure', name: 'Calculate pressure as force ÷ area, with the correct unit' },
    { id: 'fp-area', name: 'Explain how changing the area changes the pressure in everyday life' },
  ],
  segments: [
    seg('hook', 'hook', 'The knife and the camel', say(
      page('The knife and the camel'),
      'Good morning, class! Two puzzles today. Puzzle one: in the kitchen, a sharp knife slices a tomato with a gentle push, but a blunt knife squashes it even when you push harder. Same hand, same tomato. Why?',
      text('Puzzle 1: a sharp knife cuts, a blunt knife squashes', [100, 160]),
      shape('polygon', [[1180, 290], [1280, 290], [1230, 430]], { fill: 'grey', label: 'sharp' }), shape('rect', [[1360, 290], [1480, 430]], { fill: 'grey', label: 'blunt' }),
      'Puzzle two: in the Thar desert, a heavy camel walks easily over soft sand, yet a person in pointed heels would sink in at once.',
      text('Puzzle 2: a heavy camel walks on sand, pointed heels sink', [100, 250]),
      'The heavier one sinks less! How can that be?',
      text('The heavier one sinks LESS?', [100, 370], { size: 56, colour: 'red', id: 'odd' }),
      'Both puzzles have the same answer, and it is not just about force. It is about how the force is spread out. That idea is called pressure.',
      text('One answer for both: PRESSURE', [100, 520], { size: 64, colour: 'blue', id: 'answer' }), circle('answer', 'orange'),
    )),

    seg('prior', 'prior', 'Do you remember?', say(
      page('Do you remember?'),
      'Before we talk about pressure, let us check one word you have met in earlier classes: force.',
      text('Warm-up: what is a force?', [420, 120]),
      'You use forces all day long: when you open a door, lift your bag, kick a ball or squeeze a tube of toothpaste. So, in simple words, what is a force?',
      poll('q-prior', [420, 200]),
      'Four choices are on the board. Tap the best one on your tablet. This is only a warm-up, so answer honestly and quickly.',
    ), { question: 'q-prior' }),

    seg('step-force', 'step', 'Force: a push or a pull', say(
      page('Force: a push or a pull'),
      'A force is a push or a pull.',
      text('Force = a push or a pull', [820, 160], { size: 52, colour: 'blue', id: 'def' }),
      'When you kick a football, you push it. When you open a drawer, you pull it.',
      shape('rect', [[300, 240], [460, 360]], { fill: 'blue', label: 'box' }), arrow([110, 300], [300, 300], { label: 'push', colour: 'red' }),
      shape('rect', [[300, 450], [460, 570]], { fill: 'blue', label: 'box' }), arrow([460, 510], [680, 510], { label: 'pull', colour: 'green' }),
      'A force has a size, which we measure in newtons, written capital N.',
      text('Unit of force: newton (N)', [820, 260]),
      'To get a feel for it, the weight of a small apple, about a hundred grams, is roughly one newton.',
      text('1 N ≈ weight of a small apple (100 g)', [820, 340]),
      'A force also has a direction, so we draw it as an arrow: the longer the arrow, the bigger the force.',
      text('Arrow: direction and size of the force', [820, 420]),
      'Your own weight is a force too. It is the pull of the Earth on you, and it pushes down on the floor.',
      text('Weight = pull of the Earth, acting downwards', [820, 500], { width: 700, colour: 'red' }), arrow([580, 620], [580, 780], { label: 'weight', colour: 'red' }),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 8 Science — Force and pressure'),
      alt: [
        alt('analogy', say(
          page('Forces in a cricket match'),
          'Think of a cricket match. The bowler pushes the ball forward with his hand: a force. The batter hits it with the bat, and the ball changes direction: another force. A fielder catches it and stops it: a force again.',
          table([['In the match', 'What the force does'], ['Bowler bowls', 'starts the ball moving'], ['Batter hits', 'changes its direction'], ['Fielder catches', 'stops the ball'], ['Ball falls back', 'pull of the Earth (gravity)']], [100, 180], { id: 'match', colWidth: 440 }),
          'And when the ball flies up for a six, something pulls it back down: the pull of the Earth, which we call gravity.',
          'So forces can start a thing moving, stop it, speed it up, slow it down, or change its direction.',
          'Every one of these forces has a size, measured in newtons, and a direction, which we show with an arrow.',
          text('Every force has a size (newtons) and a direction (arrow)', [100, 580], { colour: 'blue' }),
        )),
        alt('diagram', say(
          page('Drawing forces as arrows'),
          'Let us draw forces. Here is a trolley in a supermarket. I push it gently to the right with a force of ten newtons; I draw a short arrow pointing right.',
          shape('rect', [[600, 200], [760, 300]], { fill: 'blue', label: 'trolley' }), arrow([500, 250], [600, 250], { label: '10 N', colour: 'blue' }),
          'Now I push harder, with thirty newtons; the arrow is three times as long.',
          shape('rect', [[600, 400], [760, 500]], { fill: 'blue', label: 'trolley' }), arrow([300, 450], [600, 450], { label: '30 N', colour: 'red' }),
          'If my friend pulls the trolley towards the left, the arrow points left.',
          shape('rect', [[600, 600], [760, 700]], { fill: 'blue', label: 'trolley' }), arrow([600, 650], [400, 650], { label: 'pull 20 N', colour: 'green' }),
          'So an arrow tells us two things at once: its direction shows which way the force acts, and its length shows how big the force is.',
          text('Direction of arrow = direction of force', [860, 220]), text('Length of arrow = size of force', [860, 420]),
          'Remember the unit: newton, with the symbol capital N, named after Isaac Newton.',
          text('Unit: newton (N)', [860, 620], { colour: 'blue' }),
        )),
      ],
      translations: {
        hi: 'बल का मतलब है धक्का या खिंचाव। जब तुम फ़ुटबॉल को किक मारते हो, तो उसे धकेलते हो। जब दराज़ खोलते हो, तो उसे खींचते हो। बल को न्यूटन में नापते हैं, जिसे N लिखते हैं। लगभग सौ ग्राम के एक छोटे सेब का भार करीब एक न्यूटन होता है। बल की एक दिशा भी होती है, इसलिए हम उसे तीर से दिखाते हैं। तुम्हारा भार भी एक बल है, जो नीचे की ओर लगता है।',
        te: 'బలం అంటే నెట్టడం లేదా లాగడం. ఫుట్‌బాల్‌ను తన్నినప్పుడు దాన్ని నెడతాం. సొరుగు తెరిచినప్పుడు దాన్ని లాగుతాం. బలాన్ని న్యూటన్లలో కొలుస్తారు, దాన్ని N అని రాస్తారు. సుమారు వంద గ్రాముల చిన్న ఆపిల్ బరువు దాదాపు ఒక న్యూటన్. బలానికి దిశ కూడా ఉంటుంది, అందుకే దాన్ని బాణం గుర్తుతో చూపిస్తాం. మీ బరువు కూడా ఒక బలమే; అది కిందికి పనిచేస్తుంది.',
      },
    }),

    seg('step-pressure', 'step', 'Pressure = force ÷ area', say(
      page('Pressure = force ÷ area'),
      'Now, the key idea. Pressure tells us how concentrated a force is: how much force acts on each unit of area. The formula is pressure equals force divided by area.',
      math('P = \\frac{F}{A}', [100, 150], { size: 90, colour: 'blue', id: 'formula' }), text('Pressure = Force ÷ Area', [380, 180], { size: 52, colour: 'blue' }),
      'Force is in newtons and area is in square metres, so pressure is in newtons per square metre. This unit has its own name, the pascal.',
      text('Unit: N/m² = pascal (Pa)', [380, 280]),
      'Try it: a force of two hundred newtons presses on an area of two square metres. Two hundred divided by two is one hundred pascals.',
      shape('rect', [[1050, 440], [1450, 520]], { fill: 'blue', label: '2 m²' }), arrow([1250, 350], [1250, 440], { label: '200 N', colour: 'red' }),
      steps([['P = \\frac{200\\ \\text{N}}{2\\ \\text{m}^2} = 100\\ \\text{Pa}', 'large area']], [100, 420], { size: 44 }),
      'Now press the same force on only half a square metre: two hundred divided by half is four hundred pascals.',
      shape('rect', [[1200, 660], [1300, 720]], { fill: 'orange', label: '0.5 m²' }), arrow([1250, 570], [1250, 660], { label: '200 N', colour: 'red' }),
      steps([['P = \\frac{200\\ \\text{N}}{0.5\\ \\text{m}^2} = 400\\ \\text{Pa}', 'small area']], [100, 560], { size: 44 }),
      'Same force, smaller area, bigger pressure.',
      text('Same force, smaller area → bigger pressure', [100, 730], { size: 50, colour: 'red', id: 'key' }), highlight('key', 'orange'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 8 Science — Force and pressure'),
      alt: [
        alt('local', say(
          page('The school bag strap'),
          'Every one of you carries a school bag, so you already know pressure. Imagine the bag weighs fifty newtons.',
          text('Same weight: 50 N', [760, 210], { colour: 'blue' }),
          'If the straps were thin strings, all fifty newtons would press on a tiny strip of your shoulder, and it would hurt badly.',
          shape('rect', [[160, 240], [190, 500]], { fill: 'red', colour: 'red' }), text('thin strap', [110, 520], { size: 40 }),
          text('Thin strap: small area → big pressure', [760, 290], { size: 40, colour: 'red' }),
          'With broad, padded straps, the same fifty newtons are spread over a much bigger area, and the bag feels comfortable.',
          shape('rect', [[450, 240], [610, 500]], { fill: 'green', colour: 'green' }), text('broad strap', [450, 520], { size: 40 }),
          text('Broad strap: large area → small pressure', [760, 360], { size: 40, colour: 'green' }),
          'The weight did not change at all. Only the area changed. Pressure equals force divided by area: when the area is larger, the pressure is smaller.',
          math('P = \\frac{F}{A}', [760, 450], { size: 70 }),
          'That is why good school bags have broad straps.',
          text('Larger area → smaller pressure', [110, 660], { size: 52, colour: 'blue' }),
        )),
        alt('example', say(
          page('Shoes and stilts'),
          'Let us calculate with two friends standing on wet ground. Each weighs five hundred newtons.',
          table([['', 'Force (N)', 'Area (m²)', 'Pressure (Pa)'], ['Arun (shoes)', '500', '0.05', '10 000'], ['Bina (stilts)', '500', '0.005', '100 000']], [100, 180], { id: 'friends', colWidth: 300 }),
          'Arun stands in flat sports shoes that touch the ground over an area of point zero five square metres. His pressure is five hundred divided by point zero five, which is ten thousand pascals.',
          steps([['P = \\frac{500}{0.05} = 10\\,000\\ \\text{Pa}', 'Arun']], [100, 420], { size: 44 }),
          'Bina stands on stilts whose ends have an area of only point zero zero five square metres. Her pressure is five hundred divided by point zero zero five, which is one hundred thousand pascals: ten times more!',
          steps([['P = \\frac{500}{0.005} = 100\\,000\\ \\text{Pa}', 'Bina: 10 times more']], [100, 540], { size: 44, colour: 'red' }),
          'That is why the stilts sink into the mud, though both friends weigh exactly the same.',
          text('Same weight, one-tenth of the area → ten times the pressure', [100, 690], { colour: 'blue' }),
        )),
      ],
      translations: {
        hi: 'दाब बताता है कि बल कितने क्षेत्रफल पर फैला हुआ है। सूत्र है: दाब बराबर बल भाग क्षेत्रफल। बल को न्यूटन में और क्षेत्रफल को वर्ग मीटर में नापते हैं, इसलिए दाब का मात्रक न्यूटन प्रति वर्ग मीटर है, जिसे पास्कल कहते हैं। अगर 200 न्यूटन का बल 2 वर्ग मीटर पर लगे, तो दाब 100 पास्कल होगा। वही बल आधे वर्ग मीटर पर लगे, तो दाब 400 पास्कल होगा। क्षेत्रफल कम, तो दाब ज़्यादा।',
        te: 'బలం ఎంత వైశాల్యం మీద పరుచుకుని ఉందో పీడనం చెబుతుంది. సూత్రం: పీడనం = బలం ÷ వైశాల్యం. బలాన్ని న్యూటన్లలో, వైశాల్యాన్ని చదరపు మీటర్లలో కొలుస్తాం. కాబట్టి పీడనం ప్రమాణం న్యూటన్ పర్ చదరపు మీటరు; దీన్నే పాస్కల్ అంటారు. 200 న్యూటన్ల బలం 2 చదరపు మీటర్ల మీద పనిచేస్తే పీడనం 100 పాస్కల్‌లు. అదే బలం అర చదరపు మీటరు మీద పనిచేస్తే పీడనం 400 పాస్కల్‌లు. వైశాల్యం తగ్గితే పీడనం పెరుగుతుంది.',
      },
    }),

    seg('step-area', 'step', 'Changing the area changes the pressure', say(
      page('Changing the area changes the pressure'),
      'Now we can solve both puzzles. The edge of a sharp knife is extremely thin, so its area is tiny. Your gentle push, divided by that tiny area, gives a very large pressure, enough to cut.',
      shape('polygon', [[200, 190], [320, 190], [260, 340]], { fill: 'grey' }), arrow([260, 120], [260, 190], { label: 'push', colour: 'red' }),
      text('tiny area → large pressure', [120, 360], { size: 40, colour: 'red' }),
      'A blunt edge is wider, so the same push gives less pressure, and the tomato only gets squashed.',
      'The camel is the opposite story. Its feet are broad and flat. Its large weight is spread over a large area, so the pressure on the sand is small, and it does not sink.',
      shape('rect', [[800, 300], [1100, 340]], { fill: 'orange', label: 'broad foot' }), arrow([950, 200], [950, 300], { label: 'weight', colour: 'red' }),
      text('large area → small pressure', [760, 360], { size: 40, colour: 'green' }),
      'To increase pressure, make the area smaller. To decrease pressure, make the area larger.',
      table([['We want', 'So we make', 'Examples'], ['MORE pressure', 'the area smaller', 'knife edge, nail tip, needle'], ['LESS pressure', 'the area larger', 'camel feet, bag straps, wide tyres']], [80, 470], { id: 'uses', colWidth: 480 }),
      text('Smaller area → more pressure.   Larger area → less pressure.', [80, 720], { size: 48, colour: 'blue', id: 'rule' }), underline('rule', 'orange'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Class 8 Science — Force and pressure'),
      alt: [
        alt('local', say(
          page('The porter and the coil of cloth'),
          'At the railway station or the vegetable market, watch how porters carry heavy loads on their heads. Before lifting the load, a porter places a round coil of cloth on his head. Why?',
          shape('circle', [[300, 500], [390, 500]]), shape('ellipse', [[300, 385], [400, 410]], { fill: 'orange', colour: 'orange' }), shape('rect', [[200, 240], [400, 360]], { fill: 'grey', label: '400 N' }),
          'The load may weigh four hundred newtons. Without the cloth, a hard edge of the box would press on a small patch of his head: small area, large pressure, and pain.',
          text('No cloth: small area → large pressure (pain)', [560, 220], { size: 40, colour: 'red' }),
          'The coil of cloth spreads the same weight over a much larger area of the head, so the pressure becomes small.',
          text('Coil of cloth: larger area → small pressure', [560, 300], { size: 40, colour: 'green' }),
          'The load is just as heavy, but it hurts far less.',
          text('The load is the same: 400 N', [560, 380], { size: 40 }),
          'Larger area, smaller pressure: the porter knows his physics!',
          text('Larger area → smaller pressure', [560, 520], { size: 56, colour: 'blue' }),
        )),
        alt('example', say(
          page('The drawing pin'),
          'Let us try it with something on your desk: a drawing pin. Hold the pin between your thumb and the notice board, and push.',
          shape('rect', [[300, 300], [320, 460]], { fill: 'blue', colour: 'blue' }), shape('polygon', [[320, 372], [320, 388], [600, 380]], { fill: 'grey' }), shape('rect', [[600, 240], [640, 520]], { fill: 'grey', label: '' }),
          arrow([140, 380], [300, 380], { label: 'push', colour: 'red' }),
          'The flat head presses on your thumb; the sharp point presses on the board. The force is the same at both ends.',
          text('Same force at both ends', [760, 280], { colour: 'blue' }),
          'But the head is wide, so the pressure on your thumb is small and it does not hurt.',
          text('Wide head: small pressure on the thumb', [120, 560], { colour: 'green' }),
          'The point is tiny, so the pressure on the board is huge, and the pin goes in.',
          text('Tiny point: huge pressure on the board', [120, 640], { colour: 'red' }),
          'Now imagine holding it the wrong way round! One push, two very different pressures, all because of area.',
          math('P = \\frac{F}{A}', [760, 380], { size: 70 }),
        )),
      ],
      translations: {
        hi: 'अब दोनों पहेलियाँ सुलझ गईं। तेज़ चाकू की धार बहुत पतली होती है, यानी उसका क्षेत्रफल बहुत कम होता है। हल्का सा बल भी इतने कम क्षेत्रफल पर बहुत ज़्यादा दाब बनाता है, इसलिए चाकू आसानी से काटता है। ऊँट के पैर चौड़े होते हैं। उसका भार बड़े क्षेत्रफल पर फैल जाता है, इसलिए रेत पर दाब कम पड़ता है और वह धँसता नहीं। दाब बढ़ाना हो तो क्षेत्रफल घटाओ, दाब घटाना हो तो क्षेत्रफल बढ़ाओ।',
        te: 'ఇప్పుడు రెండు చిక్కుప్రశ్నలకూ జవాబు దొరికింది. పదునైన కత్తి అంచు చాలా సన్నగా ఉంటుంది, అంటే దాని వైశాల్యం చాలా తక్కువ. కొద్ది బలం ప్రయోగించినా అంత తక్కువ వైశాల్యం మీద పీడనం చాలా ఎక్కువ అవుతుంది, అందుకే కత్తి సులభంగా కోస్తుంది. ఒంటె పాదాలు వెడల్పుగా ఉంటాయి. దాని బరువు ఎక్కువ వైశాల్యం మీద పరుచుకుంటుంది, కాబట్టి ఇసుక మీద పీడనం తక్కువగా ఉంటుంది, అది కూరుకుపోదు. పీడనం పెంచాలంటే వైశాల్యం తగ్గించాలి; పీడనం తగ్గించాలంటే వైశాల్యం పెంచాలి.',
      },
    }),

    seg('worked', 'worked', 'Worked example: one brick, two pressures', say(
      page('Worked example: one brick, two pressures'),
      'A brick weighs thirty newtons. Its faces measure twenty centimetres by ten centimetres by five centimetres. Find the pressure on the table when it lies flat, and when it stands on its smallest end.',
      text('Brick: weight 30 N, size 20 cm × 10 cm × 5 cm. Pressure lying flat? Standing on end?', [80, 125], { size: 38 }),
      'Lying flat, the area is point two metres times point one metre, which is point zero two square metres. Pressure is thirty divided by point zero two: fifteen hundred pascals.',
      text('Lying flat', [80, 195], { colour: 'blue' }), shape('rect', [[1100, 330], [1400, 400]], { fill: 'orange', label: 'flat' }),
      steps([['A = 0.2 \\times 0.1 = 0.02\\ \\text{m}^2', 'area in m²'], ['P = \\frac{30}{0.02} = 1500\\ \\text{Pa}', 'P = F ÷ A']], [80, 255], { size: 40 }),
      'Standing on end, the area is point one times point zero five, which is point zero zero five square metres. Pressure is thirty divided by point zero zero five: six thousand pascals.',
      text('Standing on end', [80, 450], { colour: 'red' }), shape('rect', [[1215, 500], [1285, 700]], { fill: 'orange' }),
      steps([['A = 0.1 \\times 0.05 = 0.005\\ \\text{m}^2', 'area in m²'], ['P = \\frac{30}{0.005} = 6000\\ \\text{Pa}', 'P = F ÷ A']], [80, 510], { size: 40, id: 'end' }),
      'Same brick, four times the pressure.',
      text('Same brick: 1/4 of the area → 4 times the pressure', [80, 730], { size: 48, colour: 'green', id: 'four' }), underline('four', 'green'),
    )),

    seg('you-try', 'you_try', 'Your turn', say(
      page('Your turn'),
      'Your turn to calculate. Write the formula in your notebook first: pressure equals force divided by area.',
      math('P = \\frac{F}{A}', [140, 300], { size: 80, colour: 'blue' }),
      'Here is the problem. A force of one hundred newtons acts on an area of two square metres. What is the pressure, in pascals?',
      poll('q-try', [420, 200]),
      'Put the numbers in place of the letters, divide carefully, and type only the number on your tablet. The unit, pascal, is already written for you in the question.',
    ), { question: 'q-try' }),

    seg('check', 'check', 'Quick check', say(
      page('Quick check'),
      'Quick check, and this one needs thinking, not calculating.',
      text('Same force, half the area', [420, 120], { colour: 'blue' }),
      'Suppose a certain force presses on a certain area. Now I keep the force exactly the same, but I make it act on only half of that area. What happens to the pressure?',
      poll('q-check', [420, 200]),
      'Think of the knife edge and the school bag strap, or try it with easy numbers in your head. Tap your answer on the tablet.',
    ), { question: 'q-check' }),

    seg('recap', 'recap', 'Recap', say(
      { type: 'recap.build', id: 'recap', points: RECAP },
      'Let us press today into five points. One: a force is a push or a pull, and we measure it in newtons. Two: pressure equals force divided by area. Three: the unit of pressure is the newton per square metre, which we call the pascal. Four: a smaller area gives more pressure; that is why knives, nails and needles are sharp. Five: a larger area gives less pressure; that is why camels have broad feet, bags have broad straps and tractors have wide tyres. Both puzzles solved!',
    )),

    seg('exit-1', 'exit', 'Exit question 1', say(
      page('Exit question 1'),
      'Three exit questions before we stop. Work by yourself, please, so that I can see clearly what to revise with each of you.',
      text('Exit ticket: 3 questions', [420, 120], { colour: 'blue' }),
      'Question one is about units. Force is measured in newtons and area in square metres. What is the SI unit of pressure?',
      poll('q-exit1', [420, 200]),
      'Remember, it is another name for newton per square metre. Tap your answer on the tablet.',
    ), { question: 'q-exit1' }),

    seg('exit-2', 'exit', 'Exit question 2', say(
      page('Exit question 2'),
      'Question two is a calculation, so use your notebook.',
      math('P = \\frac{F}{A}', [140, 300], { size: 80, colour: 'blue' }),
      'A force of six hundred newtons acts on an area of three square metres. Find the pressure in pascals.',
      poll('q-exit2', [420, 200]),
      'Write the formula, put in the two numbers, and divide. Check that you are dividing the force by the area and not the other way round. Then type only the number and press submit.',
    ), { question: 'q-exit2' }),

    seg('exit-3', 'exit', 'Exit question 3', say(
      page('Exit question 3'),
      'Last question, and it takes us back to the desert where we started.',
      text('Back to the camel', [420, 120], { colour: 'blue' }),
      'A camel is a heavy animal, yet it walks easily on soft sand without sinking. Why?',
      poll('q-exit3', [420, 200]),
      'Read the four explanations carefully. Only one of them uses the idea of force, area and pressure correctly. Choose it, submit, and then you may close your tablets. Thank you for a great class!',
    ), { question: 'q-exit3' }),
  ],

  questions: byId([
    mcq('q-prior', 'In simple words, a force is', ['a push or a pull', 'a kind of energy stored in food', 'the amount of matter in an object', 'the space an object takes up'], 'a push or a pull',
      { hint: 'Think of opening a door or kicking a ball.', explain: 'A force is a push or a pull on an object.', skill: 'fp-force' }),
    numeric('q-try', 'A force of 100 N acts on an area of 2 m². What is the pressure in pascals (Pa)?', '50',
      { hint: 'Pressure = force ÷ area.', explain: 'P = 100 N ÷ 2 m² = 50 Pa.', skill: 'fp-pressure' }),
    mcq('q-check', 'The same force acts on half the area. The pressure', ['doubles', 'halves', 'stays the same', 'becomes zero'], 'doubles',
      { hint: 'Try numbers: 100 N on 2 m², then 100 N on 1 m².', explain: 'Pressure = force ÷ area. Halving the area doubles the pressure (100 ÷ 2 = 50 Pa, 100 ÷ 1 = 100 Pa).', skill: 'fp-area' }),
    mcq('q-exit1', 'The SI unit of pressure is the', ['pascal (Pa)', 'newton (N)', 'square metre (m²)', 'kilogram (kg)'], 'pascal (Pa)',
      { hint: 'It is another name for N/m².', explain: 'Pressure is measured in newtons per square metre, called the pascal (Pa).', skill: 'fp-pressure' }),
    numeric('q-exit2', 'A force of 600 N acts on an area of 3 m². Find the pressure in pascals (Pa).', '200',
      { hint: 'Divide the force by the area.', explain: 'P = 600 N ÷ 3 m² = 200 Pa.', skill: 'fp-pressure' }),
    mcq('q-exit3', 'Why can a heavy camel walk easily on soft sand?',
      ['Its broad feet spread its weight over a large area, so the pressure is small', 'Its broad feet make it weigh less', 'Its broad feet increase the pressure on the sand', 'Sand cannot be pressed down'], 'Its broad feet spread its weight over a large area, so the pressure is small',
      { hint: 'Larger area → ? pressure.', explain: 'The weight (force) is the same, but broad feet give a large area, so pressure = force ÷ area is small and the camel does not sink.', skill: 'fp-area' }),
  ]),

  worksheets: { support: ['ws-1', 'ws-2', 'ws-3', 'ws-4'], core: ['wc-1', 'wc-2', 'wc-3', 'wc-4'], stretch: ['wx-1', 'wx-2', 'wx-3', 'wx-4'] },
  worksheetQuestions: byId([
    withSimilar(
      mcq('ws-1', 'Pressure is calculated as', ['force ÷ area', 'force × area', 'area ÷ force', 'force + area'], 'force ÷ area', { hint: 'How much force acts on each unit of area?', explain: 'Pressure = force ÷ area.', skill: 'fp-pressure' }),
      mcq('', 'Which formula is correct?', ['Pressure = Force ÷ Area', 'Pressure = Area ÷ Force', 'Pressure = Force × Area', 'Pressure = Force − Area'], 'Pressure = Force ÷ Area', { hint: 'How much force acts on each unit of area?', explain: 'Pressure = force ÷ area.', skill: 'fp-pressure' })),
    withSimilar(
      numeric('ws-2', 'A force of 50 N acts on an area of 5 m². Find the pressure in Pa.', '10', { hint: 'Divide the force by the area.', explain: 'P = 50 ÷ 5 = 10 Pa.', skill: 'fp-pressure' }),
      numeric('', 'A force of 80 N acts on an area of 4 m². Find the pressure in Pa.', '20', { hint: 'Divide the force by the area.', explain: 'P = 80 ÷ 4 = 20 Pa.', skill: 'fp-pressure' })),
    withSimilar(
      short('ws-3', 'Name the SI unit of pressure.', 'pascal|Pa|pascals', { hint: 'It is the same as N/m².', explain: 'The SI unit of pressure is the pascal (Pa).', skill: 'fp-pressure' }),
      short('', 'Name the SI unit of force.', 'newton|N|newtons', { hint: 'It is named after Isaac Newton.', explain: 'The SI unit of force is the newton (N).', skill: 'fp-force' })),
    withSimilar(
      mcq('ws-4', 'The same person stands on soft mud. In which case will they sink the deepest?', ['Wearing pointed heels', 'Wearing flat sports shoes', 'Standing on a broad wooden plank', 'It makes no difference'], 'Wearing pointed heels', { hint: 'Smallest area → largest pressure.', explain: 'Pointed heels have the smallest area, so the same weight gives the largest pressure.', skill: 'fp-area' }),
      mcq('', 'A nail is hit with the same force each time. Which end goes into wood more easily?', ['The pointed end', 'The flat head', 'Both equally', 'Neither end'], 'The pointed end', { hint: 'Smallest area → largest pressure.', explain: 'The pointed end has a tiny area, so the same force gives a very large pressure.', skill: 'fp-area' })),

    withSimilar(
      stepsQ('wc-1', 'A box weighing 400 N rests on the floor. Its base is 2 m long and 0.5 m wide. Find the pressure on the floor. Show your steps.', '400 Pa',
        [['Area of the base', 1, '2 × 0.5 = 1'], ['Pressure = force ÷ area', 1, '400 ÷ 1 = 400'], ['Answer with the unit', 1, '400 Pa']], { hint: 'Find the area of the base first (length × width).', explain: 'Area = 2 × 0.5 = 1 m². P = 400 ÷ 1 = 400 Pa.', skill: 'fp-pressure' }),
      stepsQ('', 'A crate weighing 600 N rests on the floor. Its base is 3 m long and 0.5 m wide. Find the pressure on the floor. Show your steps.', '400 Pa',
        [['Area of the base', 1, '3 × 0.5 = 1.5'], ['Pressure = force ÷ area', 1, '600 ÷ 1.5 = 400'], ['Answer with the unit', 1, '400 Pa']], { hint: 'Find the area of the base first (length × width).', explain: 'Area = 3 × 0.5 = 1.5 m². P = 600 ÷ 1.5 = 400 Pa.', skill: 'fp-pressure' })),
    withSimilar(
      numeric('wc-2', 'A force of 240 N acts on an area of 0.5 m². Find the pressure in Pa.', '480', { hint: 'Dividing by 0.5 is the same as multiplying by 2.', explain: 'P = 240 ÷ 0.5 = 480 Pa.', skill: 'fp-pressure' }),
      numeric('', 'A force of 90 N acts on an area of 0.3 m². Find the pressure in Pa.', '300', { hint: 'Divide the force by the area.', explain: 'P = 90 ÷ 0.3 = 300 Pa.', skill: 'fp-pressure' })),
    withSimilar(
      mcq('wc-3', 'Why are the tyres of a tractor made very wide?',
        ['To spread its weight over a large area and reduce the pressure on soft soil', 'To increase the pressure on the soil', 'To make the tractor heavier', 'To make the tractor go faster'], 'To spread its weight over a large area and reduce the pressure on soft soil',
        { hint: 'Larger area → smaller pressure.', explain: 'Wide tyres give a large area, so the pressure on the soft soil is small and the tractor does not sink.', skill: 'fp-area' }),
      mcq('', 'Why do school bags have broad straps?',
        ['To spread the weight over a larger area and reduce the pressure on the shoulders', 'To increase the pressure on the shoulders', 'To make the bag heavier', 'To make the bag look bigger'], 'To spread the weight over a larger area and reduce the pressure on the shoulders',
        { hint: 'Larger area → smaller pressure.', explain: 'Broad straps give a larger area, so the pressure on the shoulders is smaller.', skill: 'fp-area' })),
    withSimilar(
      mcq('wc-4', 'The force on a surface is doubled while the area stays the same. The pressure', ['doubles', 'halves', 'stays the same', 'becomes four times'], 'doubles', { hint: 'Pressure = force ÷ area. Double the top number.', explain: 'With the same area, doubling the force doubles the pressure.', skill: 'fp-pressure' }),
      mcq('', 'The area is doubled while the force stays the same. The pressure', ['halves', 'doubles', 'stays the same', 'becomes zero'], 'halves', { hint: 'Pressure = force ÷ area. Double the bottom number.', explain: 'With the same force, doubling the area halves the pressure.', skill: 'fp-pressure' })),

    withSimilar(
      stepsQ('wx-1', 'A brick weighing 40 N stands on a face that measures 0.1 m by 0.05 m. Find the pressure it exerts. Show your steps.', '8000 Pa',
        [['Area of the face', 1, '0.1 × 0.05 = 0.005'], ['Pressure = force ÷ area', 1, '40 ÷ 0.005 = 8000'], ['Answer with the unit', 1, '8000 Pa']], { hint: 'Area first: 0.1 × 0.05.', explain: 'Area = 0.005 m². P = 40 ÷ 0.005 = 8000 Pa.', skill: 'fp-pressure' }),
      stepsQ('', 'A block weighing 20 N stands on a face that measures 0.2 m by 0.05 m. Find the pressure it exerts. Show your steps.', '2000 Pa',
        [['Area of the face', 1, '0.2 × 0.05 = 0.01'], ['Pressure = force ÷ area', 1, '20 ÷ 0.01 = 2000'], ['Answer with the unit', 1, '2000 Pa']], { hint: 'Area first: 0.2 × 0.05.', explain: 'Area = 0.01 m². P = 20 ÷ 0.01 = 2000 Pa.', skill: 'fp-pressure' })),
    withSimilar(
      numeric('wx-2', 'A pressure of 500 Pa acts on an area of 4 m². What force, in newtons, is acting?', '2000', { hint: 'Force = pressure × area.', explain: 'F = 500 × 4 = 2000 N.', skill: 'fp-pressure' }),
      numeric('', 'A pressure of 300 Pa acts on an area of 2 m². What force, in newtons, is acting?', '600', { hint: 'Force = pressure × area.', explain: 'F = 300 × 2 = 600 N.', skill: 'fp-pressure' })),
    withSimilar(
      short('wx-3', 'A force of 300 N produces a pressure of 100 Pa. On what area, in m², does it act?', '3|3 m²|3 m2', { hint: 'Area = force ÷ pressure.', explain: 'A = 300 ÷ 100 = 3 m².', skill: 'fp-pressure' }),
      short('', 'A force of 800 N produces a pressure of 200 Pa. On what area, in m², does it act?', '4|4 m²|4 m2', { hint: 'Area = force ÷ pressure.', explain: 'A = 800 ÷ 200 = 4 m².', skill: 'fp-pressure' })),
    withSimilar(
      mcq('wx-4', 'An elephant weighs 40 000 N and its feet cover 0.4 m² in all. A girl weighs 400 N and stands on pointed heels covering 0.0004 m² in all. Who exerts more pressure on the floor?',
        ['The girl: 1 000 000 Pa against 100 000 Pa', 'The elephant: 100 000 Pa against 1 000 Pa', 'Both exert the same pressure', 'They cannot be compared'], 'The girl: 1 000 000 Pa against 100 000 Pa',
        { hint: 'Work out force ÷ area for each.', explain: 'Elephant: 40 000 ÷ 0.4 = 100 000 Pa. Girl: 400 ÷ 0.0004 = 1 000 000 Pa. The tiny area of the heels gives ten times more pressure.', skill: 'fp-area' }),
      mcq('', 'A truck weighs 60 000 N and its tyres touch the road over 0.6 m² in all. A cyclist with cycle weighs 800 N and the tyres touch the road over 0.002 m² in all. Which exerts more pressure on the road?',
        ['The cyclist: 400 000 Pa against 100 000 Pa', 'The truck: 100 000 Pa against 4 000 Pa', 'Both exert the same pressure', 'They cannot be compared'], 'The cyclist: 400 000 Pa against 100 000 Pa',
        { hint: 'Work out force ÷ area for each.', explain: 'Truck: 60 000 ÷ 0.6 = 100 000 Pa. Cyclist: 800 ÷ 0.002 = 400 000 Pa. The tiny contact area gives the larger pressure.', skill: 'fp-area' })),
  ]),

  recap: { points: RECAP },
  dinner: [
    'In the kitchen, ask: why does a sharp knife cut better than a blunt one?',
    'Ask: why do school bags have broad straps, and why do camels have broad feet?',
    'Ask your child to find the pressure when a force of 100 N presses on 2 m² (answer: 50 Pa).',
  ],
};
