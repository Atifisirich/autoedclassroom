import { describe, expect, it } from 'vitest';
import { STRINGS } from '../i18n.ts';
import { TUTOR_STRINGS } from './confirm.ts';

describe('tutor strings stay in step with the UI dictionary', () => {
  for (const lang of ['en', 'hi', 'te'] as const) it(lang, () => { for (const [k, v] of Object.entries(TUTOR_STRINGS[lang])) expect(v).toBe(STRINGS[lang][k]); });
});
