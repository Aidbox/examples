/**
 * The Plan-Net versions this server exposes, and how each one differs from
 * what is stored.
 *
 * Aidbox stores ONE copy of the directory, in the shape of the newest version
 * (1.2.0). Each exposed version is a view over that copy:
 *
 *   /plannet/1.2.0/fhir/...  stored shape, profiles stamped |1.2.0
 *   /plannet/1.0.0/fhir/...  stored shape run through the 1.0.0 downgrade
 *                            rules, profiles stamped |1.0.0, and the search
 *                            parameters that only exist in 1.2.0 refused
 *
 * Where each difference between the packages is handled:
 *
 *   resource content    fromStorage           transforms/v1_0_0.ts
 *   search parameters   unsupportedSearchParams + refusedParams (below)
 *   /metadata           capability.ts
 *   anything missed     validation.ts         (Aidbox $validate on every response)
 *
 * Adding a version: install its package (init-bundle.json), add an entry here,
 * a Kong route, a Keycloak role and an AccessPolicy for that role (README:
 * "Add a role").
 */
import { downgradeTo_1_0_0 } from './transforms/v1_0_0.ts';
import type { CapabilityStatementRestResourceSearchParam, DirectoryResource } from './fhir.ts';
import { stampProfiles } from './fhir.ts';

export const STORAGE_VERSION = '1.2.0';

export interface PlanNetVersion {
  /** Exact package version, also the path segment: /plannet/<version>/fhir */
  version: string;
  /** Applied to every resource read from Aidbox before it leaves the server. */
  fromStorage: (resource: DirectoryResource) => DirectoryResource;
  /**
   * Search parameters (by resource type) that this version does not define.
   * A request that uses one gets a 400 instead of silently different results.
   */
  unsupportedSearchParams: Record<string, string[]>;
}

const SP = 'http://hl7.org/fhir/us/davinci-pdex-plan-net/SearchParameter/';

/**
 * Search parameters the 1.2.0 package defines and 1.0.0 does not. One list,
 * used twice:
 *
 *   - the 1.0.0 endpoint refuses them (unsupportedSearchParams below), and
 *   - the 1.2.0 /metadata advertises them (capability.ts). The 1.2.0
 *     package's own CapabilityStatement does not list them.
 *
 * Both versions are installed in the same Aidbox, so Aidbox itself would
 * happily run `Practitioner?period=...` for a 1.0.0 client. Refusing it is
 * what keeps the 1.0.0 endpoint to the 1.0.0 search API.
 */
export const SEARCH_PARAMS_NEW_IN_1_2_0: ({ base: string } & Required<Pick<CapabilityStatementRestResourceSearchParam, 'name' | 'type' | 'definition'>>)[] = [
  { base: 'HealthcareService', name: 'delivery-method', type: 'token', definition: `${SP}healthcareservice-delivery-method` },
  { base: 'InsurancePlan', name: 'network', type: 'reference', definition: `${SP}insuranceplan-network` },
  { base: 'Organization', name: 'period', type: 'date', definition: `${SP}organization-period` },
  { base: 'OrganizationAffiliation', name: 'period', type: 'date', definition: `${SP}organizationaffiliation-period` },
  { base: 'Practitioner', name: 'period', type: 'date', definition: `${SP}practitioner-period` },
  { base: 'PractitionerRole', name: 'period', type: 'date', definition: `${SP}practitionerrole-period` },
];

export const VERSIONS: Record<string, PlanNetVersion> = {
  '1.2.0': {
    version: '1.2.0',
    fromStorage: (r) => stampProfiles(r, '1.2.0'),
    unsupportedSearchParams: {},
  },
  '1.0.0': {
    version: '1.0.0',
    fromStorage: downgradeTo_1_0_0,
    unsupportedSearchParams: SEARCH_PARAMS_NEW_IN_1_2_0.reduce<Record<string, string[]>>(
      (acc, p) => ({ ...acc, [p.base]: [...(acc[p.base] ?? []), p.name] }),
      {},
    ),
  },
};

/** The resource types Plan-Net defines profiles for. Everything else is 404. */
export const PLAN_NET_TYPES = [
  'Endpoint',
  'HealthcareService',
  'InsurancePlan',
  'Location',
  'Organization',
  'OrganizationAffiliation',
  'Practitioner',
  'PractitionerRole',
] as const;

/**
 * Plan-Net search parameters the version does not define, including when they
 * hide inside a chain, a modifier, or an _include / _revinclude. On 1.0.0:
 *
 *   GET Practitioner?period=ge2026-01-01                → refused  Practitioner:period
 *   GET Practitioner?period:missing=true                → refused  Practitioner:period
 *   GET InsurancePlan?network.name=Acme                 → refused  InsurancePlan:network
 *   GET InsurancePlan?_include=InsurancePlan:network    → refused  InsurancePlan:network
 *   GET Organization?_revinclude=HealthcareService:delivery-method
 *                                                       → refused  HealthcareService:delivery-method
 *   GET PractitionerRole?network=Organization/x         → allowed: PractitionerRole's `network`
 *                                                         exists in 1.0.0; only InsurancePlan's is new
 *
 * A refused request gets 400 with an OperationOutcome naming the parameter,
 * rather than different results from what a 1.0.0 server would return.
 */
export function refusedParams(version: PlanNetVersion, type: string, params: [string, string][]): string[] {
  const refused = new Set<string>();
  const unsupportedFor = (t: string) => version.unsupportedSearchParams[t] ?? [];

  for (const [key, value] of params) {
    const name = key.split(/[:.]/)[0]!;
    if (unsupportedFor(type).includes(name)) refused.add(`${type}:${name}`);

    if (key.startsWith('_include') || key.startsWith('_revinclude')) {
      const [source, param] = value.split(':');
      if (source && param && unsupportedFor(source).includes(param)) refused.add(`${source}:${param}`);
    }
  }
  return [...refused];
}
