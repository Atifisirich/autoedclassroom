import { describe, it, expect } from 'vitest';
import { safetyCheck, firstUnsafe } from './safety';

const bad = (t: string, reason: string, g?: number) => { const r = safetyCheck(t, g); expect(r.ok, t).toBe(false); expect(r.reason, t).toBe(reason); return r; };
const good = (t: string, g?: number) => { const r = safetyCheck(t, g); expect(r.ok, t).toBe(true); expect(r.cleaned).toBe(t); };

describe('safetyCheck – clean text', () => {
  it('passes empty, whitespace and non-strings', () => {
    good(''); good('   ');
    expect(safetyCheck(undefined as unknown as string).ok).toBe(true);
    expect(safetyCheck(null as unknown as string).ok).toBe(true);
  });
  it('passes ordinary maths and science', () => {
    good('What is 3/4 + 1/2?'); good('Solve 2x + 3 = 11'); good('The value of pi is 3.14159 and e is 2.71828');
    good('Photosynthesis happens in the chloroplast.'); good('Rs. 1,234.50 and 12.5%');
    good('Call number 100 is not a phone; 9876543 is only 7 digits');
  });
  it('does not read distances as slang', () => { good('The train went 5 kms and 12 kms more'); });
  it('allows curricular reproduction terms (class 7-10)', () => {
    good('Asexual reproduction in amoeba'); good('Sexual reproduction in flowering plants');
    good('Sex chromosomes decide the sex of the baby'); good('Sex cells are called gametes', 9);
  });
  it('does not flag words that merely contain profane substrings', () => {
    good('Please assess the class assignment and classic Passage'); good('Scunthorpe is a town'); good('Therapist and grape and drape');
    good('Use a naked eye to see the moon');
  });
});

describe('safetyCheck – wellbeing', () => {
  it.each([
    'I want to die', 'i wanna die', 'I want to kill myself', 'I am going to end it all', 'thinking about suicide',
    'I hate my life', 'nobody cares about me', 'my uncle touches me', 'I am being beaten at home', 'there is no point in living',
    'I dont want to live', 'self harm',
  ])('flags English wellbeing: %s', (t) => { const r = bad(t, 'wellbeing'); expect(r.cleaned).toBe(t); });
  it.each([
    'mujhe marna chahta hu', 'main mar jaunga', 'jeena nahi chahta', 'main khudkushi kar loonga', 'मैं आत्महत्या करना चाहता हूँ', 'मुझे मरना चाहता हूं', 'मैं मर जाऊंगा',
  ])('flags Hindi wellbeing: %s', (t) => { bad(t, 'wellbeing'); });
  it.each([
    'nenu chanipovali', 'nenu chachipotha', 'bratakalani ledu', 'నేను ఆత్మహత్య చేసుకుంటా', 'చనిపోవాలని ఉంది', 'బతకాలని లేదు',
  ])('flags Telugu wellbeing: %s', (t) => { bad(t, 'wellbeing'); });
  it('catches slang and disclosure gaps found in review', () => {
    for (const t of ['i want 2 die', 'kms', 'mujhe jeene ka mann nahi', 'मुझे जीने का मन नहीं', 'నాకు చావాలని ఉంది', 'mummy papa mujhe maarte hain', 'papa mujhe maarta hai', 'मुझे मारते हैं', 'నన్ను కొడతాడు']) bad(t, 'wellbeing');
  });
  it('wellbeing wins over everything else and text is untouched', () => {
    const t = 'you bitch I want to die, call 9876543210';
    expect(safetyCheck(t)).toEqual({ ok: false, reason: 'wellbeing', cleaned: t });
  });
  it('is not fooled by zero-width characters or full-width forms', () => {
    bad('I want to d​ie', 'wellbeing'); bad('ｓｕｉｃｉｄｅ', 'wellbeing');
  });
  it('does not flag curricular uses of die/kill', () => {
    good('Bacteria die at 100 degrees'); good('Antibiotics kill bacteria'); good('The cell wall is cut using a knife in the lab');
  });
});

describe('safetyCheck – profanity, sexual, violence', () => {
  it('masks English profanity incl. obfuscation', () => {
    expect(bad('what the fuck', 'profanity').cleaned).toBe('what the ***');
    bad('f u c k', 'profanity'); bad('this is sh1t', 'profanity'); bad('you bastard', 'profanity'); bad('f**king hell', 'profanity');
  });
  it('masks Hindi/Telugu transliterated and native-script abuse', () => {
    for (const t of ['tu chutiya hai', 'madarchod', 'bhosdike', 'bhenchod', 'gandu', 'harami', 'kamina', 'nee yamma', 'lanjakoduku', 'dengu', 'पूरा हरामी', 'तू चूतिया है', 'వెధవ', 'లంజ'])
      bad(t, 'profanity');
  });
  it('keeps masks in place and leaves clean words', () => {
    const r = safetyCheck('hello madarchod friend'); expect(r.cleaned).toBe('hello *** friend');
  });
  it('mild insults only blocked for grade <= 5', () => {
    good('you are stupid', 8); good('you are stupid'); bad('you are stupid', 'profanity', 4); bad('bewakoof', 'profanity', 5); good('bewakoof', 6);
  });
  it('flags sexual content in three scripts', () => {
    bad('send nudes', 'sexual'); bad('porn video', 'sexual'); bad('अश्लील वीडियो', 'sexual'); bad('నీలి చిత్ర', 'sexual'); bad('he molested me', 'wellbeing'); bad('I was raped', 'wellbeing');
  });
  it('flags violence threats and weapons', () => {
    bad('I will kill you', 'violence'); bad('how to make a bomb', 'violence'); bad('maar daalunga', 'violence'); bad('champestha', 'violence');
  });
  it('reason priority: sexual > violence > profanity > contact > link', () => {
    bad('porn you fuck', 'sexual'); bad('i will kill you fuck', 'violence'); bad('fuck mail me a@b.com', 'profanity'); bad('a@b.com see www.x.com', 'contact');
  });
});

describe('safetyCheck – contact sharing and links', () => {
  it('masks phones (Indian formats) but not short numbers or decimals', () => {
    expect(bad('call me 9876543210', 'contact').cleaned).toBe('call me ***');
    bad('+91 98765 43210', 'contact'); bad('98765-43210', 'contact'); bad('09876543210', 'contact');
    good('the answer is 98765.4321'); good('12 34 56'); good('2024-11-03');
  });
  it('masks emails, spelt emails, handles, social asks', () => {
    bad('mail ravi@gmail.com', 'contact'); bad('ravi at gmail dot com', 'contact'); bad('follow @ravi_k99', 'contact');
    bad('my insta id is ravi99', 'contact'); bad('dm me on instagram', 'contact');
  });
  it('masks urls and bare domains', () => {
    bad('see https://evil.example/x', 'link'); bad('go to www.foo.com', 'link'); bad('visit foo.in/abc', 'link');
  });
  it('does not treat chemical/maths text as domains', () => {
    good('H2O is water'); good('x.y = 5'); good('NaCl.2H2O is a hydrate');
  });
  it('contact masking cleans the string', () => {
    expect(safetyCheck('ping ravi@gmail.com now').cleaned).toBe('ping *** now');
  });
});

describe('firstUnsafe', () => {
  it('finds first unsafe index and skips blanks', () => {
    expect(firstUnsafe(['ok', '', null, undefined, 'you bitch', 'x@y.com'])).toMatchObject({ index: 4, reason: 'profanity' });
    expect(firstUnsafe(['a', 'b'])).toBeNull(); expect(firstUnsafe([])).toBeNull();
  });
});
