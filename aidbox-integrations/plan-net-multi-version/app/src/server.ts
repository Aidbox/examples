/**
 * Plan-Net version adapter: an Aidbox App.
 *
 * Aidbox owns the URLs /plannet/<version>/fhir/... (declared as App operations
 * in init-bundle.json), authenticates the caller, applies AccessPolicies, and
 * then forwards the operation here as a JSON-RPC envelope. This service reads
 * the stored directory from Aidbox's own FHIR API and returns it in the shape
 * of the requested Plan-Net version.
 */
import type { Bundle, BundleEntry, DirectoryResource, OperationOutcome, OperationOutcomeIssue } from './fhir.ts';
import { operationOutcome } from './fhir.ts';
import { PLAN_NET_TYPES, VERSIONS, refusedParams, type PlanNetVersion } from './versions.ts';
import { validateResponse } from './validation.ts';
import { capabilityStatement } from './capability.ts';

const config = {
  port: Number(process.env.PORT ?? 3000),
  /** Where this app reaches Aidbox. */
  aidboxUrl: env('AIDBOX_URL'),
  /** Aidbox writes BOX_WEB_BASE_URL into Bundle links and fullUrls. */
  aidboxWebBaseUrl: env('AIDBOX_WEB_BASE_URL'),
  clientId: env('AIDBOX_CLIENT_ID'),
  clientSecret: env('AIDBOX_CLIENT_SECRET'),
  /** Shared secret from App.endpoint.secret; Aidbox sends it as Basic auth. */
  appId: env('APP_ID'),
  appSecret: env('APP_SECRET'),
  /** What clients see: the Kong proxy. */
  publicBaseUrl: env('PUBLIC_BASE_URL'),
};

interface OperationRequest {
  operation: { id: string };
  request: {
    'route-params': Record<string, string>;
    params?: Record<string, string | string[]>;
    headers?: Record<string, string>;
  };
}

const aidboxAuth = 'Basic ' + btoa(`${config.clientId}:${config.clientSecret}`);
const appAuth = 'Basic ' + btoa(`${config.appId}:${config.appSecret}`);

Bun.serve({
  port: config.port,
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/health') return Response.json({ status: 'ok' });

    if (req.method === 'POST' && url.pathname === '/aidbox') {
      if (req.headers.get('authorization') !== appAuth) {
        return operationOutcome(401, 'security', 'Not called by Aidbox');
      }
      try {
        return await dispatch((await req.json()) as OperationRequest);
      } catch (err) {
        console.error(err);
        return operationOutcome(500, 'exception', 'Internal error');
      }
    }
    return operationOutcome(404, 'not-found', `${req.method} ${url.pathname} not found`);
  },
});
console.log(`plannet-version-adapter listening on :${config.port}`);

async function dispatch(op: OperationRequest): Promise<Response> {
  const route = op.request['route-params'];
  const version = VERSIONS[route.version ?? ''];
  if (!version) {
    return operationOutcome(404, 'not-found', `Unknown Plan-Net version '${route.version}'. Known: ${Object.keys(VERSIONS).join(', ')}`);
  }

  if (op.operation.id === 'plannet-metadata') {
    return fhirJson(capabilityStatement(version.version, baseUrl(version)));
  }

  const type = route.type ?? '';
  if (!(PLAN_NET_TYPES as readonly string[]).includes(type)) {
    return operationOutcome(404, 'not-supported', `${type} is not part of the Plan-Net API`);
  }

  switch (op.operation.id) {
    case 'plannet-read':
      return read(version, type, route.id ?? '');
    case 'plannet-search':
      return search(version, type, queryParams(op));
    default:
      return operationOutcome(400, 'not-supported', `Unsupported operation ${op.operation.id}`);
  }
}

/**
 * A read reads the stored resource, then does steps 3 and 5 of a search
 * (below): convert it to the version, then validate it. Validation problems
 * are only logged; a single resource has no Bundle to carry them.
 */
async function read(version: PlanNetVersion, type: string, id: string): Promise<Response> {
  const res = await aidbox(`/fhir/${type}/${encodeURIComponent(id)}`);
  if (!res.ok) return passThroughError(res);
  const resource = version.fromStorage((await res.json()) as DirectoryResource);
  logNonConformance(version, await validateResponse(postToAidbox, version.version, [resource]));
  return fhirJson(resource);
}

/**
 * A search, step by step, for GET /plannet/1.0.0/fhir/HealthcareService?_count=50:
 *
 *   1. Refuse 1.2.0-only search parameters      refusedParams (versions.ts)
 *        ?delivery-method=virtual → 400 here, Aidbox is never asked.
 *   2. Run the search on the stored data         GET /fhir/HealthcareService?_count=50
 *        Same query for every version: there is one copy of the data.
 *   3. Convert every entry to the version        version.fromStorage (transforms/v1_0_0.ts)
 *        DemoTelehealthBehavioral: 2 categories → 1, profile → |1.0.0
 *   4. Point links at the version's endpoint     rewriteUrl
 *        http://localhost:8080/fhir/HealthcareService?_page=2
 *        → http://localhost:8000/plannet/1.0.0/fhir/HealthcareService?_page=2
 *   5. Validate what is about to be sent         validateResponse (validation.ts)
 *        One Bundle/$validate call; each entry is checked against |1.0.0.
 *        Problems are added as a search.mode=outcome entry, the rest is served.
 */
async function search(version: PlanNetVersion, type: string, params: [string, string][]): Promise<Response> {
  const refused = refusedParams(version, type, params);
  if (refused.length) {
    return operationOutcome(
      400,
      'not-supported',
      `Search parameter(s) ${refused.join(', ')} are not defined in Plan-Net ${version.version}. ` +
        `They were added in a later version; use /plannet/1.2.0/fhir.`,
    );
  }

  const res = await aidbox(`/fhir/${type}?${new URLSearchParams(params)}`);
  if (!res.ok) return passThroughError(res);
  const bundle = (await res.json()) as Bundle<DirectoryResource>;

  const entry: BundleEntry<DirectoryResource | OperationOutcome>[] = (bundle.entry ?? []).map((e) => ({
    ...e,
    fullUrl: e.fullUrl && rewriteUrl(e.fullUrl, version),
    resource: e.resource && version.fromStorage(e.resource),
  }));

  // Resources that don't satisfy this version's profiles are still served,
  // with a warning in the Bundle so the client (and the operator) can see it.
  const resources = entry.flatMap((e) => (e.resource ? [e.resource as DirectoryResource] : []));
  const issues = await validateResponse(postToAidbox, version.version, resources);
  logNonConformance(version, issues);
  if (issues.length) entry.push({ resource: { resourceType: 'OperationOutcome', issue: issues }, search: { mode: 'outcome' } });

  return fhirJson({
    ...bundle,
    link: bundle.link?.map((l) => ({ ...l, url: rewriteUrl(l.url, version) })),
    entry,
  } satisfies Bundle<DirectoryResource | OperationOutcome>);
}

function logNonConformance(version: PlanNetVersion, issues: OperationOutcomeIssue[]): void {
  for (const i of issues) console.warn(`[plan-net ${version.version}] ${i.diagnostics}`);
}

function queryParams(op: OperationRequest): [string, string][] {
  const out: [string, string][] = [];
  for (const [key, value] of Object.entries(op.request.params ?? {})) {
    if (key in op.request['route-params']) continue;
    for (const v of Array.isArray(value) ? value : [value]) out.push([key, v]);
  }
  return out;
}

function baseUrl(version: PlanNetVersion): string {
  return `${config.publicBaseUrl}/plannet/${version.version}/fhir`;
}

/** Aidbox's own /fhir URLs become the versioned public URLs behind Kong. */
function rewriteUrl(url: string, version: PlanNetVersion): string {
  const prefix = `${config.aidboxWebBaseUrl}/fhir`;
  return url.startsWith(prefix) ? baseUrl(version) + url.slice(prefix.length) : url;
}

function aidbox(path: string): Promise<Response> {
  return fetch(config.aidboxUrl + path, {
    headers: { authorization: aidboxAuth, accept: 'application/fhir+json' },
  });
}

function postToAidbox(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(config.aidboxUrl + path, {
    method: 'POST',
    headers: { ...headers, authorization: aidboxAuth, 'content-type': 'application/fhir+json', accept: 'application/fhir+json' },
    body: JSON.stringify(body),
  });
}

async function passThroughError(res: Response): Promise<Response> {
  return new Response(await res.text(), {
    status: res.status,
    headers: { 'content-type': 'application/fhir+json' },
  });
}

function fhirJson(body: unknown): Response {
  return Response.json(body, { headers: { 'content-type': 'application/fhir+json' } });
}

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}
