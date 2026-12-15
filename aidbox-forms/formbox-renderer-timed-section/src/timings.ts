// When each timed item was started and finished, kept in the QuestionnaireResponse as root extensions:
//
//   { "url": "https://example.org/demo/timing", "extension": [
//       { "url": "linkId", "valueString": "task-a" },
//       { "url": "start", "valueDateTime": "2026-12-15T10:00:00.000Z" },
//       { "url": "finish", "valueDateTime": "2026-12-15T10:00:21.000Z" } ] }   // once the patient moved on
//
// On the root, not on the item: an item with no answers is not in the response.
// ponytail: the browser sets the times, so they can be faked; stamp them on the server if that matters.
export const TIMING = 'https://example.org/demo/timing';

export type Timing = { start: number; finish?: number };
type Extension = { url: string; valueString?: string; valueDateTime?: string; extension?: Extension[] };

export function readTimings(response: { extension?: Extension[] } | undefined): Map<string, Timing> {
  const timings = new Map<string, Timing>();
  for (const extension of response?.extension ?? []) {
    if (extension.url !== TIMING) continue;
    const part = (url: string) => extension.extension?.find((e) => e.url === url);
    const linkId = part('linkId')?.valueString;
    const start = Date.parse(part('start')?.valueDateTime ?? '');
    const finish = Date.parse(part('finish')?.valueDateTime ?? '');
    if (!linkId || Number.isNaN(start)) continue;
    timings.set(linkId, Number.isNaN(finish) ? { start } : { start, finish });
  }
  return timings;
}

export function withTimings<T extends { extension?: Extension[] }>(response: T, timings: Map<string, Timing>): T {
  const time = (url: string, ms: number) => ({ url, valueDateTime: new Date(ms).toISOString() });
  const extension = [
    ...(response.extension ?? []).filter((e) => e.url !== TIMING),
    ...[...timings].map(([linkId, { start, finish }]) => ({
      url: TIMING,
      extension: [
        { url: 'linkId', valueString: linkId },
        time('start', start),
        ...(finish === undefined ? [] : [time('finish', finish)]),
      ],
    })),
  ];
  return { ...response, extension: extension.length > 0 ? extension : undefined };
}
