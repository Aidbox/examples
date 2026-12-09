/**
 * GET /plannet/<version>/fhir/metadata
 *
 * Each package ships a *requirements* CapabilityStatement (what a Plan-Net
 * server must do). This turns it into an *instance* statement for this
 * deployment: it instantiates the versioned requirements, pins every
 * supportedProfile to the version, and advertises the 1.2.0-only search
 * parameters on the 1.2.0 endpoint.
 *
 * The Practitioner entry on each endpoint:
 *
 *   /plannet/1.0.0/fhir/metadata
 *     "instantiates": [".../CapabilityStatement/plan-net|1.0.0"]
 *     { "type": "Practitioner",
 *       "supportedProfile": [".../plannet-Practitioner|1.0.0"],
 *       "searchParam": [ name, _id, _lastUpdated, family, given ] }
 *
 *   /plannet/1.2.0/fhir/metadata
 *     "instantiates": [".../CapabilityStatement/plan-net|1.2.0"]
 *     { "type": "Practitioner",
 *       "supportedProfile": [".../plannet-Practitioner|1.2.0"],
 *       "searchParam": [ name, _id, _lastUpdated, family, given, period ] }
 *
 * A client can tell which version it is talking to from `instantiates`, and
 * which search parameters it may use from `searchParam`, the same list the
 * 1.0.0 endpoint enforces (SEARCH_PARAMS_NEW_IN_1_2_0 in versions.ts).
 */
import cs_1_0_0 from '../capability/plan-net-1.0.0.json';
import cs_1_2_0 from '../capability/plan-net-1.2.0.json';
import type { CapabilityStatement, CapabilityStatementRestResource } from './fhir.ts';
import { SEARCH_PARAMS_NEW_IN_1_2_0 } from './versions.ts';

const REQUIREMENTS = {
  '1.0.0': cs_1_0_0,
  '1.2.0': cs_1_2_0,
} as unknown as Record<string, CapabilityStatement>;

export function capabilityStatement(version: string, baseUrl: string): CapabilityStatement {
  const req = REQUIREMENTS[version]!;
  const rest = req.rest![0]!;
  return {
    resourceType: 'CapabilityStatement',
    status: 'active',
    date: new Date().toISOString().slice(0, 10),
    kind: 'instance',
    instantiates: [`${req.url}|${version}`],
    software: { name: 'Aidbox + plannet-version-adapter' },
    implementation: { description: `Da Vinci PDex Plan-Net ${version}`, url: baseUrl },
    fhirVersion: '4.0.1',
    format: ['json'],
    rest: [
      {
        mode: 'server',
        security: rest.security,
        resource: (rest.resource ?? []).map((r) => withVersion(r, version)),
      },
    ],
  };
}

function withVersion(r: CapabilityStatementRestResource, version: string): CapabilityStatementRestResource {
  const extraParams =
    version === '1.2.0'
      ? SEARCH_PARAMS_NEW_IN_1_2_0.filter((p) => p.base === r.type).map(({ name, type, definition }) => ({ name, type, definition }))
      : [];
  return {
    type: r.type,
    supportedProfile: r.supportedProfile?.map((p) => `${p}|${version}`),
    interaction: [{ code: 'read' }, { code: 'search-type' }],
    searchInclude: r.searchInclude,
    searchRevInclude: r.searchRevInclude,
    searchParam: [...(r.searchParam ?? []).map(({ name, type, definition }) => ({ name, type, definition })), ...extraParams],
  };
}
