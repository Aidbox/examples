// Gateway between the browser and Aidbox.
//
// The browser only talks to this server:
//   - renderer runtime files (web component, /ui/sdc/renderer page, JS, CSS, fonts) are proxied as is;
//   - renderer data requests arrive at POST /api/forms/<tag> from the page's onFetch handler.
// Aidbox credentials stay here and never reach the browser.

import http from 'node:http';
import { readFile } from 'node:fs/promises';

const PORT = Number(process.env.PORT || 8080);
const AIDBOX_URL = process.env.AIDBOX_URL || 'http://localhost:8888';
const AUTHORIZATION = 'Basic ' + Buffer.from(
  `${process.env.AIDBOX_CLIENT_ID || 'root'}:${process.env.AIDBOX_CLIENT_SECRET}`,
).toString('base64');

// Renderer runtime: the only Aidbox paths the browser can load through the gateway.
const RUNTIME = /^\/(ui\/sdc\/renderer|static\/aidbox-forms-renderer-webcomponent\.js|static\/js\/forms_(shared|renderer)\.js|static\/(css|assets|font|favicon)\/[\w./-]+\.(css|woff2?|ttf|otf|svg|png|ico|webmanifest))$/;

// Renderer data requests: tag -> the method and Aidbox path it may use.
const OPERATIONS = {
  'get-config':            ['POST', /^\/\$sdc-config$/],
  'get-theme':             ['GET',  /^\/fhir\/QuestionnaireTheme\/[\w.-]+$/],
  'get-questionnaire':     ['GET',  /^\/sdc\/Questionnaire\/[\w.-]*$/],
  'get-response':          ['GET',  /^\/sdc\/QuestionnaireResponse\/[\w.-]+$/],
  'search-choice-options': ['POST', /^\/sdc\/ValueSet\/\$expand$/],
  'save-response':         ['POST', /^\/fhir\/QuestionnaireResponse\/\$save$/],
  'submit-response':       ['POST', /^\/fhir\/QuestionnaireResponse\/\$submit$/],
  'repopulate':            ['POST', /^\/fhir\/Questionnaire\/\$populate$/],
};

function aidbox(path, { method = 'GET', body } = {}) {
  return fetch(AIDBOX_URL + path, {
    method,
    body,
    redirect: 'manual',
    headers: { authorization: AUTHORIZATION, 'content-type': 'application/json' },
  });
}

async function send(res, upstream) {
  res.writeHead(upstream.status, {
    'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
  });
  res.end(Buffer.from(await upstream.arrayBuffer()));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://gateway');

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(await readFile(new URL('./index.html', import.meta.url)));
  }

  if (req.method === 'GET' && RUNTIME.test(url.pathname)) {
    return send(res, await aidbox(url.pathname + url.search));
  }

  const [, tag] = url.pathname.match(/^\/api\/forms\/([\w-]+)$/) || [];
  if (req.method === 'POST' && OPERATIONS[tag]) {
    // { url, method, body } as the renderer passed them to onFetch.
    const request = JSON.parse(await readBody(req));
    const target = new URL(request.url, 'http://gateway');
    const [method, path] = OPERATIONS[tag];

    // The renderer's URL is only accepted if it is the operation the tag stands for.
    // This is the place to check that the signed-in user may run it on these resources.
    if (request.method !== method || !path.test(target.pathname)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: `${tag}: ${request.method} ${target.pathname} is not allowed` }));
    }

    return send(res, await aidbox(target.pathname + target.search, { method, body: request.body ?? undefined }));
  }

  res.writeHead(404);
  res.end();
}

http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error(error);
    res.writeHead(502);
    res.end();
  });
}).listen(PORT, () => console.log(`Gateway: http://localhost:${PORT}`));
