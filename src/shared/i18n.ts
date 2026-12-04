// Strings for student and parent surfaces in English, Hindi and Telugu (native scripts), and the WhatsApp-ready
// parent messages. Staff screens stay in English. Pure TypeScript — runs in the browser, in tests and in Deno.

export type Lang = 'en' | 'hi' | 'te';
export const LANGS: { id: Lang; name: string; native: string; bcp47: string }[] = [
  { id: 'en', name: 'English', native: 'English', bcp47: 'en-IN' },
  { id: 'hi', name: 'Hindi', native: 'हिन्दी', bcp47: 'hi-IN' },
  { id: 'te', name: 'Telugu', native: 'తెలుగు', bcp47: 'te-IN' },
];
export function isLang(x: unknown): x is Lang { return x === 'en' || x === 'hi' || x === 'te'; }

type Dict = Record<string, string>;

const en: Dict = {
  'app.name': 'AutoEd Classroom',
  'common.ok': 'OK',
  'common.yes': 'Yes',
  'common.no': 'No',
  'common.next': 'Next',
  'common.back': 'Back',
  'common.done': 'Done',
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'common.submit': 'Submit',
  'common.close': 'Close',
  'common.loading': 'Loading…',
  'common.try_again': 'Try again',
  'common.offline': 'You are offline. Your work is saved and will be sent when the internet is back.',
  'greeting.hello': 'Hello, {name}!',
  'greeting.morning': 'Good morning, {name}!',
  'student.today': "Today's lessons",
  'student.no_class': 'No class right now.',
  'student.join_class': 'Join the class',
  'student.my_skills': 'My skills',
  'student.my_notes': 'My notes',
  'student.my_worksheets': 'My worksheets',
  'student.exams': 'Tests',
  'lesson.repeat': 'Say that again',
  'lesson.simpler': 'Explain it more simply',
  'lesson.in_hindi': 'Explain in Hindi',
  'lesson.in_telugu': 'Explain in Telugu',
  'lesson.in_english': 'Explain in English',
  'lesson.slower': 'Slower',
  'lesson.faster': 'Faster',
  'lesson.recap': 'What we learnt today',
  'lesson.lost': 'I am lost',
  'lesson.got_it': 'I understand',
  'doubt.ask': 'Ask a doubt',
  'doubt.placeholder': 'Type your question here',
  'doubt.speak': 'Speak your question',
  'doubt.sent_to_teacher': 'Your teacher will answer this question.',
  'doubt.from_lesson': "From today's lesson",
  'tutor.confirm': 'Good question. I want to be sure I tell you the right thing, so I am going to confirm this with your teacher.',
  'tutor.wellbeing': 'Thank you for telling me. What you are feeling matters, and you do not have to handle it alone. Please talk to your teacher now — they are here to help you.',
  'tutor.keep_kind': "Let us keep our words kind and stay with the lesson. Ask me anything about today's topic.",
  'tutor.think_first': 'What do you think? Try first, then I will help.',
  'tutor.hint': 'Hint',
  'answer.correct': 'Correct!',
  'answer.not_yet': 'Not quite yet. Try once more.',
  'answer.show_working': 'Your final answer is correct. Show your working to get full marks.',
  'answer.teacher_will_check': 'Your teacher will check this answer.',
  'answer.not_answered': 'Not answered',
  'answer.marks': '{marks} out of {max}',
  'worksheet.start': 'Start the worksheet',
  'worksheet.submit': 'Hand in',
  'worksheet.submitted': 'Handed in. Well done!',
  'worksheet.fix_it': 'Try a similar question',
  'worksheet.take_photo': 'Take a photo of your working',
  'notes.new': 'New note',
  'notes.tidy': 'Tidy my note',
  'notes.summary': 'Summary',
  'notes.flashcards': 'Flashcards',
  'notes.mindmap': 'Mind map',
  'skills.mastered': 'I can do this',
  'skills.practising': 'Still practising',
  'skills.not_started': 'Not started yet',
  'parent.title': "Your child's learning",
  'parent.today': 'Today in class',
  'parent.this_week': 'This week',
  'parent.ask_at_dinner': 'Ask your child at dinner',
  'parent.watch_replay': 'Watch the lesson again',
  'parent.present': 'Present',
  'parent.absent': 'Absent',
  'parent.privacy': 'The classroom camera is off unless your school has asked for your permission.',
  'parent.no_ranking': "We show your child's own progress. We never compare children with each other.",
};

const hi: Dict = {
  'app.name': 'ऑटोएड क्लासरूम',
  'common.ok': 'ठीक है',
  'common.yes': 'हाँ',
  'common.no': 'नहीं',
  'common.next': 'आगे',
  'common.back': 'पीछे',
  'common.done': 'हो गया',
  'common.cancel': 'रद्द करें',
  'common.save': 'सहेजें',
  'common.submit': 'जमा करें',
  'common.close': 'बंद करें',
  'common.loading': 'खुल रहा है…',
  'common.try_again': 'फिर से कोशिश करें',
  'common.offline': 'इंटरनेट नहीं है। आपका काम सुरक्षित है और इंटरनेट आते ही भेज दिया जाएगा।',
  'greeting.hello': 'नमस्ते, {name}!',
  'greeting.morning': 'सुप्रभात, {name}!',
  'student.today': 'आज के पाठ',
  'student.no_class': 'अभी कोई कक्षा नहीं चल रही है।',
  'student.join_class': 'कक्षा में शामिल हों',
  'student.my_skills': 'मेरे कौशल',
  'student.my_notes': 'मेरे नोट्स',
  'student.my_worksheets': 'मेरी वर्कशीट',
  'student.exams': 'टेस्ट',
  'lesson.repeat': 'फिर से बताइए',
  'lesson.simpler': 'और आसान करके समझाइए',
  'lesson.in_hindi': 'हिंदी में समझाइए',
  'lesson.in_telugu': 'तेलुगु में समझाइए',
  'lesson.in_english': 'अंग्रेज़ी में समझाइए',
  'lesson.slower': 'धीरे',
  'lesson.faster': 'तेज़',
  'lesson.recap': 'आज हमने क्या सीखा',
  'lesson.lost': 'मुझे समझ नहीं आ रहा',
  'lesson.got_it': 'मुझे समझ आ गया',
  'doubt.ask': 'सवाल पूछें',
  'doubt.placeholder': 'अपना सवाल यहाँ लिखें',
  'doubt.speak': 'अपना सवाल बोलकर पूछें',
  'doubt.sent_to_teacher': 'इस सवाल का जवाब आपके शिक्षक देंगे।',
  'doubt.from_lesson': 'आज के पाठ से',
  'tutor.confirm': 'अच्छा सवाल है। मैं आपको बिल्कुल सही बात बताना चाहता हूँ, इसलिए मैं यह आपके शिक्षक से पक्का कर लेता हूँ।',
  'tutor.wellbeing': 'मुझे बताने के लिए धन्यवाद। आप जो महसूस कर रहे हैं वह ज़रूरी है, और आपको इसे अकेले नहीं सँभालना है। कृपया अभी अपने शिक्षक से बात करें — वे आपकी मदद के लिए यहीं हैं।',
  'tutor.keep_kind': 'आइए अच्छे शब्दों में बात करें और पाठ पर ध्यान दें। आज के विषय के बारे में मुझसे कुछ भी पूछिए।',
  'tutor.think_first': 'आपको क्या लगता है? पहले खुद कोशिश कीजिए, फिर मैं मदद करूँगा।',
  'tutor.hint': 'संकेत',
  'answer.correct': 'सही जवाब!',
  'answer.not_yet': 'अभी पूरी तरह सही नहीं है। एक बार फिर कोशिश करें।',
  'answer.show_working': 'आपका अंतिम उत्तर सही है। पूरे अंक पाने के लिए हल करने के चरण भी लिखें।',
  'answer.teacher_will_check': 'यह उत्तर आपके शिक्षक जाँचेंगे।',
  'answer.not_answered': 'उत्तर नहीं दिया',
  'answer.marks': '{max} में से {marks}',
  'worksheet.start': 'वर्कशीट शुरू करें',
  'worksheet.submit': 'जमा करें',
  'worksheet.submitted': 'जमा हो गई। शाबाश!',
  'worksheet.fix_it': 'ऐसा ही एक और सवाल हल करें',
  'worksheet.take_photo': 'अपने हल की फ़ोटो लें',
  'notes.new': 'नया नोट',
  'notes.tidy': 'मेरा नोट साफ़-सुथरा करें',
  'notes.summary': 'सारांश',
  'notes.flashcards': 'फ़्लैशकार्ड',
  'notes.mindmap': 'माइंड मैप',
  'skills.mastered': 'यह मुझे आता है',
  'skills.practising': 'अभी अभ्यास चल रहा है',
  'skills.not_started': 'अभी शुरू नहीं किया',
  'parent.title': 'आपके बच्चे की पढ़ाई',
  'parent.today': 'आज कक्षा में',
  'parent.this_week': 'इस हफ़्ते',
  'parent.ask_at_dinner': 'खाने के समय अपने बच्चे से पूछिए',
  'parent.watch_replay': 'पाठ दोबारा देखें',
  'parent.present': 'उपस्थित',
  'parent.absent': 'अनुपस्थित',
  'parent.privacy': 'कक्षा का कैमरा बंद रहता है, जब तक स्कूल ने आपसे अनुमति न ली हो।',
  'parent.no_ranking': 'हम केवल आपके बच्चे की अपनी प्रगति दिखाते हैं। हम बच्चों की आपस में तुलना कभी नहीं करते।',
};

const te: Dict = {
  'app.name': 'ఆటోఎడ్ క్లాస్‌రూమ్',
  'common.ok': 'సరే',
  'common.yes': 'అవును',
  'common.no': 'కాదు',
  'common.next': 'తరువాత',
  'common.back': 'వెనుకకు',
  'common.done': 'పూర్తయింది',
  'common.cancel': 'రద్దు చేయి',
  'common.save': 'భద్రపరచు',
  'common.submit': 'సమర్పించు',
  'common.close': 'మూసివేయి',
  'common.loading': 'తెరుచుకుంటోంది…',
  'common.try_again': 'మళ్ళీ ప్రయత్నించండి',
  'common.offline': 'ఇంటర్నెట్ లేదు. మీ పని భద్రంగా ఉంది, ఇంటర్నెట్ వచ్చిన వెంటనే పంపబడుతుంది.',
  'greeting.hello': 'నమస్తే, {name}!',
  'greeting.morning': 'శుభోదయం, {name}!',
  'student.today': 'ఈ రోజు పాఠాలు',
  'student.no_class': 'ప్రస్తుతం తరగతి జరగడం లేదు.',
  'student.join_class': 'తరగతిలో చేరండి',
  'student.my_skills': 'నా నైపుణ్యాలు',
  'student.my_notes': 'నా నోట్స్',
  'student.my_worksheets': 'నా వర్క్‌షీట్లు',
  'student.exams': 'పరీక్షలు',
  'lesson.repeat': 'మళ్ళీ చెప్పండి',
  'lesson.simpler': 'ఇంకా సులభంగా వివరించండి',
  'lesson.in_hindi': 'హిందీలో వివరించండి',
  'lesson.in_telugu': 'తెలుగులో వివరించండి',
  'lesson.in_english': 'ఇంగ్లీషులో వివరించండి',
  'lesson.slower': 'నెమ్మదిగా',
  'lesson.faster': 'వేగంగా',
  'lesson.recap': 'ఈ రోజు మనం నేర్చుకున్నది',
  'lesson.lost': 'నాకు అర్థం కావడం లేదు',
  'lesson.got_it': 'నాకు అర్థమైంది',
  'doubt.ask': 'సందేహం అడగండి',
  'doubt.placeholder': 'మీ ప్రశ్నను ఇక్కడ రాయండి',
  'doubt.speak': 'మీ ప్రశ్నను మాటల్లో అడగండి',
  'doubt.sent_to_teacher': 'ఈ ప్రశ్నకు మీ టీచర్ సమాధానం చెబుతారు.',
  'doubt.from_lesson': 'ఈ రోజు పాఠం నుండి',
  'tutor.confirm': 'మంచి ప్రశ్న. నేను మీకు సరైన విషయమే చెప్పాలనుకుంటున్నాను, అందుకే దీన్ని మీ టీచర్‌తో నిర్ధారించుకుంటాను.',
  'tutor.wellbeing': 'నాతో చెప్పినందుకు ధన్యవాదాలు. మీకు కలుగుతున్న భావన ముఖ్యమైనది, దీన్ని మీరు ఒంటరిగా భరించాల్సిన అవసరం లేదు. దయచేసి ఇప్పుడే మీ టీచర్‌తో మాట్లాడండి — వారు మీకు సహాయం చేయడానికే ఇక్కడ ఉన్నారు.',
  'tutor.keep_kind': 'మంచి మాటలతో మాట్లాడుకుందాం, పాఠం మీద దృష్టి పెడదాం. ఈ రోజు అంశం గురించి నన్ను ఏదైనా అడగండి.',
  'tutor.think_first': 'మీకు ఏమనిపిస్తోంది? ముందు మీరే ప్రయత్నించండి, తరువాత నేను సహాయం చేస్తాను.',
  'tutor.hint': 'సూచన',
  'answer.correct': 'సరైన సమాధానం!',
  'answer.not_yet': 'ఇంకా పూర్తిగా సరిపోలేదు. మరోసారి ప్రయత్నించండి.',
  'answer.show_working': 'మీ తుది సమాధానం సరైనది. పూర్తి మార్కుల కోసం సాధన దశలను కూడా రాయండి.',
  'answer.teacher_will_check': 'ఈ సమాధానాన్ని మీ టీచర్ పరిశీలిస్తారు.',
  'answer.not_answered': 'సమాధానం రాయలేదు',
  'answer.marks': '{max} కి {marks}',
  'worksheet.start': 'వర్క్‌షీట్ మొదలుపెట్టండి',
  'worksheet.submit': 'సమర్పించండి',
  'worksheet.submitted': 'సమర్పించారు. శభాష్!',
  'worksheet.fix_it': 'ఇలాంటిదే మరో ప్రశ్న చేయండి',
  'worksheet.take_photo': 'మీ సాధనను ఫోటో తీయండి',
  'notes.new': 'కొత్త నోట్',
  'notes.tidy': 'నా నోట్‌ను చక్కగా సర్దండి',
  'notes.summary': 'సారాంశం',
  'notes.flashcards': 'ఫ్లాష్‌కార్డులు',
  'notes.mindmap': 'మైండ్ మ్యాప్',
  'skills.mastered': 'ఇది నాకు వచ్చు',
  'skills.practising': 'ఇంకా సాధన చేస్తున్నాను',
  'skills.not_started': 'ఇంకా మొదలుపెట్టలేదు',
  'parent.title': 'మీ పిల్లల చదువు',
  'parent.today': 'ఈ రోజు తరగతిలో',
  'parent.this_week': 'ఈ వారం',
  'parent.ask_at_dinner': 'భోజన సమయంలో మీ పిల్లలను అడగండి',
  'parent.watch_replay': 'పాఠాన్ని మళ్ళీ చూడండి',
  'parent.present': 'హాజరు',
  'parent.absent': 'గైర్హాజరు',
  'parent.privacy': 'పాఠశాల మీ అనుమతి తీసుకుంటే తప్ప తరగతి గది కెమెరా ఆఫ్‌లోనే ఉంటుంది.',
  'parent.no_ranking': 'మేము మీ పిల్లల సొంత పురోగతిని మాత్రమే చూపిస్తాము. పిల్లలను ఒకరితో ఒకరిని ఎప్పుడూ పోల్చము.',
};

export const STRINGS: Record<Lang, Dict> = { en, hi, te };
export const STRING_KEYS: string[] = Object.keys(en);

function fill(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}

/** Looks up a string. Unknown language → English; unknown key → the key itself (so a missing string is visible). */
export function t(key: string, lang: Lang = 'en', vars?: Record<string, string | number>): string {
  const dict = STRINGS[lang] ?? en;
  return fill(dict[key] ?? en[key] ?? key, vars);
}

// ───────────────────────── parent messages (WhatsApp-ready) ─────────────────────────
// Plain text with WhatsApp *bold*. They only ever describe the child's own learning — never a rank or a comparison,
// and never wellbeing or behaviour notes.
export type ParentDigestData =
  | { kind: 'daily'; student: string; school?: string; date?: string; attendance?: 'present' | 'absent'; lessons: { subject: string; title: string }[]; dinner?: string[]; homework?: string; link?: string }
  | { kind: 'weekly'; student: string; school?: string; week?: string; lessonsAttended: number; lessonsTotal?: number; worksheetsDone?: number; skillsMastered?: string[]; skillsPractising?: string[]; note?: string; link?: string }
  | { kind: 'worksheet'; student: string; school?: string; title: string; subject?: string; marks: number; max: number; strengths?: string[]; practise?: string[]; needsReview?: boolean; link?: string }
  | { kind: 'replay'; student: string; school?: string; title: string; subject?: string; minutes?: number; link: string };

interface DigestWords {
  greet: string; dailyHead: (s: string) => string; date: (d: string) => string; present: (s: string) => string; absent: (s: string) => string;
  learnt: string; noLessons: string; dinner: string; homework: string; open: string;
  weeklyHead: (s: string) => string; week: (w: string) => string; attended: (a: number, total?: number) => string; worksheets: (n: number) => string;
  mastered: string; practising: string; teacherNote: string;
  wsHead: (s: string) => string; wsLine: (title: string, subject?: string) => string; score: (m: number, max: number) => string; strengths: string; practise: string; review: string; wsOpen: string;
  replayHead: (title: string) => string; replayBody: (s: string, subject?: string, minutes?: number) => string; watch: string;
  ownProgress: string; sign: (school?: string) => string;
}
const W: Record<Lang, DigestWords> = {
  en: {
    greet: 'Namaste!', dailyHead: (s) => `*${s}'s day at school*`, date: (d) => `Date: ${d}`,
    present: (s) => `${s} was present today.`, absent: (s) => `${s} was marked absent today. The lesson can be watched again at home.`,
    learnt: '*Learnt today*', noLessons: 'No lessons were recorded today.', dinner: '*Ask at dinner*', homework: '*Homework*', open: 'See more',
    weeklyHead: (s) => `*${s}'s week in learning*`, week: (w) => `Week: ${w}`,
    attended: (a, total) => (total ? `Lessons attended: ${a} of ${total}` : `Lessons attended: ${a}`), worksheets: (n) => `Worksheets handed in: ${n}`,
    mastered: '*Can now do*', practising: '*Still practising*', teacherNote: '*From the teacher*',
    wsHead: (s) => `*Worksheet result for ${s}*`, wsLine: (title, subject) => (subject ? `${subject}: ${title}` : title), score: (m, max) => `Marks: ${m} out of ${max}`,
    strengths: '*Did well in*', practise: '*Needs a little more practice in*', review: 'Some answers are still being checked by the teacher, so the marks may change.', wsOpen: 'See the answers',
    replayHead: (title) => `*Lesson replay: ${title}*`,
    replayBody: (s, subject, minutes) => `${s} can watch ${subject ? `today's ${subject} lesson` : "today's lesson"} again at home${minutes ? ` (about ${minutes} minutes)` : ''}. It is the same lesson the teacher checked and taught in class.`, watch: 'Watch here',
    ownProgress: "This message is about your child's own progress only.", sign: (school) => `— ${school ?? 'AutoEd Classroom'}`,
  },
  hi: {
    greet: 'नमस्ते!', dailyHead: (s) => `*${s} का आज का स्कूल का दिन*`, date: (d) => `तारीख़: ${d}`,
    present: (s) => `${s} आज कक्षा में उपस्थित थे।`, absent: (s) => `${s} आज अनुपस्थित रहे। पाठ घर पर दोबारा देखा जा सकता है।`,
    learnt: '*आज क्या सीखा*', noLessons: 'आज कोई पाठ दर्ज नहीं हुआ।', dinner: '*खाने के समय पूछिए*', homework: '*गृहकार्य*', open: 'और देखें',
    weeklyHead: (s) => `*${s} की इस हफ़्ते की पढ़ाई*`, week: (w) => `हफ़्ता: ${w}`,
    attended: (a, total) => (total ? `पाठों में उपस्थिति: ${total} में से ${a}` : `पाठों में उपस्थिति: ${a}`), worksheets: (n) => `जमा की गई वर्कशीट: ${n}`,
    mastered: '*अब यह आता है*', practising: '*अभी अभ्यास चल रहा है*', teacherNote: '*शिक्षक की ओर से*',
    wsHead: (s) => `*${s} की वर्कशीट का परिणाम*`, wsLine: (title, subject) => (subject ? `${subject}: ${title}` : title), score: (m, max) => `अंक: ${max} में से ${m}`,
    strengths: '*इनमें अच्छा किया*', practise: '*इनमें थोड़ा और अभ्यास चाहिए*', review: 'कुछ उत्तर अभी शिक्षक जाँच रहे हैं, इसलिए अंक बदल सकते हैं।', wsOpen: 'उत्तर देखें',
    replayHead: (title) => `*पाठ दोबारा देखें: ${title}*`,
    replayBody: (s, subject, minutes) => `${s} ${subject ? `आज का ${subject} का पाठ` : 'आज का पाठ'} घर पर दोबारा देख सकते हैं${minutes ? ` (लगभग ${minutes} मिनट)` : ''}। यह वही पाठ है जिसे शिक्षक ने जाँचकर कक्षा में पढ़ाया था।`, watch: 'यहाँ देखें',
    ownProgress: 'यह संदेश केवल आपके बच्चे की अपनी प्रगति के बारे में है।', sign: (school) => `— ${school ?? 'ऑटोएड क्लासरूम'}`,
  },
  te: {
    greet: 'నమస్తే!', dailyHead: (s) => `*${s} ఈ రోజు పాఠశాల విశేషాలు*`, date: (d) => `తేదీ: ${d}`,
    present: (s) => `${s} ఈ రోజు తరగతికి హాజరయ్యారు.`, absent: (s) => `${s} ఈ రోజు తరగతికి రాలేదు. పాఠాన్ని ఇంట్లో మళ్ళీ చూడవచ్చు.`,
    learnt: '*ఈ రోజు నేర్చుకున్నది*', noLessons: 'ఈ రోజు పాఠాలు నమోదు కాలేదు.', dinner: '*భోజన సమయంలో అడగండి*', homework: '*హోంవర్క్*', open: 'మరిన్ని చూడండి',
    weeklyHead: (s) => `*${s} ఈ వారం చదువు*`, week: (w) => `వారం: ${w}`,
    attended: (a, total) => (total ? `హాజరైన పాఠాలు: ${total} లో ${a}` : `హాజరైన పాఠాలు: ${a}`), worksheets: (n) => `సమర్పించిన వర్క్‌షీట్లు: ${n}`,
    mastered: '*ఇప్పుడు చేయగలుగుతున్నవి*', practising: '*ఇంకా సాధన చేస్తున్నవి*', teacherNote: '*టీచర్ నుండి*',
    wsHead: (s) => `*${s} వర్క్‌షీట్ ఫలితం*`, wsLine: (title, subject) => (subject ? `${subject}: ${title}` : title), score: (m, max) => `మార్కులు: ${max} కి ${m}`,
    strengths: '*బాగా చేసినవి*', practise: '*ఇంకొంచెం సాధన అవసరమైనవి*', review: 'కొన్ని సమాధానాలను టీచర్ ఇంకా పరిశీలిస్తున్నారు, కాబట్టి మార్కులు మారవచ్చు.', wsOpen: 'సమాధానాలు చూడండి',
    replayHead: (title) => `*పాఠం మళ్ళీ చూడండి: ${title}*`,
    replayBody: (s, subject, minutes) => `${s} ${subject ? `ఈ రోజు ${subject} పాఠాన్ని` : 'ఈ రోజు పాఠాన్ని'} ఇంట్లో మళ్ళీ చూడవచ్చు${minutes ? ` (సుమారు ${minutes} నిమిషాలు)` : ''}. ఇది టీచర్ పరిశీలించి తరగతిలో బోధించిన అదే పాఠం.`, watch: 'ఇక్కడ చూడండి',
    ownProgress: 'ఈ సందేశం మీ పిల్లల సొంత పురోగతి గురించి మాత్రమే.', sign: (school) => `— ${school ?? 'ఆటోఎడ్ క్లాస్‌రూమ్'}`,
  },
};

const one = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const bullets = (items: string[] | undefined, max = 5) => (items ?? []).map(one).filter(Boolean).slice(0, max).map((i) => `• ${i}`);
const num = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/** A ready-to-send parent message. Sections with nothing to say are left out. */
export function parentDigest(lang: Lang, data: ParentDigestData): string {
  const w = W[lang] ?? W.en;
  const student = one(data.student) || (lang === 'hi' ? 'आपका बच्चा' : lang === 'te' ? 'మీ పిల్లలు' : 'Your child');
  const out: string[] = [w.greet];
  const section = (head: string, lines: string[]) => { if (lines.length) out.push('', head, ...lines); };
  const link = (label: string, url?: string) => { if (url && one(url)) out.push('', `${label}: ${one(url)}`); };
  switch (data.kind) {
    case 'daily': {
      out.push(w.dailyHead(student));
      if (data.date) out.push(w.date(one(data.date)));
      if (data.attendance) out.push(data.attendance === 'present' ? w.present(student) : w.absent(student));
      const lessons = (data.lessons ?? []).map((l) => `• ${one(l.subject)}: ${one(l.title)}`).slice(0, 8);
      section(w.learnt, lessons.length ? lessons : [w.noLessons]);
      section(w.dinner, bullets(data.dinner, 3));
      if (data.homework && one(data.homework)) section(w.homework, [one(data.homework)]);
      link(w.open, data.link);
      break;
    }
    case 'weekly': {
      out.push(w.weeklyHead(student));
      if (data.week) out.push(w.week(one(data.week)));
      out.push(w.attended(data.lessonsAttended, data.lessonsTotal));
      if (typeof data.worksheetsDone === 'number') out.push(w.worksheets(data.worksheetsDone));
      section(w.mastered, bullets(data.skillsMastered));
      section(w.practising, bullets(data.skillsPractising));
      if (data.note && one(data.note)) section(w.teacherNote, [one(data.note)]);
      link(w.open, data.link);
      out.push('', w.ownProgress);
      break;
    }
    case 'worksheet': {
      out.push(w.wsHead(student), w.wsLine(one(data.title), data.subject ? one(data.subject) : undefined), w.score(Number(num(data.marks)), Number(num(data.max))));
      section(w.strengths, bullets(data.strengths, 4));
      section(w.practise, bullets(data.practise, 4));
      if (data.needsReview) out.push('', w.review);
      link(w.wsOpen, data.link);
      break;
    }
    case 'replay': {
      out.push(w.replayHead(one(data.title)), w.replayBody(student, data.subject ? one(data.subject) : undefined, data.minutes));
      link(w.watch, data.link);
      break;
    }
  }
  out.push('', w.sign(data.school ? one(data.school) : undefined));
  return out.join('\n');
}
