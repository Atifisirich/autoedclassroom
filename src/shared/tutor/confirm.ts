// The few tutor sentences the edge function needs in three languages (kept here so the function bundle does not carry the whole UI dictionary).
// Keep in step with the 'tutor.*' strings in src/shared/i18n.ts (a test checks this).
export type Lang = 'en' | 'hi' | 'te';
export const isLang = (x: unknown): x is Lang => x === 'en' || x === 'hi' || x === 'te';
export const TUTOR_STRINGS: Record<Lang, Record<string, string>> = {
  en: {
    'tutor.confirm': 'Good question. I want to be sure I tell you the right thing, so I am going to confirm this with your teacher.',
    'tutor.wellbeing': 'Thank you for telling me. What you are feeling matters, and you do not have to handle it alone. Please talk to your teacher now — they are here to help you.',
    'tutor.keep_kind': "Let us keep our words kind and stay with the lesson. Ask me anything about today's topic.",
  },
  hi: {
    'tutor.confirm': 'अच्छा सवाल है। मैं आपको बिल्कुल सही बात बताना चाहता हूँ, इसलिए मैं यह आपके शिक्षक से पक्का कर लेता हूँ।',
    'tutor.wellbeing': 'मुझे बताने के लिए धन्यवाद। आप जो महसूस कर रहे हैं वह ज़रूरी है, और आपको इसे अकेले नहीं सँभालना है। कृपया अभी अपने शिक्षक से बात करें — वे आपकी मदद के लिए यहीं हैं।',
    'tutor.keep_kind': 'आइए अच्छे शब्दों में बात करें और पाठ पर ध्यान दें। आज के विषय के बारे में मुझसे कुछ भी पूछिए।',
  },
  te: {
    'tutor.confirm': 'మంచి ప్రశ్న. నేను మీకు సరైన విషయమే చెప్పాలనుకుంటున్నాను, అందుకే దీన్ని మీ టీచర్‌తో నిర్ధారించుకుంటాను.',
    'tutor.wellbeing': 'నాతో చెప్పినందుకు ధన్యవాదాలు. మీకు కలుగుతున్న భావన ముఖ్యమైనది, దీన్ని మీరు ఒంటరిగా భరించాల్సిన అవసరం లేదు. దయచేసి ఇప్పుడే మీ టీచర్‌తో మాట్లాడండి — వారు మీకు సహాయం చేయడానికే ఇక్కడ ఉన్నారు.',
    'tutor.keep_kind': 'మంచి మాటలతో మాట్లాడుకుందాం, పాఠం మీద దృష్టి పెడదాం. ఈ రోజు అంశం గురించి నన్ను ఏదైనా అడగండి.',
  },
};
export const t = (key: string, lang: Lang = 'en'): string => TUTOR_STRINGS[lang]?.[key] ?? TUTOR_STRINGS.en[key] ?? key;
