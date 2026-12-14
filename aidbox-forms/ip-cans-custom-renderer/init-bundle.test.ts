import { test, expect } from 'bun:test';
import { questionnaires, seed } from './scripts/init-bundle';

const ordinal = 'http://hl7.org/fhir/StructureDefinition/ordinalValue';

test('rating questions: optional N/A first, then weighted 0-3, nested note', () => {
  for (const q of Object.values(questionnaires))
    for (const domain of q.item ?? [])
      for (const question of domain.item ?? []) {
        if (question.type !== 'choice') continue;
        const all = question.answerOption ?? [];
        const hasNa = all[0]?.valueCoding?.code === 'NA';
        if (hasNa) expect(all[0].extension).toBeUndefined(); // N/A has no weight
        const options = hasNa ? all.slice(1) : all;
        expect(options).toHaveLength(4);
        expect(options.slice(0, 4).map((a) => a.valueCoding?.code)).toEqual(['0', '1', '2', '3']);
        expect(options.slice(0, 4).map((a) => a.extension?.[0]?.valueDecimal)).toEqual([0, 1, 2, 3]);
        expect(options.slice(0, 4).every((a) => a.extension?.[0]?.url === ordinal)).toBe(true);
        const note = question.item?.[0];
        expect(note?.linkId).toBe(question.linkId.replace('-rating', '-note'));
        expect(note?._required?.extension?.[0]?.valueExpression?.expression).toContain(question.linkId);
      }
});

test('seed response uses valueCoding with notes in answer.item', () => {
  const [needs, strengths] = seed('6-21').item ?? [];
  const depression = needs.item?.find((i) => i.linkId === 'ben-3-rating')?.answer?.[0];
  expect(depression?.valueCoding?.code).toBe('2');
  expect(depression?.item?.[0].linkId).toBe('ben-3-note');
  const na = strengths.item?.find((i) => i.linkId === 'str-34-rating')?.answer?.[0];
  expect(na?.valueCoding?.code).toBe('NA');
  expect(na?.extension).toBeUndefined();
});
