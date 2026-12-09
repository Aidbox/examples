/**
 * Downgrade a stored (Plan-Net 1.2.0) resource to what a Plan-Net 1.0.0 client
 * expects.
 *
 * How each kind of difference between the two packages is handled
 * ----------------------------------------------------------------
 *
 * 1. 1.2.0 is STRICTER than 1.0.0 → nothing to do.
 *    Stored data is validated against 1.2.0 on write, so it already satisfies
 *    the looser 1.0.0 rule.
 *      e.g. Organization.address: 0..* in 1.0.0, 1..* in 1.2.0
 *           PractitionerRole network-reference: 0..* in 1.0.0, 0..1 in 1.2.0
 *
 * 2. 1.0.0 is STRICTER, but the data is always there → nothing to do.
 *      e.g. meta.lastUpdated: required in 1.0.0, optional in 1.2.0.
 *           Aidbox sets it on every write.
 *
 * 3. 1.2.0 ALLOWS MORE than 1.0.0 → a rule below.
 *    More repetitions, new extensions, new codes. 1.2.0 data can use them and
 *    a 1.0.0 client can't receive them, so the rule removes or reduces them.
 *
 * 4. 1.0.0 is STRICTER and the data may be missing → cannot be fixed here.
 *      e.g. HealthcareService delivery-method extension: required in 1.0.0,
 *           optional in 1.2.0.
 *    A view cannot invent data. Response validation (validation.ts) flags the
 *    resource, and the data has to be fixed where it is written.
 *
 * Search parameters that exist only in 1.2.0 are not a transform: the 1.0.0
 * endpoint refuses them (refusedParams in versions.ts).
 *
 * Each rule below shows the stored 1.2.0 JSON and what a 1.0.0 client gets.
 * The examples are the demo resources from init-bundle.json; compare
 *   GET /plannet/1.2.0/fhir/<Type>/<id>   and   GET /plannet/1.0.0/fhir/<Type>/<id>
 */
import {
  isHealthcareService,
  isInsurancePlan,
  isOrganization,
  isPractitioner,
} from '../fhir-types/plan-net-1.2.0/hl7-fhir-r4-core';
import { periodProfile as OrganizationPeriodExtension } from '../fhir-types/plan-net-1.2.0/hl7-fhir-r4-core/profiles';
import type { CodeableConcept, Coding, DirectoryResource } from '../fhir.ts';
import { PLAN_NET_SD, PlanNet_1_2_0, hasProfile, stampProfiles } from '../fhir.ts';

const NPI = 'http://hl7.org/fhir/sid/us-npi';
const CATEGORY_CS = 'http://hl7.org/fhir/us/davinci-pdex-plan-net/CodeSystem/HealthcareServiceCategoryCS';
const PLAN_TYPE_CS = 'http://hl7.org/fhir/us/davinci-pdex-plan-net/CodeSystem/InsurancePlanTypeCS';

/**
 * Extensions that 1.2.0 introduced. A 1.0.0 client has no definition for them.
 * practitioner-period has no generated class: 1.2.0 defines it, but none of
 * its profiles reference it.
 */
const EXTENSIONS_NEW_IN_1_2_0 = new Set([
  OrganizationPeriodExtension.canonicalUrl,
  `${PLAN_NET_SD}practitioner-period`,
]);

/** Plan type codes added to InsurancePlanTypeCS in 1.2.0. */
const PLAN_TYPE_CODES_NEW_IN_1_2_0 = new Set(['catastrophic', 'catastrophicplan']);

export interface Rule {
  /** Why the rule exists, quoted in the README and in the tests. */
  why: string;
  /** Returns the resource unchanged when the rule does not apply. */
  apply: (r: DirectoryResource) => DirectoryResource;
}

export const RULES: Rule[] = [
  /*
   * Cardinality: 1.2.0 slices category and allows more than one.
   *
   *   HealthcareService/DemoTelehealthBehavioral
   *   stored (1.2.0):  "category": [
   *                      { "coding": [{ "system": ".../HealthcareServiceCategoryCS", "code": "behav" }] },
   *                      { "coding": [{ "system": ".../service-category", "code": "8" }] } ]
   *   1.0.0 client:    "category": [
   *                      { "coding": [{ "system": ".../HealthcareServiceCategoryCS", "code": "behav" }] } ]
   *
   * The Plan-Net category is the one kept: it is what the 1.0.0 binding
   * (HealthcareServiceCategoryVS) expects.
   */
  {
    why: 'HealthcareService.category is 1..* in 1.2.0 but 1..1 in 1.0.0: keep the Plan-Net category',
    apply: (r) => {
      if (!isHealthcareService(r) || (r.category?.length ?? 0) <= 1) return r;
      const categories = r.category!;
      const planNet = categories.find((c) => c.coding?.some((x) => x.system === CATEGORY_CS));
      return { ...r, category: [planNet ?? categories[0]!] };
    },
  },

  /*
   * Cardinality, on one profile only: plannet-Network limits address to one
   * in 1.0.0. plannet-Organization never did, so the rule checks the profile,
   * not just the resource type.
   *
   *   Organization/DemoAcmeRegionalNet  (meta.profile = plannet-Network)
   *   stored (1.2.0):  "address": [ { "city": "Hartford", ... }, { "city": "New Haven", ... } ]
   *   1.0.0 client:    "address": [ { "city": "Hartford", ... } ]
   */
  {
    why: 'Network Organization.address is 0..* in 1.2.0 but 0..1 in 1.0.0: keep the first',
    apply: (r) =>
      isOrganization(r) && hasProfile(r, PlanNet_1_2_0.PlannetNetworkProfile.canonicalUrl) && (r.address?.length ?? 0) > 1
        ? { ...r, address: r.address!.slice(0, 1) }
        : r,
  },

  /*
   * Slice cardinality: the NPI slice of identifier (system = us-npi) went from
   * 0..1 to 0..*. Other identifiers are a different slice and are kept.
   *
   *   stored (1.2.0):  "identifier": [ { "system": ".../us-npi", "value": "1" },
   *                                    { "system": "urn:license", "value": "L" },
   *                                    { "system": ".../us-npi", "value": "2" } ]
   *   1.0.0 client:    "identifier": [ { "system": ".../us-npi", "value": "1" },
   *                                    { "system": "urn:license", "value": "L" } ]
   *
   * (No demo resource has two NPIs; the unit tests cover this rule.)
   */
  {
    why: 'The NPI identifier slice is 0..* in 1.2.0 but 0..1 in 1.0.0: keep the first NPI',
    apply: (r) => {
      if (!(isOrganization(r) || isPractitioner(r))) return r;
      if ((r.identifier ?? []).filter((i) => i.system === NPI).length <= 1) return r;
      let seenNpi = false;
      const identifier = r.identifier!.filter((i) => {
        if (i.system !== NPI) return true;
        if (seenNpi) return false;
        seenNpi = true;
        return true;
      });
      return { ...r, identifier };
    },
  },

  /*
   * New extensions: 1.2.0 records when a practitioner or organization is
   * active in the directory. 1.0.0 has no definition for these extensions, so
   * they are removed (and `extension` itself, if nothing else is left).
   *
   *   Practitioner/DemoNewCounselor
   *   stored (1.2.0):  "extension": [ { "url": ".../StructureDefinition/practitioner-period",
   *                                     "valuePeriod": { "start": "2026-06-01" } } ]
   *   1.0.0 client:    no "extension" element
   *
   *   Organization/DemoAcmeRegionalNet: same for
   *   http://hl7.org/fhir/StructureDefinition/organization-period
   *
   * InsurancePlan.period and OrganizationAffiliation.period are also "new" in
   * 1.2.0 (must-support), but they are base FHIR elements, valid in 1.0.0 too.
   * They are kept.
   */
  {
    why: 'practitioner-period and organization-period extensions are new in 1.2.0: drop them',
    apply: (r) => {
      if (!r.extension?.some((e) => EXTENSIONS_NEW_IN_1_2_0.has(e.url))) return r;
      const extension = r.extension.filter((e) => !EXTENSIONS_NEW_IN_1_2_0.has(e.url));
      const { extension: _, ...rest } = r;
      return (extension.length ? { ...rest, extension } : rest) as DirectoryResource;
    },
  },

  /*
   * New codes: 1.2.0 added `catastrophic` and `catastrophicplan` to
   * InsurancePlanTypeCS. In 1.0.0 that code system has no such codes. The
   * coding is removed and its display becomes CodeableConcept.text, so a
   * 1.0.0 client still sees what the plan is.
   *
   *   InsurancePlan/DemoAcmeCatastrophic
   *   stored (1.2.0):  "plan": [ { "type": { "coding": [ { "system": ".../InsurancePlanTypeCS",
   *                                                        "code": "catastrophic",
   *                                                        "display": "Catastrophic-QHP" } ] } } ]
   *   1.0.0 client:    "plan": [ { "type": { "text": "Catastrophic-QHP" } } ]
   */
  {
    why: 'InsurancePlanTypeCS gained catastrophic plan types in 1.2.0: keep them as text only',
    apply: (r) => {
      if (!isInsurancePlan(r) || !r.plan?.some((p) => p.type?.coding?.some(isNewPlanType))) return r;
      return {
        ...r,
        plan: r.plan.map((p) => {
          if (!p.type?.coding?.some(isNewPlanType)) return p;
          const coding = p.type.coding.filter((c) => !isNewPlanType(c));
          const text = p.type.text ?? p.type.coding.find(isNewPlanType)?.display ?? 'Catastrophic';
          const type: CodeableConcept = coding.length ? { coding, text } : { text };
          return { ...p, type };
        }),
      };
    },
  },
];

/**
 * All rules, then the profile stamp. Every rule returns its input unchanged
 * when it does not apply, so the order only matters for readability.
 *
 *   stored:        "meta": { "profile": [".../plannet-Practitioner"] }
 *   1.0.0 client:  "meta": { "profile": [".../plannet-Practitioner|1.0.0"] }
 *
 * The stamp is what makes Aidbox validate the response against 1.0.0
 * (validation.ts): both packages use the same profile URLs.
 */
export function downgradeTo_1_0_0(resource: DirectoryResource): DirectoryResource {
  return stampProfiles(RULES.reduce((r, rule) => rule.apply(r), resource), '1.0.0');
}

function isNewPlanType(c: Coding): boolean {
  return c.system === PLAN_TYPE_CS && PLAN_TYPE_CODES_NEW_IN_1_2_0.has(c.code ?? '');
}
