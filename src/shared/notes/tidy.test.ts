import { describe, it, expect } from 'vitest';
import { tidyNote, noteLines } from './tidy';

describe('noteLines / clean', () => {
  it('strips bullets, de-duplicates, capitalises, fixes spacing', () => {
    const r = tidyNote('- a fraction has a numerator\n* A fraction has a numerator\n1. denominator is the bottom ;\n  ', 'clean');
    expect(r.points).toEqual(['A fraction has a numerator', 'Denominator is the bottom']);
    expect(r.text).toBe('• A fraction has a numerator\n• Denominator is the bottom');
  });
  it('handles empty, null, CRLF, markdown headings', () => {
    expect(tidyNote('', 'clean').points).toEqual([]);
    expect(tidyNote(null as never, 'clean').points).toEqual([]);
    expect(noteLines('# Heading\r\n**bold** text')).toEqual(['Heading', 'Bold text']);
  });
  it('splits long run-on lines by sentence, including the Devanagari danda', () => {
    const long = 'Plants make food by photosynthesis in the leaves using sunlight water and carbon dioxide from the air around them. Oxygen is released as a by-product of the process!';
    expect(noteLines(long).length).toBe(2);
    const hi = 'पौधे सूर्य के प्रकाश की सहायता से अपना भोजन बनाते हैं और यह क्रिया पत्तियों में होती है जिसे प्रकाश संश्लेषण कहते हैं। इसमें ऑक्सीजन निकलती है और कार्बन डाइऑक्साइड ली जाती है।';
    expect(noteLines(hi).length).toBe(2);
  });
  it('keeps Telugu/Hindi text intact and de-duplicates ignoring punctuation', () => {
    const r = tidyNote('కణం జీవానికి ప్రాథమిక యూనిట్\nకణం జీవానికి ప్రాథమిక యూనిట్!', 'clean');
    expect(r.points).toHaveLength(1);
  });
  it('does not mangle decimals or times', () => {
    expect(noteLines('pi = 3.14 and time 10:30')[0]).toBe('Pi = 3.14 and time 10:30');
  });
});

describe('summary', () => {
  it('returns everything when short, at most 8 in order when long', () => {
    expect(tidyNote('a b c\nd e f', 'summary').points).toHaveLength(2);
    const many = Array.from({ length: 20 }, (_, i) => `Fact number ${i} about fractions and numerators ${i}`).join('\n');
    const r = tidyNote(many, 'summary');
    expect(r.points).toHaveLength(8);
    const idx = r.points.map((p) => many.split('\n').indexOf(p));
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
  });
  it('excludes headings', () => {
    expect(tidyNote('TYPES OF FRACTIONS\nProper: numerator smaller', 'summary').points).toEqual(['Proper: numerator smaller']);
  });
});

describe('flashcards', () => {
  it('builds cards from term: definition, =, is called, means, is', () => {
    const r = tidyNote('Numerator: the top number\nThe bottom number is called the denominator\nLCM means lowest common multiple\nA triangle is a shape with three sides\n2x = 10', 'flashcards');
    const qs = r.cards.map((c) => c.q);
    expect(qs).toContain('What is Numerator?');
    expect(qs).toContain('What is denominator?');
    expect(qs).toContain('What does LCM mean?');
    expect(qs).toContain('What is a triangle?');
    expect(qs).toContain('What is 2x?');
    expect(r.cards.find((c) => c.q === 'What is Numerator?')!.a).toBe('The top number');
  });
  it('skips questions, urls, labels, headings and duplicates; caps at 40', () => {
    const r = tidyNote('Why is the sky blue?\nNote: bring ruler\nTypes:\nhttp://x.y/z\nA: B is C\n' + Array.from({ length: 60 }, (_, i) => `Term${i}: def${i}`).join('\n'), 'flashcards');
    expect(r.cards.length).toBe(40);
    expect(r.cards.some((c) => /ruler/.test(c.a))).toBe(false);
  });
  it('does not make cards from pronoun-led sentences', () => {
    expect(tidyNote('It is raining outside today', 'flashcards').cards).toEqual([]);
    expect(tidyNote('', 'flashcards').cards).toEqual([]);
  });
});

describe('mindmap', () => {
  it('uses title line + headings with children', () => {
    const r = tidyNote('Fractions\nTypes of fractions:\n- proper\n- improper\nParts:\n- numerator\n- denominator', 'mindmap');
    expect(r.title).toBe('Fractions');
    expect(r.nodes.map((n) => n.label)).toEqual(['Types of fractions', 'Parts']);
    expect(r.nodes[0].children).toEqual(['Proper', 'Improper']);
  });
  it('branches from "Term: a, b" lines, caps branches at 8 and children at 6', () => {
    const r = tidyNote('Plants\nRoot: absorbs water, anchors\nStem: carries food', 'mindmap');
    expect(r.nodes[0]).toEqual({ label: 'Root', children: ['Absorbs water', 'Anchors'] });
    const big = Array.from({ length: 12 }, (_, i) => `Branch${i}: x, y`).join('\n');
    expect(tidyNote(big, 'mindmap').nodes.length).toBeLessThanOrEqual(8);
    const kids = 'Top\nGroup:\n' + Array.from({ length: 10 }, (_, i) => `- kid ${i}`).join('\n');
    expect(tidyNote(kids, 'mindmap').nodes[0].children.length).toBe(6);
  });
  it('empty note gives a default title and no nodes', () => {
    expect(tidyNote('', 'mindmap')).toMatchObject({ title: 'My notes', nodes: [] });
  });
  it('truncates very long labels', () => {
    const r = tidyNote('T\n' + 'x'.repeat(200), 'mindmap');
    for (const n of r.nodes) { expect(n.label.length).toBeLessThanOrEqual(40); n.children.forEach((c) => expect(c.length).toBeLessThanOrEqual(60)); }
  });
});

it('tidyNote defaults to clean for unknown modes', () => {
  expect(tidyNote('a b', 'bogus' as never).mode).toBe('clean');
});
