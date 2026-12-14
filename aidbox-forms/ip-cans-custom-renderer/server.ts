// Gateway between the browser and Aidbox.
//
// The browser only talks to this server:
//   - the built page (dist/) is served as is, /preview included;
//   - data requests arrive at POST /api/forms/<tag> as { url, method, body }.
// Each tag allows one Aidbox operation. Aidbox credentials stay here and never reach the browser.
import { join, resolve } from 'node:path';

// Tag -> the method and Aidbox path it may use.
const OPERATIONS: Record<string, [string, RegExp]> = {
  'get-questionnaire': ['GET', /^\/fhir\/Questionnaire\/[\w.-]+$/],
  'get-response': ['GET', /^\/fhir\/QuestionnaireResponse\/[\w.-]+$/],
  'create-response': ['POST', /^\/fhir\/QuestionnaireResponse$/],
  'save-response': ['POST', /^\/fhir\/QuestionnaireResponse\/\$save$/],
  'submit-response': ['POST', /^\/fhir\/QuestionnaireResponse\/\$submit$/],
  populate: ['POST', /^\/fhir\/Questionnaire\/[\w.-]+\/\$populate$/],
};

type Config = { aidboxUrl: string; authorization: string; dist?: string };

const json = (status: number, body: object) => Response.json(body, { status });

export function handler({ aidboxUrl, authorization, dist = 'dist' }: Config) {
  const root = resolve(dist);

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);

    const [, tag] = url.pathname.match(/^\/api\/forms\/([\w-]+)$/) ?? [];
    if (tag !== undefined) {
      if (req.method !== 'POST' || !OPERATIONS[tag]) return json(404, { error: `Unknown operation ${tag}` });
      // A JSON content type cannot be sent cross-site without a CORS preflight, which this server never allows.
      if (!req.headers.get('content-type')?.startsWith('application/json')) {
        return json(415, { error: 'Expected application/json' });
      }

      const request: { url: string; method: string; body?: string } = await req.json();
      const target = new URL(request.url, 'http://gateway');
      const [method, path] = OPERATIONS[tag];

      // The URL is only accepted if it is the operation the tag stands for.
      // This is the place to check that the signed-in user may run it on these resources.
      if (request.method !== method || !path.test(target.pathname)) {
        return json(403, { error: `${tag}: ${request.method} ${target.pathname} is not allowed` });
      }

      const upstream = await fetch(aidboxUrl + target.pathname + target.search, {
        method,
        body: method === 'GET' ? undefined : request.body,
        redirect: 'manual',
        headers: { authorization, 'content-type': 'application/fhir+json' },
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          'content-type': upstream.headers.get('content-type') ?? 'application/json',
          'cache-control': 'no-store',
        },
      });
    }

    if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });

    // Static files; unknown paths (/, /preview) get index.html.
    const path = resolve(join(root, decodeURIComponent(url.pathname)));
    if (path !== root && !path.startsWith(root + '/')) return new Response('Not found', { status: 404 });
    const file = Bun.file(path);
    return new Response((await file.exists()) ? file : Bun.file(join(root, 'index.html')));
  };
}

if (import.meta.main) {
  const clientId = process.env.AIDBOX_CLIENT_ID ?? 'root';
  const secret = process.env.AIDBOX_CLIENT_SECRET;
  if (!secret) throw new Error('Set AIDBOX_CLIENT_SECRET');

  const server = Bun.serve({
    port: Number(process.env.PORT ?? 8080),
    fetch: handler({
      aidboxUrl: process.env.AIDBOX_URL ?? 'http://localhost:8888',
      authorization: 'Basic ' + btoa(`${clientId}:${secret}`),
      dist: process.env.DIST,
    }),
    error(error) {
      console.error(error);
      return new Response('Gateway error', { status: 502 });
    },
  });
  console.log(`Gateway: ${server.url}`);
}
