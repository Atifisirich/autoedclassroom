// Teacher ID on the student tablet: private cards, the "Ask my teacher" box and cold-call checks. Pure logic, no React.
import { BLOCKED_REPLY, WELLBEING_REPLY, safetyCheck } from '../../shared/safety';
import type { LiveMsg, PersonalCardKind } from '../../live/channel';

export type Lang = 'en' | 'hi' | 'te';
export interface CardView { id: string; kind: PersonalCardKind; text: string; at: number }
export const MAX_CARDS = 4;

/** Only a card addressed to THIS student is ever kept. Other children's cards are dropped, never stored or shown. */
export function acceptCard(cards: CardView[], studentId: string | null | undefined, msg: Extract<LiveMsg, { t: 'card.personal' }>, now = Date.now()): CardView[] {
  if (!studentId || msg.to !== studentId) return cards;
  const text = (msg.card?.text ?? '').trim().slice(0, 300);
  if (!text) return cards;
  const kind = msg.card.kind;
  if (cards.some((c) => c.kind === kind && c.text === text)) return cards;
  return [...cards, { id: `${now}-${cards.length}`, kind, text, at: now }].slice(-MAX_CARDS);
}
export const dismissCard = (cards: CardView[], id: string): CardView[] => cards.filter((c) => c.id !== id);
/** Easy cards fade after a while; a hint should not hang around once the next step starts. */
export const expireCards = (cards: CardView[], now: number, ttlMs = 180000): CardView[] => cards.filter((c) => now - c.at < ttlMs);

export type QuestionPlan =
  | { action: 'empty' }
  | { action: 'send'; text: string }
  | { action: 'held'; reply: string; reason: string };
/** Checks a child's question before it goes on the class channel. Wellbeing or unsafe words are never sent: the child gets a kind reply instead. */
export function planQuestion(raw: string, grade?: number): QuestionPlan {
  const t = raw.trim().slice(0, 400);
  if (!t) return { action: 'empty' };
  const s = safetyCheck(t, grade);
  if (s.ok) return { action: 'send', text: s.cleaned || t };
  return { action: 'held', reason: s.reason ?? 'blocked', reply: s.reason === 'wellbeing' ? WELLBEING_REPLY : BLOCKED_REPLY };
}
export const questionId = (studentId: string | null | undefined, now = Date.now()) => `q-${(studentId ?? 'x').slice(0, 8)}-${now.toString(36)}`;
export const firstNameOf = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] ?? '';

/** Is the cold call for me? Matches by id when the board sent one, else by first name. */
export function calledMe(msg: Extract<LiveMsg, { t: 'callon' }>, studentId: string | null | undefined, name: string | null | undefined): boolean {
  if (msg.student_id) return msg.student_id === studentId;
  const f = firstNameOf(name).toLowerCase();
  return !!f && msg.first_name.trim().toLowerCase() === f;
}

const S = {
  ask: { en: 'Ask my teacher', hi: 'शिक्षक से पूछें', te: 'నా టీచర్‌ని అడగండి' },
  ph: { en: 'Type your question', hi: 'अपना सवाल लिखें', te: 'మీ ప్రశ్న రాయండి' },
  send: { en: 'Send', hi: 'भेजें', te: 'పంపండి' },
  sent: { en: 'Sent. Your teacher will take it soon.', hi: 'भेज दिया। शिक्षक जल्द देखेंगे।', te: 'పంపాం. టీచర్ త్వరలో చూస్తారు.' },
  answered: { en: 'Your teacher answered on the board.', hi: 'शिक्षक ने बोर्ड पर जवाब दिया।', te: 'టీచర్ బోర్డుపై జవాబు ఇచ్చారు.' },
  skipped: { en: 'Your teacher will talk to you about it.', hi: 'शिक्षक आपसे इसके बारे में बात करेंगे।', te: 'టీచర్ దీని గురించి మీతో మాట్లాడతారు.' },
  mic: { en: 'Speak', hi: 'बोलें', te: 'మాట్లాడండి' },
  stop: { en: 'Stop', hi: 'रुकें', te: 'ఆపండి' },
  mine: { en: 'Just for you', hi: 'सिर्फ आपके लिए', te: 'మీ కోసం మాత్రమే' },
  yourTurn: { en: 'Your turn!', hi: 'आपकी बारी!', te: 'మీ వంతు!' },
  asking: { en: 'Your teacher is asking', hi: 'शिक्षक पूछ रहे हैं', te: 'టీచర్ అడుగుతున్నారు' },
  close: { en: 'Close', hi: 'बंद करें', te: 'మూసివేయి' },
  easier: { en: 'An easier try', hi: 'आसान तरीका', te: 'సులభమైన ప్రయత్నం' },
  extension: { en: 'A challenge', hi: 'एक चुनौती', te: 'ఒక సవాలు' },
  hint: { en: 'A hint', hi: 'एक संकेत', te: 'ఒక సూచన' },
  praise: { en: 'Well done', hi: 'शाबाश', te: 'భేష్' },
} as const;
export type PKey = keyof typeof S;
export const ptr = (k: PKey, lang: Lang = 'en'): string => (S[k] as Record<string, string>)[lang] ?? S[k].en;
export const CARD_ICON: Record<PersonalCardKind, string> = { easier: '🌱', extension: '🚀', hint: '💡', praise: '⭐' };
