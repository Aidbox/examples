import { expect, test } from 'bun:test';
import { readTimings, withTimings, type Timing } from './timings';

test('timings survive a round trip and keep other extensions', () => {
  const other = { url: 'https://example.org/other', valueString: 'x' };
  const timings = new Map<string, Timing>([
    ['task-a', { start: Date.parse('2026-12-15T10:00:00Z'), finish: Date.parse('2026-12-15T10:00:21Z') }],
    ['task-b', { start: Date.parse('2026-12-15T10:01:00Z') }],
  ]);
  const stamped = withTimings({ extension: [other] }, timings);
  expect(readTimings(stamped)).toEqual(timings);
  expect(withTimings(stamped, timings).extension).toHaveLength(3);
  expect(stamped.extension?.[0]).toEqual(other);
  expect(withTimings({ extension: [] }, new Map()).extension).toBeUndefined();
});
