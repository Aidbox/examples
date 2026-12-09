/**
 * Proves each endpoint serves its version: fetches every directory resource
 * through Kong at /plannet/<version>/fhir and validates it in Aidbox against
 * the Plan-Net profiles of that exact version (meta.profile carries |<version>).
 *
 *   bun scripts/check-conformance.ts
 *
 * Exits non-zero if any resource fails validation for the version it was served as.
 */
// Validated like the app's responses: without reference checks (see validation.ts).
import { SKIP_REFERENCES } from '../app/src/validation.ts';

const KONG = process.env.KONG_URL ?? 'http://localhost:8000';
const AIDBOX = process.env.AIDBOX_URL ?? 'http://localhost:8080';
const KEYCLOAK = process.env.KEYCLOAK_URL ?? 'http://localhost:8081';
const ROOT = 'Basic ' + btoa(`root:${process.env.AIDBOX_ROOT_SECRET ?? 'cExyBIjYkT'}`);

const VERSIONS = ['1.0.0', '1.2.0'];
const TYPES = [
  'Endpoint', 'HealthcareService', 'InsurancePlan', 'Location',
  'Organization', 'OrganizationAffiliation', 'Practitioner', 'PractitionerRole',
];

type Issue = { severity: string; diagnostics?: string; expression?: string[] };

const token = await fetch(`${KEYCLOAK}/realms/plannet/protocol/openid-connect/token`, {
  method: 'POST',
  body: new URLSearchParams({ grant_type: 'client_credentials', client_id: 'aggregator', client_secret: 'aggregator-secret' }),
}).then(async (r) => ((await r.json()) as { access_token: string }).access_token);

let failures = 0;
for (const version of VERSIONS) {
  let checked = 0;
  for (const type of TYPES) {
    const bundle = await get(`${KONG}/plannet/${version}/fhir/${type}?_count=500`);
    for (const { resource } of bundle.entry ?? []) {
      checked++;
      const issues = await validate(resource);
      if (issues.length) {
        failures++;
        console.log(`✗ ${version} ${type}/${resource.id}`);
        for (const i of issues) console.log(`    ${i.expression?.join(', ')}: ${i.diagnostics}`);
      }
    }
  }
  console.log(`${version}: ${checked} resources checked`);
}
console.log(failures ? `\n${failures} resource(s) failed` : '\nAll resources conform to the version they were served as.');
process.exit(failures ? 1 : 0);

async function get(url: string) {
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${url}: ${res.status} ${await res.text()}`);
  return (await res.json()) as { entry?: { resource: { resourceType: string; id: string } }[] };
}

async function validate(resource: { resourceType: string }): Promise<Issue[]> {
  const res = await fetch(`${AIDBOX}/fhir/${resource.resourceType}/$validate`, {
    method: 'POST',
    headers: { ...SKIP_REFERENCES, authorization: ROOT, 'content-type': 'application/fhir+json' },
    body: JSON.stringify(resource),
  });
  const outcome = (await res.json()) as { issue?: Issue[] };
  return (outcome.issue ?? []).filter((i) => i.severity === 'error' || i.severity === 'fatal');
}
