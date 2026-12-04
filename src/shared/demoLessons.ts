// Demo lessons for AutoEd Classroom: classroom-quality CBSE lessons that between them use every board
// command type. Each lesson lives in its own file under ./demo/.
import type { LessonScript } from './types.ts';
import { g6MathFractions } from './demo/g6MathFractions.ts';
import { g6SciPhotosynthesis } from './demo/g6SciPhotosynthesis.ts';
import { g7MathEquations } from './demo/g7MathEquations.ts';
import { g7SciCircuits } from './demo/g7SciCircuits.ts';
import { g8MathLinearGraphs } from './demo/g8MathLinearGraphs.ts';
import { g8SciForcePressure } from './demo/g8SciForcePressure.ts';
import { commandTour } from './demo/commandTour.ts';

const entry = (id: string, script: LessonScript) => ({ id, title: script.title, script });

export const DEMO_LESSONS: { id: string; title: string; script: LessonScript }[] = [
  entry('g6-math-fractions', g6MathFractions),
  entry('g6-sci-photosynthesis', g6SciPhotosynthesis),
  entry('g7-math-equations', g7MathEquations),
  entry('g7-sci-circuits', g7SciCircuits),
  entry('g8-math-linear-graphs', g8MathLinearGraphs),
  entry('g8-sci-force-pressure', g8SciForcePressure),
  entry('command-tour', commandTour),
];
