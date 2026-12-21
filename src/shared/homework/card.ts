// The personal feedback card: kind, plain language, in the child's language. Rule-based by default (always works);
// an LLM may rewrite it, but only a card that passes the safety + kindness checks is ever used.
import { safetyCheck } from '../safety.ts';
import type { Question, QuestionResult } from '../types.ts';
import type { Lang } from '../teaching/types.ts';

export type SubjectKind = 'maths' | 'science' | 'language' | 'social' | 'other';
export interface CardText { strengths: string[]; fix: string[]; do_next: string[]; summary: string }
export interface CardInput {
  lang: Lang; firstName?: string; subject?: string;
  items: Question[]; results: QuestionResult[];
  skills?: { id: string; name: string }[];
  errorPatterns?: string[];
  recheckOn?: string | null;     // YYYY-MM-DD
  practiceCount?: number;        // questions in the practice set (0 / undefined = none)
}

export function subjectKind(subject?: string | null): SubjectKind {
  const s = (subject ?? '').toLowerCase();
  if (/math|ganit|गणित|గణిత/.test(s)) return 'maths';
  if (/scien|biolog|physic|chemi|evs|विज्ञान|సైన్స్/.test(s)) return 'science';
  if (/english|hindi|telugu|language|sanskrit/.test(s)) return 'language';
  if (/social|history|geograph|civics|sst/.test(s)) return 'social';
  return 'other';
}

const WEEKDAYS: Record<Lang, string[]> = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hi: ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'],
  te: ['ఆదివారం', 'సోమవారం', 'మంగళవారం', 'బుధవారం', 'గురువారం', 'శుక్రవారం', 'శనివారం'],
};
export function dayName(iso: string, lang: Lang): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : WEEKDAYS[lang][d.getUTCDay()];
}

/** Friendly wording for the slips the marker already recognises (grade.ts ERROR_PATTERNS). */
const PATTERN_TEXT: { match: RegExp; t: Record<Lang, string> }[] = [
  { match: /sign error/i, t: { en: 'when a term moves across the = sign, its sign changes', hi: '= के पार जाने पर संख्या का चिह्न बदल जाता है', te: '= దాటినప్పుడు సంఖ్య గుర్తు మారుతుంది' } },
  { match: /carry/i, t: { en: 'remember to carry over to the next place', hi: 'अगले स्थान पर हासिल (कैरी) जोड़ना याद रखें', te: 'తర్వాతి స్థానానికి క్యారీ చేర్చడం గుర్తుంచుకోండి' } },
  { match: /one side/i, t: { en: 'do the same thing on both sides', hi: 'दोनों तरफ़ एक ही क्रिया करें', te: 'రెండు వైపులా ఒకే పని చేయండి' } },
  { match: /arithmetic slip/i, t: { en: 'the method was right, so check the small sums again', hi: 'तरीका सही था, बस छोटे जोड़-घटाव दोबारा जाँचें', te: 'పద్ధతి సరైనదే, చిన్న లెక్కలను మళ్ళీ చూడండి' } },
  { match: /fraction/i, t: { en: 'when adding fractions, make the bottom numbers the same first — do not add the bottoms', hi: 'भिन्न जोड़ते समय पहले नीचे की संख्याएँ बराबर करें — नीचे वाली संख्याएँ न जोड़ें', te: 'భిన్నాలు కూడేటప్పుడు ముందు కింది సంఖ్యలను సమానం చేయండి — కింది సంఖ్యలను కూడకండి' } },
  { match: /unit/i, t: { en: 'write the unit (cm, kg, ...) with the answer', hi: 'उत्तर के साथ इकाई (सेमी, किग्रा...) लिखें', te: 'సమాధానంతో పాటు యూనిట్ (సెం.మీ, కి.గ్రా...) రాయండి' } },
  { match: /spelling/i, t: { en: 'check the spelling of the key words', hi: 'मुख्य शब्दों की वर्तनी जाँचें', te: 'ముఖ్య పదాల స్పెల్లింగ్ చూడండి' } },
];
export function patternText(pattern: string, lang: Lang): string | null {
  return PATTERN_TEXT.find((p) => p.match.test(pattern))?.t[lang] ?? null;
}

interface Tpl {
  labels: { strong: string; fix: string; do: string };
  right: (n: number, m: number) => string;
  skillGood: (s: string) => string;
  allRight: string; nothingToFix: string; challenge: string;
  fixGeneric: Record<SubjectKind, (s: string) => string>;
  fixWith: (s: string, p: string) => string;
  tip: Record<SubjectKind, string>;
  practice: (n: number, s: string) => string;
  recheck: (day: string) => string;
}
const T: Record<Lang, Tpl> = {
  en: {
    labels: { strong: 'Strong', fix: 'Fix', do: 'Do' },
    right: (n, m) => `You got ${n} of ${m} questions right.`,
    skillGood: (s) => `You are doing well with ${s}.`,
    allRight: 'Every answer was right. Lovely work!', nothingToFix: 'Nothing to fix this time.', challenge: 'Try one challenge question from your teacher.',
    fixGeneric: {
      maths: (s) => `${s}: check your working one line at a time to find where the answer changed.`,
      science: (s) => `${s}: use the exact key word, name the part or process, and say why it happens.`,
      language: (s) => `${s}: read the question again and make sure your answer says what it asks.`,
      social: (s) => `${s}: add who, when and why in your answer.`,
      other: (s) => `${s}: read the question again slowly and match your answer to it.`,
    },
    fixWith: (s, p) => `${s}: ${p}.`,
    tip: { maths: 'Write every step on a new line.', science: 'Draw the diagram once and say each label aloud.', language: 'Read your answer aloud before you hand it in.', social: 'Say the answer in your own words to someone at home.', other: 'Read the question twice before you answer.' },
    practice: (n, s) => `Do the ${n} practice questions on ${s} (open "Practice").`,
    recheck: (d) => `I will check again on ${d}.`,
  },
  hi: {
    labels: { strong: 'मज़बूत', fix: 'सुधारें', do: 'करें' },
    right: (n, m) => `आपने ${m} में से ${n} सवाल सही किए।`,
    skillGood: (s) => `${s} में आप अच्छा कर रहे हैं।`,
    allRight: 'हर जवाब सही था। बहुत बढ़िया!', nothingToFix: 'इस बार सुधारने को कुछ नहीं।', challenge: 'शिक्षक से एक चुनौती वाला सवाल माँगिए।',
    fixGeneric: {
      maths: (s) => `${s}: अपना हल एक-एक पंक्ति में जाँचिए, देखिए उत्तर कहाँ बदला।`,
      science: (s) => `${s}: सही मुख्य शब्द लिखिए, भाग या प्रक्रिया का नाम बताइए और कारण भी लिखिए।`,
      language: (s) => `${s}: सवाल फिर से पढ़िए और देखिए कि उत्तर वही कहता है जो पूछा गया है।`,
      social: (s) => `${s}: उत्तर में कौन, कब और क्यों जोड़िए।`,
      other: (s) => `${s}: सवाल धीरे से दोबारा पढ़िए और उत्तर उससे मिलाइए।`,
    },
    fixWith: (s, p) => `${s}: ${p}।`,
    tip: { maths: 'हर चरण नई पंक्ति में लिखिए।', science: 'चित्र एक बार बनाइए और हर नाम ज़ोर से बोलिए।', language: 'जमा करने से पहले अपना उत्तर ज़ोर से पढ़िए।', social: 'घर पर किसी को उत्तर अपने शब्दों में सुनाइए।', other: 'उत्तर देने से पहले सवाल दो बार पढ़िए।' },
    practice: (n, s) => `${s} के ${n} अभ्यास सवाल कीजिए ("अभ्यास" खोलें)।`,
    recheck: (d) => `मैं ${d} को फिर देखूँगा/देखूँगी।`,
  },
  te: {
    labels: { strong: 'బలం', fix: 'సరిచేయాలి', do: 'చేయండి' },
    right: (n, m) => `${m} ప్రశ్నల్లో ${n} సరిగ్గా చేశారు.`,
    skillGood: (s) => `${s}లో మీరు బాగా చేస్తున్నారు.`,
    allRight: 'ప్రతి జవాబు సరైనదే. చాలా బాగుంది!', nothingToFix: 'ఈసారి సరిచేయాల్సింది ఏమీ లేదు.', challenge: 'టీచర్‌ను ఒక సవాలు ప్రశ్న అడగండి.',
    fixGeneric: {
      maths: (s) => `${s}: మీ లెక్కను ఒక్కో వరుసగా చూసి, జవాబు ఎక్కడ మారిందో కనుక్కోండి.`,
      science: (s) => `${s}: సరైన ముఖ్య పదం రాయండి, భాగం లేదా ప్రక్రియ పేరు చెప్పండి, ఎందుకో కూడా రాయండి.`,
      language: (s) => `${s}: ప్రశ్నను మళ్ళీ చదివి, జవాబు అదే చెబుతోందో చూడండి.`,
      social: (s) => `${s}: జవాబులో ఎవరు, ఎప్పుడు, ఎందుకు చేర్చండి.`,
      other: (s) => `${s}: ప్రశ్నను నెమ్మదిగా మళ్ళీ చదివి జవాబును దానికి సరిపోల్చండి.`,
    },
    fixWith: (s, p) => `${s}: ${p}.`,
    tip: { maths: 'ప్రతి అడుగు కొత్త వరుసలో రాయండి.', science: 'బొమ్మ ఒకసారి గీసి, ప్రతి పేరును గట్టిగా చెప్పండి.', language: 'ఇచ్చే ముందు మీ జవాబును గట్టిగా చదవండి.', social: 'ఇంట్లో ఒకరికి జవాబును మీ మాటల్లో చెప్పండి.', other: 'జవాబు రాసే ముందు ప్రశ్నను రెండుసార్లు చదవండి.' },
    practice: (n, s) => `${s}పై ${n} ప్రాక్టీస్ ప్రశ్నలు చేయండి ("ప్రాక్టీస్" తెరవండి).`,
    recheck: (d) => `నేను ${d} మళ్ళీ చూస్తాను.`,
  },
};
export const cardLabels = (lang: Lang) => T[lang].labels;

const skillName = (id: string | undefined, skills: CardInput['skills'], subject?: string): string => {
  const n = skills?.find((s) => s.id === id)?.name;
  if (n) return n;
  if (id) return id.replace(/[_-]+/g, ' ').trim();
  return subject ?? '';
};

/** The skill the child lost the most marks on (null when nothing was lost). */
export function weakSkill(items: Question[], results: QuestionResult[]): { id: string | undefined; lost: number; wrongIds: string[] } | null {
  const lost = new Map<string, { lost: number; ids: string[] }>();
  for (const r of results) {
    const q = items.find((i) => i.id === r.id); if (!q || r.needsReview) continue;
    const d = Math.max(0, r.max - r.marks); if (d <= 0) continue;
    const k = q.skill ?? '';
    const e = lost.get(k) ?? { lost: 0, ids: [] }; e.lost += d; e.ids.push(q.id); lost.set(k, e);
  }
  let best: [string, { lost: number; ids: string[] }] | null = null;
  for (const e of lost) if (!best || e[1].lost > best[1].lost) best = e;
  return best ? { id: best[0] || undefined, lost: best[1].lost, wrongIds: best[1].ids } : null;
}

export function composeSummary(lang: Lang, c: Pick<CardText, 'strengths' | 'fix' | 'do_next'>, recheckOn?: string | null): string {
  const t = T[lang]; const L = t.labels;
  const parts = [`${L.strong}: ${c.strengths[0] ?? ''}`.trim(), `${L.fix}: ${c.fix[0] ?? ''}`.trim(), `${L.do}: ${c.do_next.slice(0, 2).join(' ')}`.trim()];
  if (recheckOn) parts.push(t.recheck(dayName(recheckOn, lang)));
  return parts.join(' ');
}

/** Always works: no network, no key. Different for a maths child and a biology child because the tips and the wording follow the subject. */
export function ruleCard(i: CardInput): CardText {
  const t = T[i.lang]; const kind = subjectKind(i.subject);
  const scored = i.results.filter((r) => !r.needsReview);
  const total = scored.length || i.results.length;
  const right = scored.filter((r) => r.correct).length;
  const weak = weakSkill(i.items, i.results);
  const strengths: string[] = []; const fix: string[] = []; const doNext: string[] = [];

  if (!weak) {
    strengths.push(t.allRight); fix.push(t.nothingToFix); doNext.push(t.challenge);
  } else {
    strengths.push(t.right(right, total));
    const goodSkills = [...new Set(i.items.filter((q) => i.results.find((r) => r.id === q.id)?.correct).map((q) => q.skill).filter((s): s is string => !!s && s !== weak.id))];
    if (goodSkills[0]) strengths.push(t.skillGood(skillName(goodSkills[0], i.skills, i.subject)));
    const sk = skillName(weak.id, i.skills, i.subject);
    const pat = (i.errorPatterns ?? []).map((p) => patternText(p, i.lang)).find((x): x is string => !!x);
    fix.push(kind === 'maths' && pat ? t.fixWith(sk, pat) : t.fixGeneric[kind](sk));
    if ((i.practiceCount ?? 0) > 0) doNext.push(t.practice(i.practiceCount!, sk));
    doNext.push(t.tip[kind]);
  }
  const summary = composeSummary(i.lang, { strengths, fix, do_next: doNext }, weak ? i.recheckOn : null);
  return { strengths, fix, do_next: doNext, summary };
}

// ───────── guard rails for anything an LLM wrote ─────────
const SHAMING = /\b(stupid|dumb|idiot|lazy|careless|failed|failure|useless|hopeless|worst|silly|pathetic|disappoint\w*|ashamed|shame)\b/i;
export const isKind = (text: string): boolean => !SHAMING.test(text);

const trimList = (a: unknown, n: number, max: number): string[] | null => {
  if (!Array.isArray(a)) return null;
  const out = a.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean).slice(0, n).map((x) => x.slice(0, max));
  return out.length ? out : null;
};

/** The model's JSON -> a card, or null when it is malformed, unsafe or unkind (the caller then uses ruleCard). */
export function parseLLMCard(raw: string, lang: Lang, recheckOn?: string | null, grade?: number): CardText | null {
  const s = String(raw ?? ''); const a = s.indexOf('{'); const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let d: any; try { d = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  const strengths = trimList(d?.strengths, 3, 220), fix = trimList(d?.fix, 3, 260), do_next = trimList(d?.do_next, 3, 220);
  if (!strengths || !fix || !do_next) return null;
  const all = [...strengths, ...fix, ...do_next];
  if (all.some((x) => !safetyCheck(x, grade).ok || !isKind(x))) return null;
  if (lang !== 'en' && !all.some((x) => /[^\x00-\x7f]/.test(x))) return null;   // asked for hi/te but came back in English
  return { strengths, fix, do_next, summary: composeSummary(lang, { strengths, fix, do_next }, recheckOn) };
}

export function cardPrompt(i: CardInput, draft: CardText): { system: string; prompt: string } {
  const lang = { en: 'simple English', hi: 'simple Hindi (Devanagari)', te: 'simple Telugu (Telugu script)' }[i.lang];
  const system = [
    `You write a short feedback card for a school child (age 10-14) in ${lang}. Be kind, specific and encouraging. Never shame, compare with other children, or mention marks as a judgement.`,
    'Keep to the facts given. Do not invent mistakes. Do not give contact details, links or advice about anything but the schoolwork.',
    'Reply with JSON only: {"strengths": [1-2 short strings], "fix": [1 short string naming the skill and the likely slip], "do_next": [1-2 short, concrete actions]}.',
  ].join('\n');
  const wrong = i.results.filter((r) => !r.correct && !r.needsReview).map((r) => {
    const q = i.items.find((x) => x.id === r.id); return `- ${(q?.text ?? '').slice(0, 140)} (skill: ${q?.skill ?? 'n/a'})`;
  }).slice(0, 5).join('\n');
  const prompt = `Subject: ${i.subject ?? 'school'}\nSkill to fix: ${draft.fix[0] ?? ''}\nQuestions that went wrong:\n${wrong || '(none)'}\nKnown slips: ${(i.errorPatterns ?? []).slice(0, 3).join('; ') || 'none'}\nDraft to improve:\n${JSON.stringify({ strengths: draft.strengths, fix: draft.fix, do_next: draft.do_next })}`;
  return { system, prompt };
}
