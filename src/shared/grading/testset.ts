// 200 labelled answers for Class 6–8 maths: 25 question templates × 8 kinds of student answer.
// `teacherMarks` is what a teacher awards. It is set here, by hand, from each variant's own label — the list of
// rubric steps the teacher ticks — and NEVER by calling the grader. The agreement test compares the grader's marks
// with these. If agreement drops, the grader is what gets fixed; these labels do not change to suit it.
//
// Marking policy used for the labels (the usual CBSE step-marking practice):
//  P1  A rubric step earns its marks when the working shows that line or an equivalent form of it. A different
//      but valid method that is complete and correct earns full marks.
//  P2  A correct final answer with no working earns only the final step's marks.
//  P3  When a line is wrong, that step and the final answer lose their marks; correct steps before it keep theirs.
//  P4  Method mark: in a question with three or more steps, when only the first line is wrong and everything after
//      it is worked correctly from that line, the last working step (not the final answer) still earns its mark.
//  P5  Spacing, trailing full stops, "Ans:", "∴", the ₹ sign, commas and a missing unit never cost marks.
//      Equal values in another form (0.5 for 1/2, 4.0 for 4) are accepted.
import type { Question } from '../types.ts';

export type VariantKind = 'correct' | 'sign_error' | 'arithmetic_slip' | 'missing_working' | 'alternative_method' | 'equivalent_form' | 'messy_spacing' | 'trailing_marks';
export interface LabelledItem { id: string; template: string; kind: VariantKind; q: Question; answer: unknown; teacherMarks: number }

type Earned = 'all' | 'none' | number[]; // which rubric steps the teacher ticks (indexes)
interface Variant { kind: VariantKind; answer: unknown; earned: Earned }
interface Template { id: string; q: Question; variants: Variant[] }

const W = (steps: string[], final: string) => ({ final, steps });
const stepsQ = (id: string, text: string, answer: string, rubric: [string, string, number][]): Question => ({
  id, type: 'steps', text, answer, skill: 'maths', marks: rubric.reduce((s, r) => s + r[2], 0),
  rubric: rubric.map(([step, expect, marks]) => ({ step, expect, marks })),
});
/** The eight variants of one template, in a fixed order. Each carries the teacher's own label. */
function eight(v: { correct: [unknown, Earned]; sign: [unknown, Earned]; slip: [unknown, Earned]; missing: [unknown, Earned]; alt: [unknown, Earned]; equiv: [unknown, Earned]; messy: [unknown, Earned]; dots: [unknown, Earned] }): Variant[] {
  return [
    { kind: 'correct', answer: v.correct[0], earned: v.correct[1] },
    { kind: 'sign_error', answer: v.sign[0], earned: v.sign[1] },
    { kind: 'arithmetic_slip', answer: v.slip[0], earned: v.slip[1] },
    { kind: 'missing_working', answer: v.missing[0], earned: v.missing[1] },
    { kind: 'alternative_method', answer: v.alt[0], earned: v.alt[1] },
    { kind: 'equivalent_form', answer: v.equiv[0], earned: v.equiv[1] },
    { kind: 'messy_spacing', answer: v.messy[0], earned: v.messy[1] },
    { kind: 'trailing_marks', answer: v.dots[0], earned: v.dots[1] },
  ];
}

const TEMPLATES: Template[] = [
  // 1 ── ax + b = c
  {
    id: 'linear-add', q: stepsQ('t01', 'Solve: 2x + 3 = 11', 'x = 4', [['Take the constant to the other side', '2x = 8', 1], ['Solve for x', 'x = 4', 2]]),
    variants: eight({
      correct: [W(['2x + 3 = 11', '2x = 11 - 3', '2x = 8', 'x = 8/2', 'x = 4'], 'x = 4'), 'all'],
      sign: [W(['2x = 11 + 3', '2x = 14', 'x = 7'], 'x = 7'), 'none'],
      slip: [W(['2x = 11 - 3', '2x = 8', 'x = 3'], 'x = 3'), [0]],
      missing: [W([], 'x = 4'), [1]],
      alt: [W(['x + 3/2 = 11/2', 'x = 11/2 - 3/2', 'x = 8/2', 'x = 4'], 'x = 4'), 'all'],
      equiv: [W(['2x = 8', 'x = 4.0'], 'x = 4.0'), 'all'],
      messy: [W(['2 x=8', 'x=4'], 'x=4'), 'all'],
      dots: [W(['2x = 8 .', 'x = 4 .'], 'x = 4 .'), 'all'],
    }),
  },
  // 2 ── ax − b = c
  {
    id: 'linear-subtract', q: stepsQ('t02', 'Solve: 3x - 5 = 16', 'x = 7', [['Take the constant to the other side', '3x = 21', 1], ['Solve for x', 'x = 7', 2]]),
    variants: eight({
      correct: [W(['3x - 5 = 16', '3x = 16 + 5', '3x = 21', 'x = 21/3', 'x = 7'], 'x = 7'), 'all'],
      sign: [W(['3x = 16 - 5', '3x = 11', 'x = 11/3'], 'x = 11/3'), 'none'],
      slip: [W(['3x = 16 + 5', '3x = 21', 'x = 8'], 'x = 8'), [0]],
      missing: [W([], '7'), [1]],
      alt: [W(['3x - 5 - 16 = 0', '3x - 21 = 0', 'x = 21/3', 'x = 7'], 'x = 7'), 'all'],
      equiv: [W(['21 = 3x', '7 = x'], '7'), 'all'],
      messy: [W(['3 x=21', 'x =7'], 'x =7'), 'all'],
      dots: [W(['3x = 21.', 'Ans: x = 7.'], 'x = 7.'), 'all'],
    }),
  },
  // 3 ── x/a + b = c
  {
    id: 'linear-divide', q: stepsQ('t03', 'Solve: x/4 + 2 = 5', 'x = 12', [['Take the constant to the other side', 'x/4 = 3', 1], ['Solve for x', 'x = 12', 2]]),
    variants: eight({
      correct: [W(['x/4 + 2 = 5', 'x/4 = 5 - 2', 'x/4 = 3', 'x = 3 × 4', 'x = 12'], 'x = 12'), 'all'],
      sign: [W(['x/4 = 5 + 2', 'x/4 = 7', 'x = 28'], 'x = 28'), 'none'],
      slip: [W(['x/4 = 5 - 2', 'x/4 = 3', 'x = 3/4'], 'x = 3/4'), [0]],
      missing: [W([], 'x = 12'), [1]],
      alt: [W(['x + 8 = 20', 'x = 20 - 8', 'x = 12'], 'x = 12'), 'all'],
      equiv: [W(['0.25x = 3', 'x = 3 ÷ 0.25', 'x = 12'], 'x = 12'), 'all'],
      messy: [W(['x/4=3', 'x=12'], 'x=12'), 'all'],
      dots: [W(['x/4 = 3 .', '∴ x = 12 .'], 'x = 12 .'), 'all'],
    }),
  },
  // 4 ── variables on both sides (three steps)
  {
    id: 'linear-both-sides', q: stepsQ('t04', 'Solve: 5x + 4 = 2x + 19', 'x = 5', [['Bring the x terms together', '5x - 2x = 19 - 4', 1], ['Simplify', '3x = 15', 1], ['Solve for x', 'x = 5', 1]]),
    variants: eight({
      correct: [W(['5x + 4 = 2x + 19', '5x - 2x = 19 - 4', '3x = 15', 'x = 5'], 'x = 5'), 'all'],
      sign: [W(['5x + 2x = 19 + 4', '7x = 23', 'x = 23/7'], 'x = 23/7'), [1]],
      slip: [W(['5x - 2x = 19 - 4', '3x = 15', 'x = 3'], 'x = 3'), [0, 1]],
      missing: [W([], 'x = 5'), [2]],
      alt: [W(['5x + 4 - 2x = 19', '3x + 4 = 19', '3x = 15', 'x = 5'], 'x = 5'), 'all'],
      equiv: [W(['5x - 2x = 19 - 4', '3x = 15', 'x = 15/3', 'x = 5'], '5'), 'all'],
      messy: [W(['5 x-2 x=19-4', '3 x=15', 'x=5'], 'x=5'), 'all'],
      dots: [W(['5x - 2x = 19 - 4 .', '∴ 3x = 15 .', '∴ x = 5 .'], 'x = 5 .'), 'all'],
    }),
  },
  // 5 ── brackets (three steps)
  {
    id: 'linear-bracket', q: stepsQ('t05', 'Solve: 3(x + 2) = 21', 'x = 5', [['Remove the bracket', '3x + 6 = 21', 1], ['Take the constant to the other side', '3x = 15', 1], ['Solve for x', 'x = 5', 1]]),
    variants: eight({
      correct: [W(['3(x + 2) = 21', '3x + 6 = 21', '3x = 21 - 6', '3x = 15', 'x = 5'], 'x = 5'), 'all'],
      sign: [W(['3x + 2 = 21', '3x = 19', 'x = 19/3'], 'x = 19/3'), [1]],
      slip: [W(['3x + 6 = 21', '3x = 15', 'x = 6'], 'x = 6'), [0, 1]],
      missing: [W([], 'x = 5'), [2]],
      alt: [W(['x + 2 = 21/3', 'x + 2 = 7', 'x = 7 - 2', 'x = 5'], 'x = 5'), 'all'],
      equiv: [W(['3x + 6 = 21', '3x = 15', 'x = 5.0'], 'x = 5.0'), 'all'],
      messy: [W(['3 x+6=21', '3 x=15', 'x=5'], 'x= 5'), 'all'],
      dots: [W(['3x + 6 = 21.', '3x = 15.', 'x = 5.'], 'x = 5.'), 'all'],
    }),
  },
  // 6 ── adding unlike fractions
  {
    id: 'fraction-add', q: stepsQ('t06', 'Find: 2/3 + 1/4', '11/12', [['Make the denominators the same', '8/12 + 3/12', 1], ['Add', '11/12', 2]]),
    variants: eight({
      correct: [W(['2/3 + 1/4', '= 8/12 + 3/12', '= 11/12'], '11/12'), 'all'],
      sign: [W(['2/3 + 1/4', '= 3/7'], '3/7'), 'none'],
      slip: [W(['= 8/12 + 3/12', '= 12/12', '= 1'], '1'), [0]],
      missing: [W([], '11/12'), [1]],
      alt: [W(['(2 × 4 + 1 × 3)/(3 × 4)', '= (8 + 3)/12', '= 11/12'], '11/12'), 'all'],
      equiv: [W(['16/24 + 6/24', '= 22/24', '= 11/12'], '11/12'), 'all'],
      messy: [W(['8/12+3/12', '=11/12'], '11 / 12'), 'all'],
      dots: [W(['= 8/12 + 3/12 .', '= 11/12 .'], '11/12 .'), 'all'],
    }),
  },
  // 7 ── subtracting unlike fractions
  {
    id: 'fraction-subtract', q: stepsQ('t07', 'Find: 3/4 - 1/6', '7/12', [['Make the denominators the same', '9/12 - 2/12', 1], ['Subtract', '7/12', 2]]),
    variants: eight({
      correct: [W(['3/4 - 1/6', '= 9/12 - 2/12', '= 7/12'], '7/12'), 'all'],
      sign: [W(['3/12 - 1/12', '= 2/12', '= 1/6'], '1/6'), 'none'],
      slip: [W(['9/12 - 2/12', '= 6/12', '= 1/2'], '1/2'), [0]],
      missing: [W([], '7/12'), [1]],
      alt: [W(['(3 × 6 - 1 × 4)/(4 × 6)', '= (18 - 4)/24', '= 14/24', '= 7/12'], '7/12'), 'all'],
      equiv: [W(['18/24 - 4/24', '= 14/24', '= 7/12'], '7/12'), 'all'],
      messy: [W(['9/12-2/12', '=7/12'], '7/12'), 'all'],
      dots: [W(['= 9/12 - 2/12.', 'Ans. 7/12.'], '7/12.'), 'all'],
    }),
  },
  // 8 ── percentage of a quantity
  {
    id: 'percent-of', q: stepsQ('t08', 'Find 15% of 240.', '36', [['Write the percentage as a fraction of the quantity', '15/100 × 240', 1], ['Work it out', '36', 2]]),
    variants: eight({
      correct: [W(['15/100 × 240', '= 3600/100', '= 36'], '36'), 'all'],
      sign: [W(['240/15', '= 16'], '16'), 'none'],
      slip: [W(['15/100 × 240', '= 3600/100', '= 360'], '360'), [0]],
      missing: [W([], '36'), [1]],
      alt: [W(['10% of 240 = 24', '5% of 240 = 12', '24 + 12 = 36'], '36'), 'all'],
      equiv: [W(['0.15 × 240', '= 36.0'], '36.0'), 'all'],
      messy: [W(['15/100×240', '=36'], '36'), 'all'],
      dots: [W(['= 15/100 × 240 .', '= 36 .'], '36 .'), 'all'],
    }),
  },
  // 9 ── simple interest
  {
    id: 'simple-interest', q: stepsQ('t09', 'Find the simple interest on ₹5000 at 8% per year for 3 years.', '1200', [['Put the values in the formula', '5000 × 8 × 3 / 100', 1], ['Work it out', '1200', 2]]),
    variants: eight({
      correct: [W(['SI = P × R × T / 100', '= 5000 × 8 × 3 / 100', '= 120000/100', '= 1200'], '₹1200'), 'all'],
      sign: [W(['5000 × 8 × 3', '= 120000'], '₹1,20,000'), 'none'],
      slip: [W(['5000 × 8 × 3 / 100', '= 120000 / 100', '= 12000'], '₹12000'), [0]],
      missing: [W([], '₹ 1,200'), [1]],
      alt: [W(['Interest for 1 year = 8/100 × 5000 = 400', 'Interest for 3 years = 400 × 3 = 1200'], '₹1200'), 'all'],
      equiv: [W(['5000 × 8/100 × 3', '= 1200.00'], 'Rs. 1200.00'), 'all'],
      messy: [W(['5000×8×3/100', '=1200'], '1200'), 'all'],
      dots: [W(['= 5000 x 8 x 3 / 100 .', '= 1200 .'], 'Rs 1200 .'), 'all'],
    }),
  },
  // 10 ── perimeter of a rectangle
  {
    id: 'perimeter-rectangle', q: stepsQ('t10', 'A rectangle has length 12 cm and breadth 7 cm. Find its perimeter.', '38 cm', [['Use the perimeter formula', '2 × (12 + 7)', 1], ['Work it out', '38 cm', 2]]),
    variants: eight({
      correct: [W(['Perimeter = 2 × (l + b)', '= 2 × (12 + 7)', '= 2 × 19', '= 38 cm'], '38 cm'), 'all'],
      sign: [W(['12 × 7', '= 84 cm'], '84 cm'), 'none'],
      slip: [W(['2 × (12 + 7)', '= 2 × 18', '= 36 cm'], '36 cm'), [0]],
      missing: [W([], '38 cm'), [1]],
      alt: [W(['12 + 7 + 12 + 7', '= 38 cm'], '38 cm'), 'all'],
      equiv: [W(['2 × (12 + 7)', '= 2 × 19', '= 38'], '38'), 'all'],
      messy: [W(['2×(12+7)', '=38cm'], '38cm'), 'all'],
      dots: [W(['2(12 + 7)', '= 38 cm.'], '38 cm.'), 'all'],
    }),
  },
  // 11 ── area of a triangle
  {
    id: 'area-triangle', q: stepsQ('t11', 'Find the area of a triangle with base 10 cm and height 6 cm.', '30 cm²|30 sq cm', [['Use the area formula', '1/2 × 10 × 6', 1], ['Work it out', '30 cm²', 2]]),
    variants: eight({
      correct: [W(['Area = 1/2 × base × height', '= 1/2 × 10 × 6', '= 30 cm²'], '30 cm²'), 'all'],
      sign: [W(['10 × 6', '= 60 cm²'], '60 cm²'), 'none'],
      slip: [W(['1/2 × 10 × 6', '= 1/2 × 60', '= 20 cm²'], '20 cm²'), [0]],
      missing: [W([], '30 cm²'), [1]],
      alt: [W(['10 × 6 = 60', '60 ÷ 2 = 30 cm²'], '30 cm²'), 'all'],
      equiv: [W(['0.5 × 10 × 6', '= 30 sq cm'], '30 sq cm'), 'all'],
      messy: [W(['½×10×6', '=30cm²'], '30cm²'), 'all'],
      dots: [W(['= 1/2 x 10 x 6 .', '= 30 cm^2 .'], '30 cm^2 .'), 'all'],
    }),
  },
  // 12 ── unitary method
  {
    id: 'unitary-method', q: stepsQ('t12', '8 pens cost ₹96. Find the cost of 5 pens.', '60', [['Find the cost of 1 pen', '12', 1], ['Find the cost of 5 pens', '60', 2]]),
    variants: eight({
      correct: [W(['Cost of 1 pen = 96 ÷ 8 = 12', 'Cost of 5 pens = 12 × 5 = 60'], '₹60'), 'all'],
      sign: [W(['96 × 5', '= 480'], '₹480'), 'none'],
      slip: [W(['96 ÷ 8 = 12', '12 × 5 = 50'], '₹50'), [0]],
      missing: [W([], '₹60'), [1]],
      alt: [W(['5/8 × 96', '= 480/8', '= 60'], '₹60'), 'all'],
      equiv: [W(['96/8 = 12.0', '12.0 × 5 = 60.0'], '60.00'), 'all'],
      messy: [W(['96÷8=12', '12×5=60'], '60'), 'all'],
      dots: [W(['96 / 8 = 12 .', '12 x 5 = 60 .'], 'Rs 60 .'), 'all'],
    }),
  },
  // 13 ── integers
  {
    id: 'integers', q: stepsQ('t13', 'Simplify: -7 + 12 - 9', '-4', [['Add the first two numbers', '5 - 9', 1], ['Finish', '-4', 2]]),
    variants: eight({
      correct: [W(['-7 + 12 - 9', '= 5 - 9', '= -4'], '-4'), 'all'],
      sign: [W(['-7 + 12 - 9', '= 19 - 9', '= 10'], '10'), 'none'],
      slip: [W(['= 5 - 9', '= 4'], '4'), [0]],
      missing: [W([], '-4'), [1]],
      alt: [W(['12 - 7 - 9', '= 12 - 16', '= -4'], '-4'), 'all'],
      equiv: [W(['5 − 9', '= −4'], '−4'), 'all'],
      messy: [W(['=5-9', '=-4'], '- 4'), 'all'],
      dots: [W(['= 5 - 9 .', '= -4 .'], '-4 .'), 'all'],
    }),
  },
  // 14 ── decimals (answer only: a numeric question)
  {
    id: 'decimal-add', q: { id: 't14', type: 'numeric', text: 'Add: 4.75 + 3.68', answer: '8.43', skill: 'maths', marks: 2 },
    variants: eight({
      correct: ['8.43', 'all'],
      sign: ['1.07', 'none'],
      slip: ['7.33', 'none'],
      missing: ['', 'none'],
      alt: ['843/100', 'all'],
      equiv: ['8.430', 'all'],
      messy: [' =8.43 ', 'all'],
      dots: ['8.43 .', 'all'],
    }),
  },
  // 15 ── average
  {
    id: 'average', q: stepsQ('t15', 'Find the average of 12, 15, 18 and 23.', '17', [['Add the numbers', '68', 1], ['Divide by how many there are', '17', 2]]),
    variants: eight({
      correct: [W(['Sum = 12 + 15 + 18 + 23 = 68', 'Average = 68 ÷ 4 = 17'], '17'), 'all'],
      sign: [W(['12 + 15 + 18 + 23 = 68', '68 × 4 = 272'], '272'), [0]],
      slip: [W(['12 + 15 + 18 + 23 = 58', '58 ÷ 4 = 14.5'], '14.5'), 'none'],
      missing: [W([], '17'), [1]],
      alt: [W(['(12 + 23) + (15 + 18) = 35 + 33 = 68', '68/4 = 17'], '17'), 'all'],
      equiv: [W(['12 + 15 + 18 + 23 = 68', '68/4 = 17.0'], '17.0'), 'all'],
      messy: [W(['12+15+18+23=68', '68÷4=17'], '17'), 'all'],
      dots: [W(['12 + 15 + 18 + 23 = 68 .', '68 / 4 = 17 .'], '17 .'), 'all'],
    }),
  },
  // 16 ── speed
  {
    id: 'speed', q: stepsQ('t16', 'A car travels 150 km in 3 hours. Find its speed.', '50 km/h|50 kmph|50 km/hr', [['Divide distance by time', '150 ÷ 3', 1], ['Write the speed', '50 km/h', 1]]),
    variants: eight({
      correct: [W(['Speed = Distance ÷ Time', '= 150 ÷ 3', '= 50 km/h'], '50 km/h'), 'all'],
      sign: [W(['150 × 3', '= 450 km/h'], '450 km/h'), 'none'],
      slip: [W(['150 ÷ 3', '= 60 km/h'], '60 km/h'), [0]],
      missing: [W([], '50 km/h'), [1]],
      alt: [W(['In 3 hours → 150 km', 'In 1 hour → 150/3 = 50 km'], '50 km/h'), 'all'],
      equiv: [W(['150/3', '= 50.0 km/h'], '50.0 km/hr'), 'all'],
      messy: [W(['150÷3', '=50km/h'], '50km/h'), 'all'],
      dots: [W(['= 150 / 3 .', '= 50 km/h .'], '50 kmph.'), 'all'],
    }),
  },
  // 17 ── exponents
  {
    id: 'exponents', q: stepsQ('t17', 'Simplify 2^3 × 2^4 and find its value.', '128', [['Add the powers', '2^7', 1], ['Find the value', '128', 1]]),
    variants: eight({
      correct: [W(['2^3 × 2^4', '= 2^(3+4)', '= 2^7', '= 128'], '128'), 'all'],
      sign: [W(['2^3 × 2^4', '= 2^12', '= 4096'], '4096'), 'none'],
      slip: [W(['= 2^7', '= 64'], '64'), [0]],
      missing: [W([], '128'), [1]],
      alt: [W(['2^3 = 8', '2^4 = 16', '8 × 16 = 128'], '128'), 'all'],
      equiv: [W(['2⁷', '= 128'], '128'), 'all'],
      messy: [W(['2^3×2^4', '=2^7', '=128'], '128'), 'all'],
      dots: [W(['= 2^7 .', '= 128 .'], '128 .'), 'all'],
    }),
  },
  // 18 ── angle sum of a triangle
  {
    id: 'triangle-angles', q: stepsQ('t18', 'Two angles of a triangle are 65° and 45°. Find the third angle x.', 'x = 70', [['Use the angle sum of a triangle', 'x + 65 + 45 = 180', 1], ['Solve for x', 'x = 70', 2]]),
    variants: eight({
      correct: [W(['x + 65 + 45 = 180', 'x + 110 = 180', 'x = 180 - 110', 'x = 70°'], '70°'), 'all'],
      sign: [W(['x + 110 = 180', 'x = 180 + 110', 'x = 290°'], '290°'), [0]],
      slip: [W(['x + 65 + 45 = 180', 'x + 100 = 180', 'x = 80°'], '80°'), [0]],
      missing: [W([], '70°'), [1]],
      alt: [W(['65 + 45 = 110', '180 - 110 = 70'], 'x = 70'), 'all'],
      equiv: [W(['x = 180 - 65 - 45', 'x = 70'], '70 degrees'), 'all'],
      messy: [W(['x+65+45=180', 'x=70'], 'x=70'), 'all'],
      dots: [W(['x + 65 + 45 = 180 .', '∴ x = 70° .'], 'x = 70° .'), 'all'],
    }),
  },
  // 19 ── profit per cent (three steps)
  {
    id: 'profit-percent', q: stepsQ('t19', 'A shopkeeper buys a toy for ₹200 and sells it for ₹250. Find the profit per cent.', '25', [['Find the profit', '50', 1], ['Write profit as a percentage of the cost price', '50/200 × 100', 1], ['Work it out', '25', 1]]),
    variants: eight({
      correct: [W(['Profit = 250 - 200 = 50', 'Profit % = 50/200 × 100', '= 25%'], '25%'), 'all'],
      sign: [W(['Loss = 200 - 250 = -50', '-50/200 × 100', '= -25%'], '-25%'), 'none'],
      slip: [W(['250 - 200 = 50', '50/200 × 100', '= 20%'], '20%'), [0, 1]],
      missing: [W([], '25%'), [2]],
      alt: [W(['250/200 = 1.25', '1.25 - 1 = 0.25', '0.25 × 100 = 25'], '25%'), 'all'],
      equiv: [W(['250 - 200 = 50', '50/200 = 0.25', '0.25 × 100 = 25'], '25 %'), 'all'],
      messy: [W(['250-200=50', '50/200×100=25'], '25'), 'all'],
      dots: [W(['250 - 200 = 50 .', '50/200 x 100 = 25 .'], '25 % .'), 'all'],
    }),
  },
  // 20 ── discount (three steps)
  {
    id: 'discount', q: stepsQ('t20', 'The marked price of a bag is ₹800 and the discount is 15%. Find the selling price.', '680', [['Find the discount', '120', 1], ['Subtract it from the marked price', '800 - 120', 1], ['Write the selling price', '680', 1]]),
    variants: eight({
      correct: [W(['Discount = 15/100 × 800 = 120', 'Selling price = 800 - 120', '= 680'], '₹680'), 'all'],
      sign: [W(['15/100 × 800 = 120', '800 + 120 = 920'], '₹920'), [0]],
      slip: [W(['15/100 × 800 = 120', '800 - 120 = 670'], '₹670'), [0, 1]],
      missing: [W([], '680'), [2]],
      alt: [W(['100% - 15% = 85%', '85/100 × 800', '= 680'], '₹680'), 'all'],
      equiv: [W(['0.15 × 800 = 120', '800 - 120 = 680.00'], 'Rs. 680.00'), 'all'],
      messy: [W(['15/100×800=120', '800-120=680'], '680'), 'all'],
      dots: [W(['15/100 x 800 = 120 .', '800 - 120 = 680 .'], '₹ 680 .'), 'all'],
    }),
  },
  // 21 ── like terms
  {
    id: 'like-terms', q: stepsQ('t21', 'Simplify: 3x + 5 + 2x - 1', '5x + 4', [['Group the like terms', '3x + 2x + 5 - 1', 1], ['Add them', '5x + 4', 1]]),
    variants: eight({
      correct: [W(['3x + 5 + 2x - 1', '= 3x + 2x + 5 - 1', '= 5x + 4'], '5x + 4'), 'all'],
      sign: [W(['= 3x + 2x + 5 + 1', '= 5x + 6'], '5x + 6'), 'none'],
      slip: [W(['= 3x + 2x + 5 - 1', '= 6x + 4'], '6x + 4'), [0]],
      missing: [W([], '5x + 4'), [1]],
      alt: [W(['= (3 + 2)x + (5 - 1)', '= 5x + 4'], '5x + 4'), 'all'],
      equiv: [W(['= 3x + 2x + 5 - 1', '= 4 + 5x'], '4 + 5x'), 'all'],
      messy: [W(['=3x+2x+5-1', '=5 x+4'], '5 x+4'), 'all'],
      dots: [W(['= 3x + 2x + 5 - 1 .', '= 5x + 4 .'], '5x + 4 .'), 'all'],
    }),
  },
  // 22 ── substitution
  {
    id: 'substitution', q: stepsQ('t22', 'Find the value of 3a + 2b when a = 4 and b = 5.', '22', [['Put the values in', '3 × 4 + 2 × 5', 1], ['Work it out', '22', 1]]),
    variants: eight({
      correct: [W(['3a + 2b', '= 3 × 4 + 2 × 5', '= 12 + 10', '= 22'], '22'), 'all'],
      sign: [W(['3a + 2b', '= 34 + 25', '= 59'], '59'), 'none'],
      slip: [W(['= 3 × 4 + 2 × 5', '= 12 + 10', '= 21'], '21'), [0]],
      missing: [W([], '22'), [1]],
      alt: [W(['3a = 12', '2b = 10', '12 + 10 = 22'], '22'), 'all'],
      equiv: [W(['= 3(4) + 2(5)', '= 22'], '22'), 'all'],
      messy: [W(['=3×4+2×5', '=22'], '22'), 'all'],
      dots: [W(['= 3 x 4 + 2 x 5 .', '= 22 .'], '22 .'), 'all'],
    }),
  },
  // 23 ── circumference
  {
    id: 'circumference', q: stepsQ('t23', 'Find the circumference of a circle of radius 7 cm. Use π = 22/7.', '44 cm', [['Use the circumference formula', '2 × 22/7 × 7', 1], ['Work it out', '44 cm', 1]]),
    variants: eight({
      correct: [W(['C = 2πr', '= 2 × 22/7 × 7', '= 44 cm'], '44 cm'), 'all'],
      sign: [W(['22/7 × 7 × 7', '= 154 cm'], '154 cm'), 'none'],
      slip: [W(['2 × 22/7 × 7', '= 2 × 22', '= 42 cm'], '42 cm'), [0]],
      missing: [W([], '44 cm'), [1]],
      alt: [W(['Diameter = 14 cm', '22/7 × 14 = 44 cm'], '44 cm'), 'all'],
      equiv: [W(['2 × 22/7 × 7', '= 44.0 cm'], '44.0 cm'), 'all'],
      messy: [W(['2×22/7×7', '=44cm'], '44cm'), 'all'],
      dots: [W(['= 2 x 22/7 x 7 .', '= 44 cm .'], '44 cm .'), 'all'],
    }),
  },
  // 24 ── proportion
  {
    id: 'proportion', q: stepsQ('t24', 'Solve: x/6 = 10/4', 'x = 15', [['Cross-multiply', '4x = 60', 1], ['Solve for x', 'x = 15', 2]]),
    variants: eight({
      correct: [W(['x/6 = 10/4', '4x = 60', 'x = 60/4', 'x = 15'], 'x = 15'), 'all'],
      sign: [W(['x/6 = 10/4', '6x = 40', 'x = 40/6'], 'x = 20/3'), 'none'],
      slip: [W(['4x = 60', 'x = 16'], 'x = 16'), [0]],
      missing: [W([], 'x = 15'), [1]],
      alt: [W(['x = 10/4 × 6', 'x = 60/4', 'x = 15'], 'x = 15'), 'all'],
      equiv: [W(['x/6 = 2.5', 'x = 2.5 × 6', 'x = 15'], '15'), 'all'],
      messy: [W(['4 x=60', 'x=15'], 'x = 15'), 'all'],
      dots: [W(['4x = 60 .', 'x = 15 .'], 'x = 15 .'), 'all'],
    }),
  },
  // 25 ── negative solution
  {
    id: 'linear-negative', q: stepsQ('t25', 'Solve: 7 - 2x = 15', 'x = -4', [['Take the constant to the other side', '-2x = 8', 1], ['Solve for x', 'x = -4', 2]]),
    variants: eight({
      correct: [W(['7 - 2x = 15', '-2x = 15 - 7', '-2x = 8', 'x = 8/(-2)', 'x = -4'], 'x = -4'), 'all'],
      sign: [W(['2x = 15 + 7', '2x = 22', 'x = 11'], 'x = 11'), 'none'],
      slip: [W(['-2x = 15 - 7', '-2x = 8', 'x = 4'], 'x = 4'), [0]],
      missing: [W([], 'x = -4'), [1]],
      alt: [W(['7 - 15 = 2x', '-8 = 2x', 'x = -4'], 'x = -4'), 'all'],
      equiv: [W(['2x = -8', 'x = -8/2', 'x = −4'], 'x = −4'), 'all'],
      messy: [W(['-2 x=8', 'x=-4'], 'x=-4'), 'all'],
      dots: [W(['- 2x = 8 .', 'x = - 4 .'], 'x = - 4 .'), 'all'],
    }),
  },
];

function marksFor(q: Question, earned: Earned): number {
  if (earned === 'all') return q.marks;
  if (earned === 'none') return 0;
  const rubric = q.rubric ?? [];
  return earned.reduce((s, i) => s + (rubric[i]?.marks ?? 0), 0);
}

export const GRADING_TESTSET: LabelledItem[] = TEMPLATES.flatMap((t) =>
  t.variants.map((v) => ({ id: `${t.q.id}-${v.kind}`, template: t.id, kind: v.kind, q: t.q, answer: v.answer, teacherMarks: marksFor(t.q, v.earned) })),
);
export const TESTSET_TEMPLATES = TEMPLATES.length;
