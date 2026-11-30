/**
 * Serves the demo presentation (index.html) and the live calls its slides make:
 *
 *   GET  /api/call?client=&version=&path=   token from Keycloak, then GET through Kong
 *   GET  /api/why?client=&version=          which AccessPolicies matched (Aidbox ?__debug=policy)
 *   POST /api/role  {action, role}          grant or revoke a role for the demo client
 *   POST /api/reset                         delete the demo client
 *
 * Everything goes through the real components. Only the demo clients' secrets are known here.
 */
const KONG = process.env.KONG_URL ?? 'http://localhost:8000';
const AIDBOX = process.env.AIDBOX_URL ?? 'http://localhost:8080';
const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8081';

/** Created on the "roles" slide to show that access follows the roles in Keycloak. */
const DEMO_CLIENT = 'pharmacy-locator';
const SECRETS: Record<string, string> = {
  'legacy-directory': 'legacy-directory-secret',
  'member-portal': 'member-portal-secret',
  aggregator: 'aggregator-secret',
  [DEMO_CLIENT]: `${DEMO_CLIENT}-secret`,
};
const VERSIONS = ['1.0.0', '1.2.0'];
const ROLES = VERSIONS.map((v) => `plannet-${v}-reader`);
const PATH = /^(Endpoint|HealthcareService|InsurancePlan|Location|Organization|OrganizationAffiliation|Practitioner|PractitionerRole)(\/[A-Za-z0-9.-]+)?(\?[A-Za-z0-9_=&:.,|-]*)?$/;
const SHOWN_HEADERS = ['deprecation', 'sunset', 'link', 'x-ratelimit-remaining-minute', 'content-type'];

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  routes: {
    '/': () => new Response(Bun.file(`${import.meta.dir}/index.html`)),
    '/health': () => new Response('ok'),

    '/api/call': async (req) => {
      const q = new URL(req.url).searchParams;
      const client = q.get('client') ?? '', version = q.get('version') ?? '', path = q.get('path') ?? '';
      if (!SECRETS[client] || !VERSIONS.includes(version) || !PATH.test(path)) return bad('unknown client, version or path');
      const token = await getToken(client);
      if (!token.access_token) return Response.json({ token: token });
      const started = performance.now();
      const res = await fetch(`${KONG}/plannet/${version}/fhir/${path}`, { headers: { authorization: `Bearer ${token.access_token}` } });
      const ms = Math.round(performance.now() - started);
      const text = await res.text();
      return Response.json({
        request: `GET /plannet/${version}/fhir/${path}`,
        status: res.status, ms,
        headers: Object.fromEntries(SHOWN_HEADERS.flatMap((h) => (res.headers.get(h) ? [[h, res.headers.get(h)]] : []))),
        body: parse(text),
        claims: claims(token.access_token),
      });
    },

    '/api/why': async (req) => {
      const q = new URL(req.url).searchParams;
      const client = q.get('client') ?? '', version = q.get('version') ?? '';
      if (!SECRETS[client] || !VERSIONS.includes(version)) return bad('unknown client or version');
      const token = await getToken(client);
      if (!token.access_token) return Response.json({ token });
      // Straight to Aidbox: the debug output lists every AccessPolicy tried and why it failed.
      const res = await fetch(`${AIDBOX}/plannet/${version}/fhir/Practitioner?__debug=policy`, { headers: { authorization: `Bearer ${token.access_token}` } });
      const debug = (await res.json()) as { request?: { params?: unknown }; policies?: { id: string; 'eval-result': boolean; errors?: unknown[] }[] };
      return Response.json({
        params: debug.request?.params,
        policies: (debug.policies ?? []).filter((p) => p.id.startsWith('as-keycloak-')).map((p) => ({ id: p.id, matched: p['eval-result'], errors: p.errors ?? [] })),
      });
    },

    '/api/role': {
      POST: async (req) => {
        const { action, role } = (await req.json()) as { action?: string; role?: string };
        if (!['grant', 'revoke'].includes(action ?? '') || !ROLES.includes(role ?? '')) return bad('unknown action or role');
        const kc = await keycloakAdmin();
        const user = await serviceAccount(kc);
        const rep = await kc('GET', `/roles/${role}`);
        await kc(action === 'grant' ? 'POST' : 'DELETE', `/users/${user.id}/role-mappings/realm`, [rep]);
        return Response.json({ client: DEMO_CLIENT, roles: await rolesOf(kc, user.id) });
      },
      GET: async () => {
        const kc = await keycloakAdmin();
        const user = await serviceAccount(kc);
        return Response.json({ client: DEMO_CLIENT, roles: await rolesOf(kc, user.id) });
      },
    },

    '/api/reset': {
      POST: async () => {
        const kc = await keycloakAdmin();
        const found = (await kc('GET', `/clients?clientId=${DEMO_CLIENT}`)) as { id: string }[];
        for (const c of found) await kc('DELETE', `/clients/${c.id}`);
        return Response.json({ deleted: found.length });
      },
    },
  },
  fetch: () => new Response('Not found', { status: 404 }),
  error: (err) => Response.json({ error: err.message }, { status: 500 }),
});
console.log('presentation on :3000');

// ---------------------------------------------------------------------------

async function getToken(client: string): Promise<{ access_token?: string; error?: string; error_description?: string }> {
  const res = await fetch(`${KEYCLOAK}/realms/plannet/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: client, client_secret: SECRETS[client]! }),
  });
  return res.json() as Promise<{ access_token?: string }>;
}

function claims(jwt: string): Record<string, unknown> {
  const c = JSON.parse(Buffer.from(jwt.split('.')[1]!, 'base64url').toString());
  return { iss: c.iss, azp: c.azp, realm_access: c.realm_access, exp: c.exp };
}

type Kc = (method: string, path: string, body?: unknown) => Promise<any>;

/** Keycloak admin REST API for the plannet realm, as the bootstrap admin. */
async function keycloakAdmin(): Promise<Kc> {
  const res = await fetch(`${KEYCLOAK}/realms/master/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli', username: 'admin', password: 'admin' }),
  });
  const { access_token } = (await res.json()) as { access_token: string };
  return async (method, path, body) => {
    const r = await fetch(`${KEYCLOAK}/admin/realms/plannet${path}`, {
      method,
      headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`Keycloak ${method} ${path}: ${r.status} ${await r.text()}`);
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  };
}

/** The demo client's service-account user. Creates the client, with no roles, the first time. */
async function serviceAccount(kc: Kc): Promise<{ id: string }> {
  let [client] = (await kc('GET', `/clients?clientId=${DEMO_CLIENT}`)) as { id: string }[];
  if (!client) {
    await kc('POST', '/clients', {
      clientId: DEMO_CLIENT, secret: SECRETS[DEMO_CLIENT], enabled: true, protocol: 'openid-connect',
      publicClient: false, serviceAccountsEnabled: true, standardFlowEnabled: false,
      directAccessGrantsEnabled: false, fullScopeAllowed: false, defaultClientScopes: ['basic', 'roles'],
    });
    [client] = await kc('GET', `/clients?clientId=${DEMO_CLIENT}`);
  }
  return kc('GET', `/clients/${client!.id}/service-account-user`);
}

async function rolesOf(kc: Kc, userId: string): Promise<string[]> {
  const mapped = (await kc('GET', `/users/${userId}/role-mappings/realm`)) as { name: string }[];
  return mapped.map((r) => r.name).filter((n) => ROLES.includes(n)).sort();
}

function parse(text: string): unknown {
  try { return JSON.parse(text); } catch { return text; }
}

function bad(message: string): Response {
  return Response.json({ error: message }, { status: 400 });
}
