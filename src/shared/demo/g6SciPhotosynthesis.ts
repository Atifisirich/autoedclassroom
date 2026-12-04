// Grade 6 Science — Photosynthesis: how plants make food.
import type { BoardCommandInput, LessonScript } from '../types.ts';
import { alt, arrow, byId, circle, diagram, highlight, mcq, numeric, page, poll, say, seg, short, stepsQ, syllabus, table, text, underline, withSimilar } from './build.ts';

const TOPIC = 'Photosynthesis: how plants make food';
const RECAP = [
  'Photosynthesis: green plants make their own food using sunlight',
  'A plant needs sunlight, water, carbon dioxide and chlorophyll',
  'Carbon dioxide + water → glucose (food) + oxygen',
  'It happens in the chloroplasts of leaf cells; gases pass through stomata',
  'No light → no photosynthesis → no new food',
];
const image = (assetId: string, at: [number, number], size: [number, number], caption: string, id?: string): BoardCommandInput => ({ type: 'image.insert', assetId, at, size, caption, ...(id ? { id } : {}) });

export const g6SciPhotosynthesis: LessonScript = {
  v: 1, title: TOPIC, board: 'CBSE', grade: 6, subject: 'Science', language: 'en',
  skills: [
    { id: 'ps-needs', name: 'Name what a plant needs for photosynthesis and where each comes from' },
    { id: 'ps-products', name: 'Describe the process of photosynthesis and its products' },
    { id: 'ps-leaf', name: 'Explain how a leaf is built to make food (chloroplasts, stomata)' },
  ],
  segments: [
    seg('hook', 'hook', 'Where does a tree get its food?', say(
      page('Where does a tree get its food?'),
      'Good morning, scientists! Today you ate idli or paratha for breakfast, and that food is giving you energy right now.',
      text('You: breakfast → energy', [680, 200]),
      'But think about the big neem tree near our school gate.',
      image('leaf', [100, 200], [460, 345], 'Just a green leaf... or a kitchen?'),
      'It has never eaten breakfast in its life, and it has no mouth and no kitchen. Yet it grows taller every year and makes thousands of leaves.',
      text('Tree: no mouth, no kitchen... but it grows!', [680, 290], { width: 800 }),
      'So where does the tree get its food? Does it eat soil?',
      text('Where does its food come from?', [680, 420], { size: 60, colour: 'red', id: 'big-q' }),
      'Hold that thought.',
      underline('big-q', 'orange'),
      'Today we discover the secret kitchen hidden inside every green leaf.',
    )),

    seg('prior', 'prior', 'Do you remember?', say(
      page('Do you remember?'),
      'First, let us wake up what you already know about the parts of a plant.',
      text('Warm-up: parts of a plant', [420, 120]),
      'Every part has its own job. Flowers make seeds, the stem holds the plant up, and so on. Here is my question. Which part of a plant absorbs water from the soil?',
      poll('q-prior', [420, 200]),
      'You have four choices on the board. Tap the one you think is right on your tablet. There are no marks for this one; I only want to see what the class remembers.',
    ), { question: 'q-prior' }),

    seg('step-needs', 'step', 'What a plant needs to make food', say(
      page('What a plant needs to make food'),
      'A plant is a living thing that makes its own food, and the process is called photosynthesis.',
      text('Photosynthesis = making food using light', [100, 590], { size: 52, colour: 'blue', id: 'word' }),
      'Photo means light, and synthesis means putting together.',
      text('photo = light,  synthesis = putting together', [100, 680]),
      'To cook this food, the plant needs four things.',
      table([['The plant needs', 'Where it comes from'], ['Sunlight', 'the Sun (energy)'], ['Water', 'soil, through the roots'], ['Carbon dioxide', 'air, through leaf pores'], ['Chlorophyll', 'green substance in leaves']], [100, 170], { id: 'needs', colWidth: 440 }),
      'One, sunlight, which gives the energy. Two, water, which the roots take in from the soil. Three, carbon dioxide, a gas from the air that enters through tiny pores in the leaf. And four, chlorophyll, the green substance in leaves that catches the sunlight.',
      text('Food is made in the LEAF, not taken from the soil', [1020, 220], { width: 520, colour: 'red', id: 'not-soil' }),
      'So soil gives water and minerals, but the food itself is made in the leaf.',
      highlight('not-soil', 'orange'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Science — Nutrition in plants'),
      alt: [
        alt('analogy', say(
          page('The leaf is a kitchen'),
          'Think of your kitchen at home when Amma makes dal.',
          table([['In the kitchen', 'In the leaf'], ['Ingredients: dal, water', 'Carbon dioxide, water'], ['Gas stove (heat)', 'Sunlight (energy)'], ['The cook', 'Chlorophyll'], ['Hot dal is ready', 'Food is ready']], [100, 190], { id: 'kitchen', colWidth: 480 }),
          'She needs ingredients, such as dal and water. She needs heat from the gas stove. And she needs a cook to put it all together.',
          'A green leaf is the kitchen of the plant. The ingredients are water and carbon dioxide. The stove is the Sun, which supplies the energy. And the cook is chlorophyll, the green substance that catches sunlight and gets the work done.',
          text('Leaf = the kitchen of the plant', [100, 570], { size: 56, colour: 'blue', id: 'k' }),
          'Take away any one of these, and no food is cooked.',
          text('Remove any one → no food', [100, 670], { colour: 'red' }),
        )),
        alt('diagram', say(
          page('Follow the arrows'),
          'Look carefully at this diagram of a plant in sunlight. Follow each arrow with your eyes.',
          diagram('photosynthesis', [60, 140], [820, 660], ['Sunlight', 'Carbon dioxide', 'Water', 'Chlorophyll'], 'plant'),
          'From above, sunlight falls on the leaf: that is the energy.',
          text('1. Sunlight → energy', [940, 200], { colour: 'orange' }),
          'From below, water travels up from the roots, through the stem, and reaches the leaf.',
          text('2. Water → from the roots', [940, 280], { colour: 'blue' }),
          'From the air around, carbon dioxide gas goes into the leaf.',
          text('3. Carbon dioxide → from air', [940, 360]),
          'And inside the leaf is chlorophyll, which gives the leaf its green colour and traps the sunlight.',
          text('4. Chlorophyll → in the leaf', [940, 440], { colour: 'green' }),
          'Three things arrive at the leaf, and chlorophyll is already waiting there. Now the leaf has everything it needs to make food.',
        )),
      ],
      translations: {
        hi: 'पौधे अपना भोजन खुद बनाते हैं। इस क्रिया को प्रकाश संश्लेषण कहते हैं। इसके लिए पौधे को चार चीज़ें चाहिए: सूरज की रोशनी, पानी, कार्बन डाइऑक्साइड गैस और क्लोरोफिल। पानी जड़ें मिट्टी से सोखती हैं। कार्बन डाइऑक्साइड हवा से पत्ती के छोटे-छोटे छिद्रों से अंदर आती है। क्लोरोफिल पत्तियों का हरा पदार्थ है, जो सूरज की रोशनी को पकड़ता है।',
        te: 'మొక్కలు తమ ఆహారాన్ని తామే తయారు చేసుకుంటాయి. ఈ ప్రక్రియను కిరణజన్య సంయోగక్రియ అంటారు. దీనికి మొక్కకు నాలుగు కావాలి: సూర్యకాంతి, నీరు, కార్బన్ డయాక్సైడ్ వాయువు, పత్రహరితం. నీటిని వేర్లు నేల నుంచి పీల్చుకుంటాయి. కార్బన్ డయాక్సైడ్ గాలి నుంచి ఆకులోని చిన్న రంధ్రాల ద్వారా లోపలికి వస్తుంది. పత్రహరితం ఆకుల్లోని ఆకుపచ్చ పదార్థం; అది సూర్యకాంతిని గ్రహిస్తుంది.',
      },
    }),

    seg('step-products', 'step', 'What the leaf makes', say(
      page('What the leaf makes'),
      'Now the cooking begins.',
      diagram('photosynthesis', [60, 140], [700, 580], [], 'plant'),
      'Using the energy of sunlight, trapped by chlorophyll, the leaf joins carbon dioxide and water together.',
      text('Carbon dioxide + Water', [820, 190], { size: 50, id: 'inputs' }),
      arrow([1000, 270], [1000, 400], { label: 'sunlight + chlorophyll', colour: 'orange' }),
      'What comes out? Two things.',
      text('Glucose + Oxygen', [820, 420], { size: 50, colour: 'green', id: 'outputs' }),
      'The first is glucose, a kind of sugar. Glucose is the food of the plant; it gives the plant energy to live and grow, and extra glucose is stored as starch.',
      text('Glucose = food (extra is stored as starch)', [820, 540], { size: 38 }),
      'The second is oxygen, a gas that goes out of the leaf into the air. That is the very oxygen you and I breathe in.',
      text('Oxygen = goes out into the air', [820, 610], { size: 38 }),
      'So we can write it as a word equation: carbon dioxide plus water, in sunlight with chlorophyll, gives glucose plus oxygen.',
      circle('outputs', 'green'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Science — Nutrition in plants'),
      alt: [
        alt('story', say(
          page('The journey of a water drop'),
          'Let me tell you the story of Boondu, a tiny drop of water.',
          text('The journey of Boondu, a drop of water', [200, 170], { size: 52, colour: 'blue' }),
          { type: 'timeline', id: 'journey', at: [200, 420], width: 1200, events: [{ when: '1', label: 'Rain soaks into the soil' }, { when: '2', label: 'A root takes in the water' }, { when: '3', label: 'Water rises to the leaf' }, { when: '4', label: 'Meets carbon dioxide in sunlight' }, { when: '5', label: 'Glucose is made, oxygen goes out' }] },
          'After the Hyderabad monsoon rain, Boondu sinks into the soil near a mango tree. A root hair pulls Boondu in. Up, up, up the trunk Boondu travels, through thin tubes, all the way to a leaf.',
          'There, Boondu meets carbon dioxide, which has just floated in from the air. Sunlight is shining, and chlorophyll is ready. In a flash, they are joined together into sweet glucose, food for the tree, and oxygen escapes into the air.',
          text('Water + carbon dioxide → glucose + oxygen', [200, 640], { colour: 'green' }),
          'Next summer, that glucose may be inside a juicy mango!',
        )),
        alt('example', say(
          page('What goes in, what comes out'),
          'Let us put it in a neat table, like an accountant. On the left, what goes in. On the right, what comes out.',
          table([['Goes in', 'Comes out'], ['Carbon dioxide (from air)', 'Glucose (food)'], ['Water (from soil)', 'Oxygen (to the air)']], [100, 190], { id: 'in-out', colWidth: 460 }),
          'In: carbon dioxide from the air. In: water from the soil. Energy used: sunlight, caught by chlorophyll.',
          text('Energy: sunlight, trapped by chlorophyll', [100, 440], { colour: 'orange' }),
          'Out: glucose, the food, which the plant uses or stores as starch in places like potatoes and rice grains.',
          text('Extra glucose is stored as starch (potato, rice)', [100, 520]),
          'Out: oxygen, released to the air through the leaf.',
          'Notice that chlorophyll is not used up; it is the helper that stays in the leaf and does the same job again tomorrow.',
          text('Chlorophyll is the helper: it is not used up', [100, 600], { colour: 'green' }),
        )),
      ],
      translations: {
        hi: 'सूरज की रोशनी की ऊर्जा से पत्ती कार्बन डाइऑक्साइड और पानी को जोड़ती है। इससे दो चीज़ें बनती हैं। पहली है ग्लूकोज़, जो एक तरह की शक्कर है। यही पौधे का भोजन है, और बचा हुआ ग्लूकोज़ स्टार्च के रूप में जमा हो जाता है। दूसरी है ऑक्सीजन गैस, जो पत्ती से निकलकर हवा में चली जाती है। हम इसी ऑक्सीजन से साँस लेते हैं।',
        te: 'సూర్యకాంతి శక్తితో ఆకు కార్బన్ డయాక్సైడ్‌ను, నీటిని కలుపుతుంది. దీనివల్ల రెండు పదార్థాలు తయారవుతాయి. మొదటిది గ్లూకోజ్, ఇది ఒక రకమైన చక్కెర. ఇదే మొక్కకు ఆహారం; మిగిలిన గ్లూకోజ్ పిండిపదార్థంగా నిల్వ అవుతుంది. రెండోది ఆక్సిజన్ వాయువు, ఇది ఆకు నుంచి గాలిలోకి వెళ్తుంది. మనం పీల్చే గాలిలోని ఆక్సిజన్ ఇదే.',
      },
    }),

    seg('step-leaf', 'step', 'Inside the leaf: the food factory', say(
      page('Inside the leaf: the food factory'),
      'Where exactly inside the leaf is the food made? If we look at a leaf under a microscope, we see it is built from tiny cells, like bricks in a wall.',
      text('A leaf is built from tiny cells', [860, 180], { colour: 'blue' }),
      'Here is one plant cell.',
      diagram('plant_cell', [60, 140], [720, 600], ['Chloroplast', 'Cell wall', 'Nucleus', 'Vacuole'], 'cell'),
      'See these small green bodies? They are called chloroplasts, and they are full of chlorophyll. Each chloroplast is a tiny food factory.',
      text('Chloroplasts hold chlorophyll: food is made here', [860, 280], { width: 640, colour: 'green', id: 'chl' }),
      'And how do gases get in and out? On the underside of most leaves are very small openings called stomata.',
      text('Stomata = tiny pores, mostly under the leaf', [860, 440], { width: 640, id: 'stomata' }),
      'Carbon dioxide enters through the stomata, and oxygen leaves through them.',
      text('Carbon dioxide in, oxygen out', [860, 580], { colour: 'red' }),
      'That is why we call leaves the food factories of the plant.',
      underline('chl', 'green'),
    ), {
      sources: syllabus(TOPIC, 'CBSE Science — Nutrition in plants'),
      alt: [
        alt('local', say(
          page('A leaf is like a solar panel'),
          'Have you seen the solar panels on the rooftops of houses and schools in Hyderabad? A solar panel faces the Sun, catches sunlight, and turns it into electricity we can use.',
          image('leaf', [100, 200], [440, 330], 'Flat, broad, facing the Sun'),
          'A leaf does something similar. It is flat and broad, and it faces the Sun so that it can catch as much light as possible.',
          table([['Solar panel', 'Leaf'], ['Faces the Sun', 'Faces the Sun'], ['Surface traps light', 'Chlorophyll traps light'], ['Makes electricity', 'Makes glucose (food)']], [640, 220], { id: 'solar', colWidth: 420 }),
          'Chlorophyll in the leaf is like the special surface of the panel: it traps the light energy.',
          'But the leaf does one better than a solar panel. It uses that energy to make food, glucose, and it gives out oxygen too.',
          text('And the leaf gives out oxygen too!', [640, 540], { colour: 'green' }),
        )),
        alt('diagram', say(
          page('One leaf at work'),
          'Let us zoom in on a single leaf and draw what happens.',
          image('leaf', [560, 280], [480, 360], '', 'one-leaf'),
          'Sunlight falls on the top of the leaf.',
          arrow([380, 150], [640, 340], { label: 'Sunlight', colour: 'orange' }),
          'Water arrives from the roots through the veins, those thin lines you can see on any leaf.',
          arrow([800, 840], [800, 660], { label: 'Water from the roots', colour: 'blue' }),
          'Carbon dioxide enters through the stomata, the tiny pores found mostly on the underside.',
          arrow([240, 600], [580, 540], { label: 'Carbon dioxide in', colour: 'ink' }),
          'Inside the leaf cells, the green chloroplasts use the light to make glucose.',
          text('Glucose is made inside', [1100, 560], { size: 40, colour: 'green' }),
          'Then oxygen goes out through the same stomata.',
          arrow([1040, 420], [1340, 330], { label: 'Oxygen out', colour: 'red' }),
          'So one small leaf has an entrance for gases, pipes for water, and thousands of green factories working all day while the Sun shines.',
        )),
      ],
      translations: {
        hi: 'पत्ती छोटी-छोटी कोशिकाओं से बनी होती है। इन कोशिकाओं में हरे रंग के छोटे कण होते हैं, जिन्हें क्लोरोप्लास्ट यानी हरितलवक कहते हैं। इनमें क्लोरोफिल भरा होता है, और यहीं भोजन बनता है। पत्ती की निचली सतह पर बहुत छोटे छिद्र होते हैं, जिन्हें रंध्र या स्टोमेटा कहते हैं। इन्हीं से कार्बन डाइऑक्साइड अंदर आती है और ऑक्सीजन बाहर जाती है। इसीलिए पत्ती को पौधे का भोजन कारखाना कहते हैं।',
        te: 'ఆకు చిన్న చిన్న కణాలతో నిర్మితమై ఉంటుంది. ఈ కణాల్లో హరితరేణువులు అనే ఆకుపచ్చ భాగాలు ఉంటాయి. వాటిలో పత్రహరితం ఉంటుంది, ఆహారం తయారయ్యేది అక్కడే. ఆకు అడుగు భాగంలో పత్రరంధ్రాలు అనే చాలా చిన్న రంధ్రాలు ఉంటాయి. వాటి ద్వారా కార్బన్ డయాక్సైడ్ లోపలికి వస్తుంది, ఆక్సిజన్ బయటికి వెళ్తుంది. అందుకే ఆకును మొక్క యొక్క ఆహార కర్మాగారం అంటారు.',
      },
    }),

    seg('worked', 'worked', 'Worked example: the plant in the cupboard', say(
      page('Worked example: the plant in the cupboard'),
      'Let us think like scientists. Farhan keeps a healthy potted plant inside a dark cupboard for one week, but he waters it every day.',
      text('A plant is kept in a dark cupboard for a week. It is watered daily.', [100, 130], { size: 40 }),
      'When he takes it out, the leaves are pale and yellowish, and the plant looks weak. Why?',
      text('Result: pale, weak plant. Why?', [100, 200], { size: 40, colour: 'red' }),
      'Let us check our list.',
      table([['The plant needs', 'In the cupboard?'], ['Water', 'Yes'], ['Carbon dioxide', 'Yes']], [100, 290], { id: 'check', colWidth: 380 }),
      'Water: yes, he watered it. Carbon dioxide: yes, there is air in the cupboard. Sunlight: no!',
      text('Sunlight?  NO!', [100, 500], { size: 56, colour: 'red', id: 'no-light' }), circle('no-light', 'red'),
      'Without light, the leaves cannot make food, so photosynthesis stops.',
      text('No light → no photosynthesis → no new food', [100, 620], { colour: 'blue', id: 'chain' }),
      'The plant slowly uses up its stored food and becomes weak, and its green colour fades. Put it back in sunlight, and it can recover.',
      underline('chain', 'blue'),
    )),

    seg('you-try', 'you_try', 'Your turn', say(
      page('Your turn'),
      'Now it is your turn to be the scientist. Think back to the list of things a leaf needs.',
      text('Remember: the leaf joins two things together', [420, 120]),
      'One of them is a gas that the plant takes in from the air, through the tiny pores in its leaves. Which gas is it?',
      poll('q-try', [420, 200]),
      'Be careful, because one of the choices is the gas that plants give out, not the gas they take in. Read every option, then tap your answer on the tablet. I will wait until everyone has answered.',
    ), { question: 'q-try' }),

    seg('check', 'check', 'Quick check', say(
      page('Quick check'),
      'Quick check, everyone. This one is about a single important word from today.',
      text('One important word', [420, 120], { colour: 'blue' }),
      'Leaves are green because of a special substance inside them. The same substance does a big job: it traps the energy of sunlight so that the leaf can make food. What is this green substance called?',
      poll('q-check', [420, 200]),
      'Choose your answer on the tablet. If many of us get this wrong, do not worry, I will explain it once more in a different way.',
    ), { question: 'q-check' }),

    seg('recap', 'recap', 'Recap', say(
      { type: 'recap.build', id: 'recap', points: RECAP },
      'Let us gather today in five lines. One: photosynthesis is how green plants make their own food using sunlight. Two: the plant needs sunlight, water, carbon dioxide and chlorophyll. Three: carbon dioxide and water are joined to make glucose, the food, and oxygen, which goes into the air. Four: this happens in the chloroplasts of leaf cells, and gases go in and out through the stomata. Five: no light means no photosynthesis. So the next time you sit under a tree, say thank you for the oxygen!',
    )),

    seg('exit-1', 'exit', 'Exit question 1', say(
      page('Exit question 1'),
      'Three exit questions, and then you may pack up. Please answer on your own; they show me what each of you has understood, so that I can help you better tomorrow.',
      text('Exit ticket: 3 questions', [420, 120], { colour: 'blue' }),
      'Question one. During photosynthesis the leaf makes food for the plant. What is this food called?',
      poll('q-exit1', [420, 200]),
      'Think about the two things that come out of the leaf kitchen: one is the food, and the other is a gas. Tap the food.',
    ), { question: 'q-exit1' }),

    seg('exit-2', 'exit', 'Exit question 2', say(
      page('Exit question 2'),
      'Question two. Look at the word equation on the board.',
      text('carbon dioxide + water → glucose + oxygen', [200, 130], { colour: 'green' }),
      'Carbon dioxide plus water, in sunlight with chlorophyll, gives glucose plus oxygen. How many different substances are produced, that is, how many things are written after the arrow?',
      poll('q-exit2', [420, 220]),
      'Count only the things that are made, not the things that are used up. Type the number on your tablet and press submit when you are ready.',
    ), { question: 'q-exit2' }),

    seg('exit-3', 'exit', 'Exit question 3', say(
      page('Exit question 3'),
      'Last question. Remember Farhan and his cupboard experiment?',
      text('A plant in a dark room for many days', [420, 120], { colour: 'blue' }),
      'A healthy plant is kept in a completely dark room for many days. It still gets water and air. What will happen to it?',
      poll('q-exit3', [420, 200]),
      'Go through our checklist in your mind: water, carbon dioxide, sunlight, chlorophyll. Which one is missing, and what does that stop? Choose the best answer, and then close your tablets. Wonderful work today, class!',
    ), { question: 'q-exit3' }),
  ],

  questions: byId([
    mcq('q-prior', 'Which part of a plant absorbs water from the soil?', ['Roots', 'Leaves', 'Flowers', 'Fruits'], 'Roots',
      { hint: 'Which part of the plant is under the ground?', explain: 'Roots grow in the soil and absorb water and minerals, which then travel up the stem.', skill: 'ps-needs' }),
    mcq('q-try', 'Which gas do plants take in from the air to make food?', ['Carbon dioxide', 'Oxygen', 'Nitrogen', 'Hydrogen'], 'Carbon dioxide',
      { hint: 'Plants give OUT oxygen. Which gas goes IN?', explain: 'Leaves take in carbon dioxide through the stomata and join it with water to make glucose.', skill: 'ps-needs' }),
    mcq('q-check', 'The green substance in leaves that traps sunlight is called', ['Chlorophyll', 'Glucose', 'Stomata', 'Starch'], 'Chlorophyll',
      { hint: 'It is what makes leaves green.', explain: 'Chlorophyll is the green substance (pigment) in chloroplasts. It traps the energy of sunlight for photosynthesis.', skill: 'ps-leaf' }),
    mcq('q-exit1', 'The food made by a leaf during photosynthesis is', ['Glucose', 'Oxygen', 'Carbon dioxide', 'Chlorophyll'], 'Glucose',
      { hint: 'It is a kind of sugar.', explain: 'Photosynthesis makes glucose, a sugar, which is the food of the plant. Oxygen is the gas given out.', skill: 'ps-products' }),
    numeric('q-exit2', 'Carbon dioxide + water → glucose + oxygen. How many substances are produced?', '2',
      { hint: 'Count the things written after the arrow.', explain: 'Two substances are produced: glucose and oxygen.', skill: 'ps-products' }),
    mcq('q-exit3', 'A healthy plant is kept in a completely dark room for many days, with water and air. What happens?',
      ['It cannot make food, because there is no light', 'It makes more food, because it is resting', 'It makes food from the soil instead', 'Nothing changes'], 'It cannot make food, because there is no light',
      { hint: 'Which of the four needs is missing in the dark?', explain: 'Light gives the energy for photosynthesis. Without light the plant cannot make food, so it becomes weak and pale.', skill: 'ps-needs' }),
  ]),

  worksheets: { support: ['ws-1', 'ws-2', 'ws-3', 'ws-4'], core: ['wc-1', 'wc-2', 'wc-3', 'wc-4'], stretch: ['wx-1', 'wx-2', 'wx-3', 'wx-4'] },
  worksheetQuestions: byId([
    withSimilar(
      mcq('ws-1', 'Which part of a plant is called its food factory?', ['Leaf', 'Root', 'Stem', 'Flower'], 'Leaf', { hint: 'It is green and flat.', explain: 'Most of the food of a plant is made in its leaves, so the leaf is called the food factory.', skill: 'ps-leaf' }),
      mcq('', 'Which part of a plant makes food using sunlight?', ['Leaf', 'Root', 'Flower', 'Seed'], 'Leaf', { hint: 'It is green and faces the Sun.', explain: 'Leaves contain chlorophyll and make food using sunlight.', skill: 'ps-leaf' })),
    withSimilar(
      mcq('ws-2', 'What gives the energy for photosynthesis?', ['Sunlight', 'Soil', 'Wind', 'Oxygen'], 'Sunlight', { hint: 'Photo means light.', explain: 'Sunlight supplies the energy that the leaf uses to make food.', skill: 'ps-needs' }),
      mcq('', 'Photosynthesis can happen only when there is', ['light', 'darkness', 'wind', 'sound'], 'light', { hint: 'Photo means light.', explain: 'Light supplies the energy for photosynthesis, so it cannot happen in the dark.', skill: 'ps-needs' })),
    withSimilar(
      short('ws-3', 'Name the gas that plants give out during photosynthesis.', 'oxygen', { hint: 'We breathe it in.', explain: 'Oxygen is released into the air during photosynthesis.', skill: 'ps-products' }),
      short('', 'Name the gas that plants take in for photosynthesis.', 'carbon dioxide|CO2', { hint: 'We breathe it out.', explain: 'Plants take in carbon dioxide from the air through the stomata.', skill: 'ps-needs' })),
    withSimilar(
      numeric('ws-4', 'A plant needs sunlight, water, carbon dioxide and chlorophyll for photosynthesis. How many things is that?', '4', { hint: 'Count them one by one.', explain: 'Sunlight, water, carbon dioxide and chlorophyll: 4 things.', skill: 'ps-needs' }),
      numeric('', 'In photosynthesis, carbon dioxide and water are joined together. How many substances are joined?', '2', { hint: 'Count the substances named.', explain: 'Two substances are joined: carbon dioxide and water.', skill: 'ps-needs' })),

    withSimilar(
      mcq('wc-1', 'Through which part does carbon dioxide enter a leaf?', ['Stomata', 'Root hairs', 'Veins', 'Petals'], 'Stomata', { hint: 'They are tiny pores, mostly on the underside of the leaf.', explain: 'Carbon dioxide enters the leaf through tiny pores called stomata.', skill: 'ps-leaf' }),
      mcq('', 'Through which openings does oxygen leave a leaf?', ['Stomata', 'Root hairs', 'Flowers', 'Bark'], 'Stomata', { hint: 'The same pores that let carbon dioxide in.', explain: 'Oxygen leaves the leaf through the stomata.', skill: 'ps-leaf' })),
    withSimilar(
      short('wc-2', 'Complete the word equation: carbon dioxide + water → glucose + ______', 'oxygen', { hint: 'It is the gas that goes out into the air.', explain: 'Carbon dioxide + water → glucose + oxygen (in sunlight, with chlorophyll).', skill: 'ps-products' }),
      short('', 'Complete the word equation: carbon dioxide + ______ → glucose + oxygen', 'water', { hint: 'The roots take it in from the soil.', explain: 'Carbon dioxide + water → glucose + oxygen (in sunlight, with chlorophyll).', skill: 'ps-products' })),
    withSimilar(
      mcq('wc-3', 'Extra glucose made by a plant is stored as', ['starch', 'oxygen', 'water', 'chlorophyll'], 'starch', { hint: 'Potatoes and rice are full of it.', explain: 'Plants store extra glucose as starch.', skill: 'ps-products' }),
      mcq('', 'A potato is rich in stored', ['starch', 'chlorophyll', 'oxygen', 'carbon dioxide'], 'starch', { hint: 'It is the stored form of glucose.', explain: 'A potato stores food as starch, made from the glucose produced in the leaves.', skill: 'ps-products' })),
    withSimilar(
      numeric('wc-4', 'Suppose one tree gives out 100 litres of oxygen in a day. How many litres of oxygen do 5 such trees give out in a day?', '500', { hint: 'Multiply the oxygen from one tree by the number of trees.', explain: '100 × 5 = 500 litres.', skill: 'ps-products' }),
      numeric('', 'Suppose one tree gives out 100 litres of oxygen in a day. How many litres of oxygen do 8 such trees give out in a day?', '800', { hint: 'Multiply the oxygen from one tree by the number of trees.', explain: '100 × 8 = 800 litres.', skill: 'ps-products' })),

    withSimilar(
      mcq('wx-1', 'A leaf on a growing plant is covered with black paper for a few days. What happens in the covered part?',
        ['It cannot make food, because it gets no light', 'It makes extra food', 'It takes in more carbon dioxide', 'It becomes greener'], 'It cannot make food, because it gets no light',
        { hint: 'What does black paper block?', explain: 'Black paper blocks the light. Without light, that part of the leaf cannot carry out photosynthesis.', skill: 'ps-needs' }),
      mcq('', 'A potted plant is kept under a thick, dark box for a week. What happens to its leaves?',
        ['They cannot make food, because they get no light', 'They make extra food', 'They take in more carbon dioxide', 'They become greener'], 'They cannot make food, because they get no light',
        { hint: 'What does the dark box block?', explain: 'The box blocks the light. Without light, the leaves cannot carry out photosynthesis.', skill: 'ps-needs' })),
    withSimilar(
      stepsQ('wx-2', 'Suppose a small plant makes 3 g of glucose in every hour of bright sunlight. It gets 8 hours of sunlight on Monday and 5 hours on Tuesday. How much glucose does it make in the two days? Show your steps.', '39 g',
        [['Glucose made on Monday', 1, '3 × 8 = 24'], ['Glucose made on Tuesday', 1, '3 × 5 = 15'], ['Total glucose', 1, '24 + 15 = 39']], { hint: 'Find each day separately, then add.', explain: 'Monday: 3 × 8 = 24 g. Tuesday: 3 × 5 = 15 g. Total: 24 + 15 = 39 g. Less sunlight means less food.', skill: 'ps-products' }),
      stepsQ('', 'Suppose a small plant makes 4 g of glucose in every hour of bright sunlight. It gets 6 hours of sunlight on Monday and 7 hours on Tuesday. How much glucose does it make in the two days? Show your steps.', '52 g',
        [['Glucose made on Monday', 1, '4 × 6 = 24'], ['Glucose made on Tuesday', 1, '4 × 7 = 28'], ['Total glucose', 1, '24 + 28 = 52']], { hint: 'Find each day separately, then add.', explain: 'Monday: 4 × 6 = 24 g. Tuesday: 4 × 7 = 28 g. Total: 24 + 28 = 52 g.', skill: 'ps-products' })),
    withSimilar(
      short('wx-3', 'Name the tiny green bodies inside leaf cells where photosynthesis takes place.', 'chloroplasts|chloroplast', { hint: 'They contain chlorophyll.', explain: 'Photosynthesis takes place in chloroplasts, which contain chlorophyll.', skill: 'ps-leaf' }),
      short('', 'Name the tiny pores on a leaf through which gases go in and out.', 'stomata|stoma', { hint: 'They are found mostly on the underside of the leaf.', explain: 'Gases pass in and out of the leaf through the stomata.', skill: 'ps-leaf' })),
    withSimilar(
      mcq('wx-4', 'A student says, "Plants get their food from the soil." Which is the best correction?',
        ['Plants make their own food in the leaves; soil supplies water and minerals', 'Plants get their food from rain', 'Plants get their food from other plants', 'Plants do not need food'], 'Plants make their own food in the leaves; soil supplies water and minerals',
        { hint: 'Where is the kitchen of the plant?', explain: 'Food (glucose) is made in the leaves by photosynthesis. The soil supplies water and minerals, not ready-made food.', skill: 'ps-leaf' }),
      mcq('', 'A student says, "Roots make the food for the plant." Which is the best correction?',
        ['Leaves make the food; roots take in water and minerals', 'Flowers make the food', 'The stem makes all the food from soil', 'Plants do not make food'], 'Leaves make the food; roots take in water and minerals',
        { hint: 'Which part has chlorophyll and faces the Sun?', explain: 'Leaves make food by photosynthesis. Roots absorb water and minerals from the soil.', skill: 'ps-leaf' })),
  ]),

  recap: { points: RECAP },
  dinner: [
    'Ask your child: where does a plant get its food from? (It makes it in its leaves.)',
    'Ask: which gas do plants give out that we need to breathe?',
    'Look at a leaf together. Ask: why is it green, and why is it flat and broad?',
  ],
};
