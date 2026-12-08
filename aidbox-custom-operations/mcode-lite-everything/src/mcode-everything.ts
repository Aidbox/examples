/**
 * Assemble the mCODE Patient Bundle for $mcode-everything:
 * the Patient, its Conditions and Observations with an mcode-lite profile in meta.profile
 * (within start/end), and the resources those reference.
 */
import { batchGet, read, type Resource } from "./aidbox.ts";
import { BUNDLE_PROFILE, PROFILES } from "./profiles.ts";

export class PatientNotFound extends Error {}

export type DateRange = { start?: string; end?: string };

const ASSERTED_DATE = "http://hl7.org/fhir/StructureDefinition/condition-assertedDate";

/** The resource's clinical date (YYYY-MM-DD...), or undefined when it has none. */
export function clinicalDate(r: Resource): string | undefined {
  if (r.resourceType === "Observation") {
    return r.effectiveDateTime ?? r.effectivePeriod?.start ?? r.effectiveInstant ?? r.issued;
  }
  return (
    r.onsetDateTime ??
    r.onsetPeriod?.start ??
    r.recordedDate ??
    r.extension?.find((e: any) => e.url === ASSERTED_DATE)?.valueDateTime
  );
}

/** Inclusive date filter on the day part. Resources without a clinical date are kept. */
export function inRange(r: Resource, { start, end }: DateRange): boolean {
  const date = clinicalDate(r)?.slice(0, 10);
  if (!date) return true;
  return (!start || date >= start) && (!end || date <= end);
}

/** All "Type/id" references found anywhere in the resources. */
export function references(resources: Resource[]): string[] {
  const refs = new Set<string>();
  const walk = (node: any) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node && typeof node === "object") {
      if (typeof node.reference === "string" && /^[A-Z][A-Za-z]+\/[^/]+$/.test(node.reference)) {
        refs.add(node.reference);
      }
      Object.values(node).forEach(walk);
    }
  };
  walk(resources);
  return [...refs];
}

/**
 * The patient's resources that claim an mcode-lite profile in meta.profile.
 * Aidbox validates meta.profile on write, so a stored claim means conformance.
 */
async function searchMcode(patientId: string): Promise<Resource[]> {
  const bundles = await batchGet(
    Object.entries(PROFILES).map(
      ([type, profiles]) =>
        `${type}?patient=${patientId}&_profile=${profiles.map(encodeURIComponent).join(",")}&_count=1000`,
    ),
  );
  return bundles.flatMap((b) => b?.entry?.map((e: any) => e.resource) ?? []);
}

/** Referenced resources not already in the bundle (one level deep). */
async function readReferenced(included: Resource[]): Promise<Resource[]> {
  const have = new Set(included.map((r) => `${r.resourceType}/${r.id}`));
  const missing = references(included).filter((ref) => !have.has(ref));
  if (missing.length === 0) return [];
  const found = await batchGet(missing);
  return found.filter((r): r is Resource => r !== undefined);
}

export async function mcodeEverything(patientId: string, range: DateRange, fullUrlBase: string) {
  const patient = await read("Patient", patientId);
  if (!patient) throw new PatientNotFound(`Patient/${patientId} not found`);

  const mcode = (await searchMcode(patientId)).filter((r) => inRange(r, range));
  const referenced = await readReferenced([patient, ...mcode]);

  return {
    resourceType: "Bundle",
    meta: { profile: [BUNDLE_PROFILE] },
    type: "collection",
    timestamp: new Date().toISOString(),
    entry: [patient, ...mcode, ...referenced].map((resource) => ({
      fullUrl: `${fullUrlBase}/fhir/${resource.resourceType}/${resource.id}`,
      resource,
    })),
  };
}
