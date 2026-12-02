import { describe, expect, test } from 'bun:test';
import { downgradeTo_1_0_0 } from '../src/transforms/v1_0_0.ts';
import { VERSIONS, refusedParams } from '../src/versions.ts';
import { validateResponse } from '../src/validation.ts';
import type { DirectoryResource, HealthcareService, InsurancePlan, Organization, Practitioner } from '../src/fhir.ts';

const SD = 'http://hl7.org/fhir/us/davinci-pdex-plan-net/StructureDefinition/';
const CS = 'http://hl7.org/fhir/us/davinci-pdex-plan-net/CodeSystem/';
const NPI = 'http://hl7.org/fhir/sid/us-npi';

/** Run the downgrade and narrow the result back to the input's type. */
const downgrade = <T extends DirectoryResource>(r: T) => downgradeTo_1_0_0(r) as T;

describe('downgrade to 1.0.0', () => {
  test('stamps Plan-Net profiles with |1.0.0 and leaves others alone', () => {
    const out = downgrade<Practitioner>({
      resourceType: 'Practitioner',
      meta: { profile: [`${SD}plannet-Practitioner`, 'http://example.org/other'] },
    });
    expect(out.meta?.profile).toEqual([`${SD}plannet-Practitioner|1.0.0`, 'http://example.org/other']);
  });

  test('HealthcareService keeps only the Plan-Net category', () => {
    const out = downgrade<HealthcareService>({
      resourceType: 'HealthcareService',
      category: [
        { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/service-category', code: '8' }] },
        { coding: [{ system: `${CS}HealthcareServiceCategoryCS`, code: 'behav' }] },
      ],
    });
    expect(out.category).toEqual([{ coding: [{ system: `${CS}HealthcareServiceCategoryCS`, code: 'behav' }] }]);
  });

  test('Network keeps the first address; a plain Organization keeps all', () => {
    const address = [{ city: 'Hartford' }, { city: 'New Haven' }];
    const network = downgrade<Organization>({ resourceType: 'Organization', meta: { profile: [`${SD}plannet-Network`] }, address });
    const org = downgrade<Organization>({ resourceType: 'Organization', meta: { profile: [`${SD}plannet-Organization`] }, address });
    expect(network.address).toEqual([{ city: 'Hartford' }]);
    expect(org.address).toEqual(address);
  });

  test('keeps the first NPI and every other identifier', () => {
    const out = downgrade<Practitioner>({
      resourceType: 'Practitioner',
      identifier: [
        { system: NPI, value: '1' },
        { system: 'urn:license', value: 'L' },
        { system: NPI, value: '2' },
      ],
    });
    expect(out.identifier).toEqual([
      { system: NPI, value: '1' },
      { system: 'urn:license', value: 'L' },
    ]);
  });

  test('drops extensions introduced in 1.2.0, keeps the rest', () => {
    const keep = { url: `${SD}newpatients`, extension: [] };
    const out = downgrade<Practitioner>({
      resourceType: 'Practitioner',
      extension: [{ url: `${SD}practitioner-period`, valuePeriod: { start: '2026-06-01' } }, keep],
    });
    expect(out.extension).toEqual([keep]);

    const none = downgrade<Organization>({
      resourceType: 'Organization',
      extension: [{ url: 'http://hl7.org/fhir/StructureDefinition/organization-period', valuePeriod: {} }],
    });
    expect('extension' in none).toBe(false);
  });

  test('catastrophic plan types become text only', () => {
    const out = downgrade<InsurancePlan>({
      resourceType: 'InsurancePlan',
      plan: [
        { type: { coding: [{ system: `${CS}InsurancePlanTypeCS`, code: 'catastrophic', display: 'Catastrophic-QHP' }] } },
        { type: { coding: [{ system: `${CS}InsurancePlanTypeCS`, code: 'gold' }] } },
      ],
    });
    expect(out.plan).toEqual([
      { type: { text: 'Catastrophic-QHP' } },
      { type: { coding: [{ system: `${CS}InsurancePlanTypeCS`, code: 'gold' }] } },
    ]);
  });

  test('does not mutate the stored resource', () => {
    const stored: Organization = { resourceType: 'Organization', meta: { profile: [`${SD}plannet-Network`] }, address: [{}, {}] };
    const copy = structuredClone(stored);
    downgradeTo_1_0_0(stored);
    expect(stored).toEqual(copy);
  });
});

describe('response validation', () => {
  const served: DirectoryResource[] = [
    { resourceType: 'HealthcareService', id: 'hs-1' },
    { resourceType: 'Practitioner', id: 'pr-1' },
  ];
  /** A stand-in for Aidbox's Bundle/$validate that answers with these issues. */
  const aidboxSays = (issue: object[]) => async () => Response.json({ resourceType: 'OperationOutcome', issue });

  test('maps Bundle entry paths back to the resource and its own path', async () => {
    const issues = await validateResponse(aidboxSays([
      { severity: 'fatal', code: 'invalid', expression: ['Bundle.entry[0].resource.category'], diagnostics: 'Invalid array cardinality.' },
    ]), '1.0.0', served);
    expect(issues).toEqual([{
      severity: 'warning',
      code: 'invalid',
      expression: ['HealthcareService.category'],
      diagnostics: 'HealthcareService/hs-1 does not conform to Plan-Net 1.0.0: Invalid array cardinality.',
    }]);
  });

  test('reports every error Aidbox returns, in every version', async () => {
    // The 1.0.0 qualification extensions are corrected in init-bundle.json, so a
    // missing qualification value is a real problem in every version.
    const qualification = {
      severity: 'fatal', code: 'invalid',
      expression: ['Bundle.entry[1].resource.qualification[0].extension[0].extension[0].value'],
      diagnostics: "The property 'value' is required",
    };
    for (const version of ['1.0.0', '1.2.0']) {
      expect(await validateResponse(aidboxSays([qualification]), version, served)).toHaveLength(1);
    }
  });

  test('ignores warnings and serves unvalidated when Aidbox cannot validate', async () => {
    const warning = { severity: 'warning', code: 'invalid', expression: ['Bundle.entry[0].resource'], diagnostics: 'w' };
    expect(await validateResponse(aidboxSays([warning]), '1.0.0', served)).toEqual([]);
    const down = async () => { throw new Error('connection refused'); };
    expect(await validateResponse(down, '1.0.0', served)).toEqual([]);
  });

  test('sends every resource in one Bundle, without reference checks', async () => {
    let sent: { path?: string; body?: { entry: unknown[] }; headers?: Record<string, string> } = {};
    await validateResponse(async (path, body, headers) => {
      sent = { path, body: body as { entry: unknown[] }, headers };
      return Response.json({ resourceType: 'OperationOutcome', issue: [] });
    }, '1.2.0', served);
    expect(sent.path).toBe('/fhir/Bundle/$validate');
    expect(sent.body?.entry).toHaveLength(2);
    expect(sent.headers).toEqual({ 'aidbox-validation-skip': 'reference' });
  });
});

describe('search parameters', () => {
  const v1 = VERSIONS['1.0.0']!;
  const v12 = VERSIONS['1.2.0']!;

  test('1.0.0 refuses parameters added in 1.2.0, in every position', () => {
    expect(refusedParams(v1, 'Practitioner', [['period', 'ge2026-01-01']])).toEqual(['Practitioner:period']);
    expect(refusedParams(v1, 'Practitioner', [['period:missing', 'true']])).toEqual(['Practitioner:period']);
    expect(refusedParams(v1, 'InsurancePlan', [['network.name', 'Acme']])).toEqual(['InsurancePlan:network']);
    expect(refusedParams(v1, 'InsurancePlan', [['_include', 'InsurancePlan:network']])).toEqual(['InsurancePlan:network']);
    expect(refusedParams(v1, 'Organization', [['_revinclude', 'HealthcareService:delivery-method']])).toEqual([
      'HealthcareService:delivery-method',
    ]);
  });

  test('1.0.0 allows its own parameters; 1.2.0 allows everything', () => {
    expect(refusedParams(v1, 'Practitioner', [['name', 'Smith'], ['_count', '10']])).toEqual([]);
    expect(refusedParams(v1, 'PractitionerRole', [['network', 'Organization/x']])).toEqual([]);
    expect(refusedParams(v12, 'Practitioner', [['period', 'ge2026-01-01']])).toEqual([]);
  });
});
