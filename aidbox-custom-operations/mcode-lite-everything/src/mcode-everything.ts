/**
 * Assemble the mCODE Patient Bundle for $mcode-everything:
 * the Patient, its Conditions and Observations that validate against an mcode-lite profile
 * (Observations within start/end, by the `date` search parameter), and the resources those reference.
 */
import { batchGet, conformsToAny, read } from "./aidbox.ts";
import type { Patient } from "@health-samurai/aidbox-client";
import type { AnyBundle, AnyResource, Condition, Observation } from "./fhir.ts";
import { BUNDLE_PROFILE, PROFILES } from "./profiles.ts";

export class PatientNotFound extends Error {}

export type DateRange = { start?: string; end?: string };

type McodeResource = Condition | Observation;

/**
 * Resource types that define the FHIR R4 `date` search parameter (clinical-date).
 * Condition is not among its bases, so Conditions are not filtered by date.
 */
const CLINICAL_DATE_TYPES = new Set(["Observation"]);

/**
 * Search queries for one resource type. With a date range, a type that has clinical-date
 * is searched by `date`; a second query keeps the resources that have no date at all.
 */
function queries(type: string, patientId: string, { start, end }: DateRange): string[] {
  const base = `${type}?patient=${patientId}&_count=1000`;
  if (!(start || end) || !CLINICAL_DATE_TYPES.has(type)) return [base];
  const range = (start ? `&date=ge${start}` : "") + (end ? `&date=le${end}` : "");
  return [base + range, `${base}&date:missing=true`];
}

/** All "Type/id" references found anywhere in the resources. */
export function references(resources: AnyResource[]): string[] {
  const refs = new Set<string>();
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node && typeof node === "object") {
      const ref = (node as { reference?: unknown }).reference;
      if (typeof ref === "string" && /^[A-Z][A-Za-z]+\/[^/]+$/.test(ref)) refs.add(ref);
      Object.values(node).forEach(walk);
    }
  };
  walk(resources);
  return [...refs];
}

/** The patient's resources of one type, within the date range. */
async function search(type: string, patientId: string, range: DateRange): Promise<McodeResource[]> {
  const urls = queries(type, patientId, range);
  const bundles = await batchGet(urls);
  return bundles.flatMap((bundle, i) => {
    if (!bundle) throw new Error(`search failed: ${urls[i]}`);
    return (bundle as AnyBundle<McodeResource>).entry?.flatMap((e) => e.resource ?? []) ?? [];
  });
}

/**
 * The patient's resources that conform to an mcode-lite profile. Every candidate is validated
 * against the profiles of its type; meta.profile is not consulted.
 */
async function searchMcode(patientId: string, range: DateRange): Promise<McodeResource[]> {
  const perType = await Promise.all(
    Object.entries(PROFILES).map(async ([type, profiles]) => {
      const candidates = await search(type, patientId, range);
      const conforms = await conformsToAny(candidates, profiles);
      return candidates.filter((_, i) => conforms[i]);
    }),
  );
  return perType.flat();
}

/** Referenced resources not already in the bundle (one level deep). */
async function readReferenced(included: AnyResource[]): Promise<AnyResource[]> {
  const have = new Set(included.map((r) => `${r.resourceType}/${r.id}`));
  const missing = references(included).filter((ref) => !have.has(ref));
  if (missing.length === 0) return [];
  const found = await batchGet(missing);
  return found.filter((r): r is AnyResource => r !== undefined);
}

export async function mcodeEverything(patientId: string, range: DateRange, fullUrlBase: string): Promise<AnyBundle> {
  const patient = await read<Patient>("Patient", patientId);
  if (!patient) throw new PatientNotFound(`Patient/${patientId} not found`);

  const mcode = await searchMcode(patientId, range);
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
