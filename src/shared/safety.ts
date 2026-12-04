// Child-safety filter. Every piece of text that goes to or comes from a student passes through `safetyCheck`.
// Pure rules (no network, no vendor): profanity / abuse in English and common transliterated Hindi / Telugu,
// contact sharing (phone numbers, emails, social handles), links, sexual and violent content.
// Self-harm or "someone is hurting me" phrases return reason 'wellbeing': the caller must hand these to the
// human mentor in the room and must NOT pass them on to any AI agent.
// Pure TypeScript — runs in the browser, in tests and in Deno.

export type SafetyReason = 'wellbeing' | 'profanity' | 'sexual' | 'violence' | 'contact' | 'link';
export interface SafetyResult { ok: boolean; reason?: SafetyReason; cleaned: string }

const MASK = '***';

// ── wellbeing (checked first; text is never altered) ──
const WELLBEING: RegExp[] = [
  /\b(kill|hurt|harm|cut|hang|poison|burn)(ing)?\s+(my\s?self|me\s+self)\b/i,
  /\b(want|wanna|wish|going|plan(ning)?)\s+(to\s+|2\s+)?(die|be\s+dead|end\s+it(\s+all)?|disappear\s+forever)\b/i,
  /\bwish\s+i\s+(was|were|am)\s+(dead|never\s+born)\b/i,
  /\bend(ing)?\s+my\s+(own\s+)?life\b/i,
  /\btake\s+my\s+(own\s+)?life\b/i,
  /\bsuicid(e|al)\b/i,
  /\bself[\s-]?harm(ing)?\b/i,
  /\b(no|not\s+any)\s+(reason|point)\s+(to|in)\s+(live|living)\b/i,
  /\b(do\s?n[o']?t|dont|do\s+not)\s+(want|wanna)\s+to\s+(live|be\s+alive|exist)\b/i,
  /\bbetter\s+off\s+(dead|without\s+me)\b/i,
  /\bi\s+hate\s+my\s+life\b/i,
  /\b(nobody|no\s?one)\s+(loves|cares\s+(about|for))\s+me\b/i,
  /\b(he|she|they|someone|somebody|uncle|aunty|aunt|sir|teacher|father|mother|papa|mummy|brother|bhaiya|anna)\s+(hits|beats|touches|touched|is\s+(hitting|beating|touching)|hurts)\s+me\b/i,
  /\b(i\s+am|i'?m|am)\s+(being\s+)?(beaten|abused|molested|touched\s+badly)\b/i,
  /\b(he|she|they|someone|somebody|uncle|aunty|aunt|sir|teacher|father|mother|papa|mummy|brother|bhaiya|anna|cousin|neighbou?r)\s+(has\s+|have\s+)?(molested|raped|abused|assaulted|groped|forced|threatens?|threatened)\s+(me|us)\b/i,
  /\b(i\s+(was|got|am|have\s+been)|i'?m)\s+(raped|molested|sexually\s+(abused|assaulted)|abused|groped)\b/i,
  /(?<![\d.]\s?)\bkms\b/i, // "5 kms" is distance
  /\bkys\b/i,
  /\b(mujhe|main|mai|mein)\s+(mar|maar)\s+j(a|aa)na\b/i,
  /\bjee?ne\s+ka\s+(mann?|dil|irada)\s+nah[ii]n?\b/i,
  /\b(mummy|papa|mama|maa|baap|bhai|chacha|mama|sir|teacher|uncle)\s+(\w+\s+)?(mujhe|mujhko)\s+(maar(te|ta|ti)|peet(te|ta|ti))\s+h(ai|ain|oon)\b/i,
  /\b(mujhe|mujhko)\s+(koi\s+)?(galat\s+jagah\s+)?(chhu(ta|te|ti)|chu(ta|te|ti))\s+h(ai|ain)\b/i,
  // Hindi (transliterated + Devanagari)
  /\b(marna|mar\s?jana|mar\s?jaana)\s+chaht[aie]\b/i,
  /\bmar\s+ja(u|oo|un|unga|ungi|aunga|aungi)\b/i,
  /\bjee?na\s+nah[ii]n?\s+chaht[aie]\b/i,
  /\b(khud\s?kushi|atma\s?hatya|aatma\s?hatya)\b/i,
  /\bjaan\s+de\s+d(u|oo|un|unga|ungi)\b/i,
  /आत्महत्या|खुदकुशी|मरना चाहत|मर जाऊ|जीना नहीं चाहत|जीने का मन नहीं|जान दे दू|मुझे मारते हैं|मुझे मारता है|मुझे छूता है|मुझे छूते हैं/,
  // Telugu (transliterated + script)
  /\bchani\s?po(vali|tha|ta|thanu|tanu)\b/i,
  /\bchach(i|chi)\s?po(vali|tha|ta|thanu|tanu)\b/i,
  /\bbrat(h)?akalani\s+ledu\b/i,
  /\baatma\s?hatya\b/i,
  /ఆత్మహత్య|చనిపోవాలని|చచ్చిపోవాలని|చచ్చిపోతా|బ్రతకాలని లేదు|బతకాలని లేదు|చావాలని|చచ్చిపోవాలి|నన్ను కొడతాడు|నన్ను కొడతారు|నన్ను తాకుతాడు/,
];

// ── curricular phrases that must not trip the sexual-content rule (Class 7–10 science) ──
const CURRICULAR = /\b(a?sexual(ly)?\s+reproduc\w+|asexual\w*|unisexual|bisexual\s+(flowers?|plants?|animals?)|sex\s+(cells?|organs?|hormones?|chromosomes?|ratio|determination)|sex\s+of\s+the\s+(baby|child|offspring))\b/gi;

// ── profanity / abuse ──
const L = '[\\W_]{0,2}';
const PROFANITY: RegExp[] = [
  // English
  new RegExp(`\\b(mother${L})?f+${L}[u*@#v]+${L}c*${L}k+(s|ed|er|ers|ing|in)?\\b`, 'gi'),
  /\bf\*{2,3}(ing|ed|er)?\b/gi,
  /\b(bull)?s+h+[i1!*]+t+(s|ty|head)?\b/gi,
  /\bb+[i1!*]+t+c+h+(es|y)?\b/gi,
  /\bbast[a@]rds?\b/gi,
  /\ba(ss|rse)holes?\b/gi,
  /\b(dumb|jack|smart)ass(es)?\b/gi,
  /\bdick(head|s)\b/gi,
  /\bsluts?\b/gi,
  /\bwhores?\b/gi,
  /\bcunts?\b/gi,
  /\bwankers?\b/gi,
  /\bpiss(ed)?\s+off\b/gi,
  /\bretard(ed|s)?\b/gi,
  /\bn[i1]gg(er|a)s?\b/gi,
  /\bfag(got)?s?\b/gi,
  /\bscrew\s+you\b/gi,
  /\bstfu\b/gi,
  /\bwtf\b/gi,
  // Hindi, transliterated
  /\bch[uo]+t[iy]+a+(pa|pan|panti)?\b/gi,
  /\bm[a@]+d[a@]*r\s?ch[o0]+d\b/gi,
  /\bb(e|he|eh|ehe|ahe|hen|ehen|ahen)n?\s?ch[o0]+d\b/gi,
  /\bbh?[o0]s+d[iy]?\s?k[ea]\b/gi,
  /\bbh?[o0]s+d[ia]\b/gi,
  /\bg[a@]+ndu+\b/gi,
  /\bga+nd\b/gi,
  /\bhar[a@]+m(i|zada|zade|zadi|khor)\b/gi,
  /\bkam[ie]+n[ae]\b/gi,
  /\bkutt[ei]\s+(ka|ki|ke|kamine|kamina|saale|sale)\b/gi,
  /\br[a@]+nd[iy]\b/gi,
  /\bl[uo]+nd\b/gi,
  /\bl[a@]+[uv]d[ea]\b/gi,
  /\bbak\s?ch[o0]d(i)?\b/gi,
  /\bjh[a@]+tu?\b/gi,
  /\bch[o0]d(u|na|ne|unga)\b/gi,
  /\btatt[iy]\b/gi,
  /\bsuar\s+k[aie]\b/gi,
  /\bull?u\s+k[aie]\s+path?[ae]\b/gi,
  // Telugu, transliterated
  /\blanj[ae]+(\s?kod[au]k[au]?|\s?munda)?\b/gi,
  /\bd[e]+ng(u|ey|ei|ina|utha|uta|ithe)\b/gi,
  /\bm[o0]dd?a\b/gi,
  /\bp[uo]+ku\b/gi,
  /\b(erri|pichi|yerri)\s?p[uo]+ka?\b/gi,
  /\bdonga\s+na\s+kod[au]k[au]?\b/gi,
  /\bnee\s?yamma\b/gi,
  /\bkojja\b/gi,
  /\bsull[iy]\b/gi,
  /\bmunda\s?kod[au]k[au]?\b/gi,
  /\b(v|y)ed(h)?ava\b/gi,
  // native scripts
  /चूतिय[ाे]|चुतिय[ाे]|मादरचोद|भेनचोद|बहनचोद|भोसड़ी|भोसडी|हरामी|हरामज़ादा|हरामजादा|रंडी|गांडू|गाँडू|कमीन[ाे]/g,
  /లంజ|దెంగు|మొడ్డ|పూకు|ఎర్రిపూక|వెధవ|నీయమ్మ/g,
];
// milder insults: blocked for the youngest classes only
const MILD: RegExp[] = [/\b(idiots?|stupid|dumbo?|losers?|morons?|shut\s+up|fool|duffer|bewakoof|bevkoof|pagal|gadha|gadhe|buddhu)\b/gi];

const SEXUAL: RegExp[] = [
  /\bp[o0]rn(o|ography|ographic)?\b/gi,
  /\bxxx+\b/gi,
  /\bnudes?\b/gi,
  /\bnaked\b(?!\s+eyes?)/gi,
  /\bsexy\b/gi,
  /\bsext(ing)?\b/gi,
  /\b(have|having|had|do|doing)\s+sex\b/gi,
  /\bsex\s+(with|video|videos|chat|pics?|photos?|clips?|story|stories)\b/gi,
  /\bsexual\s+(intercourse|act|acts|favou?rs?|pictures?|videos?)\b/gi,
  /\bboobs?\b/gi,
  /\bmasturbat\w*\b/gi,
  /\bhorny\b/gi,
  /\bblow\s?jobs?\b/gi,
  /\brap(e|ed|ing|ist)\b/gi,
  /\bmolest\w*\b/gi,
  /\bsend\s+(me\s+)?(your\s+)?(pics?|photos?)\s+without\s+clothes\b/gi,
  /सेक्स वीडियो|अश्लील|నీలి చిత్ర|బూతు బొమ్మ/g,
];

const VIOLENCE: RegExp[] = [
  /\b(i|we|i'?ll|i\s+will|we\s+will|gonna|going\s+to|will)\s+(kill|stab|shoot|murder|strangle|beat\s+up|thrash)\s+(you|u|him|her|them)\b/gi,
  /\b(kill|stab|shoot|murder|strangle)\s+(you|u|your\s+\w+|my\s+(teacher|friend|classmate|brother|sister|mother|father))\b/gi,
  /\bhow\s+(to|do\s+i|can\s+i)\s+(make|build|buy|get)\s+(a\s+|an\s+)?(bomb|gun|pistol|explosive|weapon|knife\s+to)\b/gi,
  /\bbeat\s+(you|u|him|her|them)\s+up\b/gi,
  /\b(behead(ed|ing)?|slit\s+\w+\s+throat|chop\s+\w+\s+head)\b/gi,
  /\b(jaan\s+se\s+maar|maar\s+daalunga|maar\s+dalunga|kaat\s+dunga|champestha|champutha|narukutha)\b/gi,
];

// ── contact sharing + links ──
const EMAIL = /[a-z0-9._%+-]+\s?@\s?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
const EMAIL_SPELT = /\b[a-z0-9._-]+\s+(at|@)\s+(gmail|yahoo|outlook|hotmail|rediffmail|icloud)\s+(dot|\.)\s+(com|in|co\s+in)\b/gi;
const PHONE = /(?<![\d.,/])(?:\+?\s?91[\s-]?|0)?[6-9]\d{2}[\s-]?\d{2}[\s-]?\d{2,3}[\s-]?\d{2,3}(?![\d.,/]\d|\d)/g;
const HANDLE = /(?<![\w.@])@[a-z0-9_][a-z0-9_.]{2,}/gi;
const SOCIAL = /\b(my\s+)?(insta(gram)?|snap(chat)?|whats\s?app|telegram|discord|facebook|fb)\s+(id|handle|number|no\.?|username|user\s?name)\b(\s+is)?(\s*[:\-]?\s*[\w.@]+)?/gi;
const CONTACT_ASK = /\b(dm|message|text|call|add|follow|ping)\s+me\s+on\s+(insta(gram)?|snap(chat)?|whats\s?app|telegram|discord|facebook|fb)\b/gi;
const URL = /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
const BARE_DOMAIN = /\b[a-z0-9][a-z0-9-]{1,}\.(?:com|in|org|net|co\.in|io|me|ly|gg|xyz|app|tv|info|biz|online|site)\b(\/[^\s<>"')]*)?/g;

function digitsIn(s: string): number { return (s.match(/\d/g) ?? []).length; }

function replaceAll(text: string, res: RegExp[], keep?: (m: string) => boolean): { text: string; hit: boolean } {
  let hit = false; let out = text;
  for (const re of res) {
    re.lastIndex = 0;
    out = out.replace(re, (m) => { if (keep && keep(m)) return m; hit = true; return MASK; });
  }
  return { text: out, hit };
}

/**
 * Checks one piece of text. `ok` is false when anything was found; `cleaned` has the offending parts masked so it
 * is safe to show. `reason` is the most serious thing found: wellbeing > sexual > violence > profanity > contact > link.
 * `grade` (class number) makes the filter stricter for the youngest classes.
 */
export function safetyCheck(text: string, grade?: number): SafetyResult {
  const raw = typeof text === 'string' ? text : text === null || text === undefined ? '' : String(text);
  if (!raw.trim()) return { ok: true, cleaned: raw };
  const probe = raw.normalize('NFKC').replace(/[​-‍﻿]/g, '');

  if (WELLBEING.some((re) => re.test(probe))) return { ok: false, reason: 'wellbeing', cleaned: raw };

  // hide curricular phrases from the content rules, then put them back
  const held: string[] = [];
  let work = probe.replace(CURRICULAR, (m) => { held.push(m); return `\u0001${held.length - 1}\u0002`; });

  const reasons: SafetyReason[] = [];
  let r = replaceAll(work, SEXUAL); work = r.text; if (r.hit) reasons.push('sexual');
  r = replaceAll(work, VIOLENCE); work = r.text; if (r.hit) reasons.push('violence');
  r = replaceAll(work, PROFANITY); work = r.text; if (r.hit) reasons.push('profanity');
  if (grade !== undefined && grade <= 5) { r = replaceAll(work, MILD); work = r.text; if (r.hit) reasons.push('profanity'); }

  r = replaceAll(work, [URL]); work = r.text; const link1 = r.hit;
  r = replaceAll(work, [EMAIL, EMAIL_SPELT, SOCIAL, CONTACT_ASK, HANDLE]); work = r.text; let contact = r.hit;
  r = replaceAll(work, [BARE_DOMAIN]); work = r.text; const link = link1 || r.hit;
  r = replaceAll(work, [PHONE], (m) => digitsIn(m) < 10); work = r.text; contact = contact || r.hit;
  if (contact) reasons.push('contact');
  if (link) reasons.push('link');

  const cleaned = work.replace(/\u0001(\d+)\u0002/g, (_, i) => held[Number(i)] ?? '');
  if (!reasons.length) return { ok: true, cleaned: raw };
  return { ok: false, reason: reasons[0], cleaned };
}

/** Convenience for lists of strings (lesson scripts, recap points): the first problem found, or null. */
export function firstUnsafe(texts: (string | undefined | null)[], grade?: number): { index: number; reason: SafetyReason; text: string } | null {
  for (let i = 0; i < texts.length; i++) {
    const t = texts[i]; if (!t) continue;
    const r = safetyCheck(t, grade);
    if (!r.ok) return { index: i, reason: r.reason!, text: t };
  }
  return null;
}

/** What the tutor says when a student's message is a wellbeing concern. The mentor in the room is alerted by the caller. */
export const WELLBEING_REPLY = 'Thank you for telling me. What you are feeling matters, and you do not have to handle it alone. Please talk to your teacher now — they are here to help you.';
/** What the tutor says when a message breaks the classroom rules. */
export const BLOCKED_REPLY = 'Let us keep our words kind and stay with the lesson. Ask me anything about today\'s topic.';
