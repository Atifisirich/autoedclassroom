// Local UI strings for the student + parent surfaces (English, Hindi, Telugu).
// Kept here on purpose so these pages do not depend on the shared i18n module.
import { useCallback, useEffect, useState } from 'react';

export type Lang = 'en' | 'hi' | 'te';
export const LANG_NAMES: Record<Lang, string> = { en: 'EN', hi: 'हिन्दी', te: 'తెలుగు' };
export const LANG_BCP47: Record<Lang, string> = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN' };

type Row = { en: string; hi?: string; te?: string };
const S = {
  // greetings + home
  'hi.morning': { en: 'Good morning', hi: 'सुप्रभात', te: 'శుభోదయం' },
  'hi.afternoon': { en: 'Good afternoon', hi: 'नमस्ते', te: 'నమస్కారం' },
  'hi.evening': { en: 'Good evening', hi: 'शुभ संध्या', te: 'శుభ సాయంత్రం' },
  'home.title': { en: 'My day', hi: 'मेरा दिन', te: 'నా రోజు' },
  'home.live': { en: 'Class is live — join', hi: 'कक्षा चल रही है — जुड़ें', te: 'క్లాస్ జరుగుతోంది — చేరండి' },
  'home.live.sub': { en: 'See the board on your tablet and answer questions.', hi: 'अपने टैबलेट पर बोर्ड देखें और सवालों के जवाब दें।', te: 'మీ టాబ్లెట్‌లో బోర్డు చూడండి, ప్రశ్నలకు జవాబు ఇవ్వండి.' },
  'home.mood': { en: 'How are you feeling today?', hi: 'आज आप कैसा महसूस कर रहे हैं?', te: 'ఈ రోజు మీకు ఎలా ఉంది?' },
  'home.mood.thanks': { en: 'Thanks for telling us.', hi: 'बताने के लिए धन्यवाद।', te: 'చెప్పినందుకు ధన్యవాదాలు.' },
  'home.pending': { en: 'Worksheets to do', hi: 'करने के लिए वर्कशीट', te: 'చేయాల్సిన వర్క్‌షీట్లు' },
  'home.pending.none': { en: 'Nothing to hand in. Nice!', hi: 'कुछ बाकी नहीं। बहुत बढ़िया!', te: 'చేయాల్సినవి ఏమీ లేవు. భలే!' },
  'home.goals': { en: 'My goals this week', hi: 'इस हफ्ते के मेरे लक्ष्य', te: 'ఈ వారం నా లక్ష్యాలు' },
  'home.goals.none': { en: 'No goals set yet. Your tutor will suggest some after your next worksheet.', hi: 'अभी कोई लक्ष्य नहीं। अगली वर्कशीट के बाद सुझाव मिलेंगे।', te: 'ఇంకా లక్ష్యాలు లేవు. తదుపరి వర్క్‌షీట్ తర్వాత సూచనలు వస్తాయి.' },
  'home.streak': { en: 'day streak', hi: 'दिन लगातार', te: 'రోజుల వరుస' },
  'home.points': { en: 'points', hi: 'अंक', te: 'పాయింట్లు' },
  'home.badges': { en: 'Badges', hi: 'बैज', te: 'బ్యాడ్జ్‌లు' },
  'home.houses': { en: 'House points', hi: 'हाउस अंक', te: 'హౌస్ పాయింట్లు' },
  'home.exams': { en: 'Coming exams', hi: 'आने वाली परीक्षाएँ', te: 'రాబోయే పరీక్షలు' },
  'home.exams.none': { en: 'No exams coming up.', hi: 'कोई परीक्षा नहीं है।', te: 'రాబోయే పరీక్షలు లేవు.' },
  'home.notes': { en: 'Latest notes', hi: 'नए नोट्स', te: 'తాజా నోట్స్' },
  'home.notes.none': { en: 'Your class notes will appear here after each period.', hi: 'हर पीरियड के बाद आपके नोट्स यहाँ दिखेंगे।', te: 'ప్రతి పీరియడ్ తర్వాత మీ నోట్స్ ఇక్కడ కనిపిస్తాయి.' },
  'open': { en: 'Open', hi: 'खोलें', te: 'తెరవండి' },
  'start': { en: 'Start', hi: 'शुरू करें', te: 'ప్రారంభించండి' },
  'due': { en: 'Due', hi: 'जमा करने की तारीख', te: 'గడువు' },
  // live class
  'live.waiting': { en: 'No class is live right now', hi: 'अभी कोई कक्षा नहीं चल रही', te: 'ఇప్పుడు క్లాస్ జరగడం లేదు' },
  'live.waiting.sub': { en: 'This screen will open the board by itself when your teacher starts.', hi: 'शिक्षक के शुरू करते ही बोर्ड अपने आप खुल जाएगा।', te: 'టీచర్ ప్రారంభించగానే బోర్డు దానంతట అదే తెరుచుకుంటుంది.' },
  'live.lost': { en: "I'm lost", hi: 'समझ नहीं आया', te: 'నాకు అర్థం కాలేదు' },
  'live.lost.sent': { en: 'Sent. Nobody can see it was you.', hi: 'भेज दिया। किसी को पता नहीं चलेगा कि यह आप थे।', te: 'పంపాం. అది మీరే అని ఎవరికీ తెలియదు.' },
  'live.lost.hint': { en: 'Anonymous — your teacher only sees how many.', hi: 'गुमनाम — शिक्षक को सिर्फ गिनती दिखती है।', te: 'పేరు తెలియదు — టీచర్‌కు సంఖ్య మాత్రమే కనిపిస్తుంది.' },
  'live.hand': { en: 'Raise hand', hi: 'हाथ उठाएँ', te: 'చేయి ఎత్తండి' },
  'live.hand.up': { en: 'Hand is up', hi: 'हाथ उठा है', te: 'చేయి ఎత్తారు' },
  'live.back': { en: 'Back to live', hi: 'लाइव पर लौटें', te: 'లైవ్‌కు తిరిగి' },
  'live.copy': { en: 'Copy to my notes', hi: 'मेरे नोट्स में जोड़ें', te: 'నా నోట్స్‌లో చేర్చు' },
  'live.copied': { en: 'Saved to your notes', hi: 'नोट्स में सहेजा गया', te: 'నోట్స్‌లో సేవ్ అయింది' },
  'live.paused': { en: 'Class is paused', hi: 'कक्षा रुकी हुई है', te: 'క్లాస్ ఆగి ఉంది' },
  'live.ended': { en: 'Class over — your notes and worksheet are ready', hi: 'कक्षा समाप्त — आपके नोट्स और वर्कशीट तैयार हैं', te: 'క్లాస్ అయిపోయింది — మీ నోట్స్, వర్క్‌షీట్ సిద్ధంగా ఉన్నాయి' },
  'live.asking': { en: 'Your teacher is asking', hi: 'शिक्षक पूछ रहे हैं', te: 'టీచర్ అడుగుతున్నారు' },
  'live.asking.you': { en: "It's your turn — take your time.", hi: 'अब आपकी बारी है — आराम से जवाब दें।', te: 'ఇప్పుడు మీ వంతు — నెమ్మదిగా చెప్పండి.' },
  'poll.send': { en: 'Send answer', hi: 'जवाब भेजें', te: 'జవాబు పంపండి' },
  'poll.sent': { en: 'Answer sent. Waiting for the class…', hi: 'जवाब भेज दिया। कक्षा का इंतज़ार…', te: 'జవాబు పంపాం. క్లాస్ కోసం వేచి ఉన్నాం…' },
  'poll.right': { en: 'You got it!', hi: 'सही जवाब!', te: 'సరైన జవాబు!' },
  'poll.wrong': { en: 'Not this time — and that is how we learn.', hi: 'इस बार नहीं — ऐसे ही तो सीखते हैं।', te: 'ఈసారి కాదు — ఇలాగే నేర్చుకుంటాం.' },
  'poll.answer': { en: 'The answer', hi: 'सही उत्तर', te: 'సరైన జవాబు' },
  'poll.yours': { en: 'Your answer', hi: 'आपका उत्तर', te: 'మీ జవాబు' },
  'poll.working': { en: 'Your working (stays on your tablet)', hi: 'आपका हल (आपके टैबलेट पर ही रहता है)', te: 'మీ లెక్క (మీ టాబ్లెట్‌లోనే ఉంటుంది)' },
  'answer.final': { en: 'Final answer', hi: 'अंतिम उत्तर', te: 'తుది జవాబు' },
  'answer.type': { en: 'Type your answer', hi: 'अपना उत्तर लिखें', te: 'మీ జవాబు టైప్ చేయండి' },
  'answer.step': { en: 'Step', hi: 'चरण', te: 'దశ' },
  'answer.addstep': { en: '+ Add a step', hi: '+ चरण जोड़ें', te: '+ దశ చేర్చు' },
  'answer.write': { en: 'Write with pen', hi: 'पेन से लिखें', te: 'పెన్‌తో రాయండి' },
  'read': { en: 'Read aloud', hi: 'पढ़कर सुनाएँ', te: 'చదివి వినిపించు' },
  // notes
  'notes.title': { en: 'My notes', hi: 'मेरे नोट्स', te: 'నా నోట్స్' },
  'notes.search': { en: 'Search my notes', hi: 'नोट्स में खोजें', te: 'నోట్స్‌లో వెతకండి' },
  'notes.search.hint': { en: 'Search looks at titles and typed words. Handwriting can be found once you have used "Clean notes" on it.', hi: 'खोज शीर्षक और टाइप किए शब्दों में होती है। हाथ से लिखे नोट्स "साफ नोट्स" बनाने के बाद मिलते हैं।', te: 'శీర్షికలు, టైప్ చేసిన పదాలలో వెతుకుతుంది. చేతిరాత నోట్స్ "క్లీన్ నోట్స్" చేసిన తర్వాత దొరుకుతాయి.' },
  'notes.new.typed': { en: 'Type a note', hi: 'नोट टाइप करें', te: 'నోట్ టైప్ చేయండి' },
  'notes.new.hand': { en: 'Write a note', hi: 'नोट लिखें', te: 'నోట్ రాయండి' },
  'notes.new.voice': { en: 'Voice note', hi: 'आवाज़ नोट', te: 'వాయిస్ నోట్' },
  'notes.replay': { en: 'Replay lesson', hi: 'पाठ फिर देखें', te: 'పాఠం మళ్ళీ చూడండి' },
  'notes.ontop': { en: 'Add my notes on top', hi: 'इस पर अपने नोट्स जोड़ें', te: 'దీనిపై నా నోట్స్ చేర్చు' },
  'tidy.clean': { en: 'Clean notes', hi: 'साफ नोट्स', te: 'క్లీన్ నోట్స్' },
  'tidy.mindmap': { en: 'Mind map', hi: 'माइंड मैप', te: 'మైండ్ మ్యాప్' },
  'tidy.flashcards': { en: 'Flashcards', hi: 'फ्लैशकार्ड', te: 'ఫ్లాష్‌కార్డులు' },
  'tidy.summary': { en: 'One-page summary', hi: 'एक पन्ने का सार', te: 'ఒక పేజీ సారాంశం' },
  'save': { en: 'Save', hi: 'सहेजें', te: 'సేవ్' },
  'cancel': { en: 'Cancel', hi: 'रद्द करें', te: 'రద్దు' },
  'delete': { en: 'Delete', hi: 'हटाएँ', te: 'తొలగించు' },
  'edit': { en: 'Edit', hi: 'बदलें', te: 'మార్చు' },
  // worksheets
  'ws.title': { en: 'Worksheets', hi: 'वर्कशीट', te: 'వర్క్‌షీట్లు' },
  'ws.submit': { en: 'Hand in', hi: 'जमा करें', te: 'సమర్పించు' },
  'ws.fix': { en: 'Fix it', hi: 'इसे ठीक करें', te: 'సరిచేద్దాం' },
  'ws.hint': { en: 'Show me a hint', hi: 'संकेत दिखाएँ', te: 'సూచన చూపించు' },
  'ws.similar': { en: 'Try a similar one', hi: 'ऐसा ही एक और सवाल', te: 'ఇలాంటి మరో ప్రశ్న' },
  'ws.check': { en: 'Check', hi: 'जाँचें', te: 'చెక్ చేయి' },
  'ws.fixed': { en: 'You fixed it!', hi: 'आपने ठीक कर लिया!', te: 'మీరు సరిచేశారు!' },
  // tutor
  'tutor.title': { en: 'My tutor', hi: 'मेरा ट्यूटर', te: 'నా ట్యూటర్' },
  'tutor.off': { en: 'The home tutor is not switched on for you yet. Your school or parent can turn it on.', hi: 'होम ट्यूटर अभी चालू नहीं है। आपका स्कूल या अभिभावक इसे चालू कर सकते हैं।', te: 'హోమ్ ట్యూటర్ ఇంకా ఆన్ చేయలేదు. మీ స్కూల్ లేదా తల్లిదండ్రులు ఆన్ చేయగలరు.' },
  'tutor.ask': { en: 'Ask a question…', hi: 'सवाल पूछें…', te: 'ప్రశ్న అడగండి…' },
  'tutor.send': { en: 'Ask', hi: 'पूछें', te: 'అడుగు' },
  'tutor.show': { en: 'Just show me', hi: 'बस उत्तर दिखाएँ', te: 'జవాబు చూపించు' },
  'tutor.flagged': { en: "I'm not fully sure — I've asked your teacher to check.", hi: 'मुझे पूरा यकीन नहीं — मैंने आपके शिक्षक से जाँचने को कहा है।', te: 'నాకు పూర్తిగా ఖచ్చితం కాదు — మీ టీచర్‌ను చూడమని అడిగాను.' },
  'tutor.plan': { en: 'Make my revision plan', hi: 'मेरी दोहराने की योजना बनाएँ', te: 'నా రివిజన్ ప్లాన్ తయారుచేయి' },
  'tutor.new': { en: 'New question', hi: 'नया सवाल', te: 'కొత్త ప్రశ్న' },
  // exams
  'exams.title': { en: 'Exams', hi: 'परीक्षाएँ', te: 'పరీక్షలు' },
  'exam.start': { en: 'Start exam', hi: 'परीक्षा शुरू करें', te: 'పరీక్ష ప్రారంభించు' },
  'exam.resume': { en: 'Continue exam', hi: 'परीक्षा जारी रखें', te: 'పరీక్ష కొనసాగించు' },
  'exam.submit': { en: 'Hand in exam', hi: 'परीक्षा जमा करें', te: 'పరీక్ష సమర్పించు' },
  'exam.left': { en: 'Time left', hi: 'बचा समय', te: 'మిగిలిన సమయం' },
  'exam.seat': { en: 'Seat', hi: 'सीट', te: 'సీటు' },
  'exam.saved': { en: 'Saved', hi: 'सहेजा गया', te: 'సేవ్ అయింది' },
  // skills
  'skills.title': { en: 'My skill map', hi: 'मेरा कौशल नक्शा', te: 'నా నైపుణ్య పటం' },
  // parent
  'p.title': { en: 'My child', hi: 'मेरा बच्चा', te: 'నా బిడ్డ' },
  'p.today': { en: 'What did my child learn today?', hi: 'आज मेरे बच्चे ने क्या सीखा?', te: 'ఈ రోజు నా బిడ్డ ఏమి నేర్చుకుంది?' },
  'p.today.none': { en: 'No lessons recorded today yet. Check again after school.', hi: 'आज अभी कोई पाठ दर्ज नहीं हुआ। स्कूल के बाद फिर देखें।', te: 'ఈ రోజు ఇంకా పాఠాలు నమోదు కాలేదు. స్కూల్ తర్వాత మళ్ళీ చూడండి.' },
  'p.replay': { en: 'Watch 3-minute replay', hi: '3 मिनट का रीप्ले देखें', te: '3 నిమిషాల రీప్లే చూడండి' },
  'p.dinner': { en: 'Ask at dinner', hi: 'खाने पर पूछें', te: 'భోజనం వేళ అడగండి' },
  'p.progress': { en: 'Progress by subject', hi: 'विषय अनुसार प्रगति', te: 'సబ్జెక్టు వారీ పురోగతి' },
  'p.progress.help': { en: 'Green = can do it alone. Amber = nearly there. Red = needs a little more practice. This shows your child against their own syllabus, never against other children.', hi: 'हरा = खुद कर सकते हैं। पीला = लगभग आ गया। लाल = थोड़ा और अभ्यास चाहिए। यह आपके बच्चे की अपनी प्रगति है, दूसरे बच्चों से तुलना नहीं।', te: 'ఆకుపచ్చ = సొంతంగా చేయగలరు. పసుపు = దాదాపు వచ్చింది. ఎరుపు = ఇంకొంచెం సాధన కావాలి. ఇది మీ బిడ్డ సొంత పురోగతి, ఇతర పిల్లలతో పోలిక కాదు.' },
  'p.mastered': { en: 'Can do', hi: 'आता है', te: 'వచ్చు' },
  'p.shaky': { en: 'Nearly there', hi: 'लगभग', te: 'దాదాపు' },
  'p.weak': { en: 'Needs practice', hi: 'अभ्यास चाहिए', te: 'సాధన కావాలి' },
  'p.messages': { en: 'Messages from school', hi: 'स्कूल से संदेश', te: 'స్కూల్ నుండి సందేశాలు' },
  'p.messages.none': { en: 'No messages yet.', hi: 'अभी कोई संदेश नहीं।', te: 'ఇంకా సందేశాలు లేవు.' },
  'p.tutor': { en: 'Home Tutor add-on', hi: 'होम ट्यूटर', te: 'హోమ్ ట్యూటర్' },
  'p.tutor.on': { en: 'Switched on. Your child can ask the tutor after class and at home.', hi: 'चालू है। आपका बच्चा कक्षा के बाद और घर पर ट्यूटर से पूछ सकता है।', te: 'ఆన్‌లో ఉంది. మీ బిడ్డ క్లాస్ తర్వాత, ఇంట్లో ట్యూటర్‌ను అడగవచ్చు.' },
  'p.tutor.off': { en: 'Not switched on. Ask the school office if you would like it.', hi: 'चालू नहीं है। चाहें तो स्कूल कार्यालय से पूछें।', te: 'ఆన్ చేయలేదు. కావాలంటే స్కూల్ ఆఫీసును అడగండి.' },
  'p.data': { en: "My child's data", hi: 'मेरे बच्चे का डेटा', te: 'నా బిడ్డ డేటా' },
  'p.data.sub': { en: 'You can see everything the school app stores about your child, get a copy, or ask for it to be deleted.', hi: 'स्कूल ऐप आपके बच्चे के बारे में जो कुछ रखता है, आप देख सकते हैं, उसकी प्रति ले सकते हैं या हटाने को कह सकते हैं।', te: 'స్కూల్ యాప్ మీ బిడ్డ గురించి ఉంచిన ప్రతిదీ మీరు చూడవచ్చు, కాపీ పొందవచ్చు లేదా తొలగించమని అడగవచ్చు.' },
  'p.data.view': { en: 'See what is stored', hi: 'देखें क्या रखा है', te: 'ఏమి ఉంచారో చూడండి' },
  'p.data.download': { en: 'Download a copy', hi: 'प्रति डाउनलोड करें', te: 'కాపీ డౌన్‌లోడ్ చేయండి' },
  'p.data.export': { en: 'Ask the school for an official copy', hi: 'स्कूल से आधिकारिक प्रति माँगें', te: 'స్కూల్ నుండి అధికారిక కాపీ అడగండి' },
  'p.data.delete': { en: 'Ask for the data to be deleted', hi: 'डेटा हटाने का अनुरोध करें', te: 'డేటా తొలగించమని అడగండి' },
  'p.data.requests': { en: 'Your requests', hi: 'आपके अनुरोध', te: 'మీ అభ్యర్థనలు' },
  'p.access': { en: "Who has looked at my child's data", hi: 'मेरे बच्चे का डेटा किसने देखा', te: 'నా బిడ్డ డేటాను ఎవరు చూశారు' },
  'r.play': { en: 'Play', hi: 'चलाएँ', te: 'ప్లే' },
  'r.pause': { en: 'Pause', hi: 'रोकें', te: 'ఆపు' },
  'r.speed': { en: 'Speed', hi: 'गति', te: 'వేగం' },
  'r.steps': { en: 'Lesson steps', hi: 'पाठ के चरण', te: 'పాఠం దశలు' },
  'r.done': { en: 'That was the lesson', hi: 'पाठ यहीं तक था', te: 'పాఠం ఇంతవరకే' },
  'r.again': { en: 'Watch again', hi: 'फिर देखें', te: 'మళ్ళీ చూడండి' },
  'r.en.only': { en: 'This step is only available in English.', hi: 'यह चरण केवल अंग्रेज़ी में उपलब्ध है।', te: 'ఈ దశ ఇంగ్లీషులో మాత్రమే ఉంది.' },
} satisfies Record<string, Row>;

export type StrKey = keyof typeof S;
/** Looks up a UI string; falls back to English. `{name}` placeholders are filled from `vars`. */
export function tr(key: StrKey, lang: Lang = 'en', vars?: Record<string, string | number>): string {
  const row: Row = S[key];
  let out = row?.[lang] ?? row?.en ?? String(key);
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}
export function asLang(v: unknown): Lang { return v === 'hi' || v === 'te' ? v : 'en'; }
export const STRING_KEYS = Object.keys(S) as StrKey[];
export const STRINGS: Record<string, Row> = S;

const KEY = 'classroom.ui.lang';
/** UI language for this device (parents choose it; students get it from their profile unless they changed it). */
export function useLang(initial?: string | null): [Lang, (l: Lang) => void] {
  const read = (): Lang | null => { try { const v = localStorage.getItem(KEY); return v ? asLang(v) : null; } catch { return null; } };
  const [lang, setLang] = useState<Lang>(() => read() ?? asLang(initial));
  useEffect(() => { if (read() == null && initial) setLang(asLang(initial)); /* profile language arrives after load */ }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = useCallback((l: Lang) => { try { localStorage.setItem(KEY, l); } catch { /* private mode */ } setLang(l); }, []);
  return [lang, set];
}
