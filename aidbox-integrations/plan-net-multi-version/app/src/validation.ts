/**
 * Validate a response before it leaves the app: one Bundle/$validate call to
 * Aidbox per response, however many resources it holds.
 *
 * Every served resource claims `<profile>|<version>` in meta.profile, so
 * Aidbox validates each entry against the Plan-Net profiles of exactly the
 * version being served: cardinality, bindings, slicing, FHIRPath invariants.
 * Issues come back as `Bundle.entry[<i>].resource.<path>`, which maps each one
 * to the resource it is about.
 *
 * References are not checked. Aidbox would check the STORED target of each
 * reference, which is in 1.2.0 shape, against the target profile of the
 * version being served; for 1.0.0 that fails on every reference. Each
 * referenced resource is validated on its own when it is served.
 */
import type { DirectoryResource, OperationOutcome, OperationOutcomeIssue } from './fhir.ts';

const ENTRY_PATH = /^Bundle\.entry\[(\d+)\]\.resource(?:\.(.*))?$/;

/** Needs BOX_FHIR_VALIDATION_SKIP_REFERENCE=true on Aidbox. */
export const SKIP_REFERENCES = { 'aidbox-validation-skip': 'reference' };

export type PostJson = (path: string, body: unknown, headers?: Record<string, string>) => Promise<Response>;

/**
 * Returns one warning per real problem, phrased for the client. Never throws:
 * if Aidbox cannot validate, the response is served unvalidated and the
 * failure is logged.
 */
export async function validateResponse(
  post: PostJson,
  version: string,
  resources: DirectoryResource[],
): Promise<OperationOutcomeIssue[]> {
  if (!resources.length) return [];

  let outcome: OperationOutcome;
  try {
    const res = await post('/fhir/Bundle/$validate', {
      resourceType: 'Bundle',
      type: 'collection',
      entry: resources.map((resource) => ({ resource })),
    }, SKIP_REFERENCES);
    outcome = (await res.json()) as OperationOutcome;
    if (outcome.resourceType !== 'OperationOutcome') throw new Error(`unexpected ${res.status} response`);
  } catch (err) {
    console.error(`[plan-net ${version}] response validation unavailable:`, err);
    return [];
  }

  const issues: OperationOutcomeIssue[] = [];
  for (const issue of outcome.issue) {
    if (issue.severity !== 'error' && issue.severity !== 'fatal') continue;

    const match = issue.expression?.[0]?.match(ENTRY_PATH);
    const resource = match ? resources[Number(match[1])] : undefined;
    if (!resource) {
      // Not about an entry (e.g. the Bundle itself): log, don't blame a resource.
      console.warn(`[plan-net ${version}] validation: ${issue.expression?.join(', ')}: ${issue.diagnostics}`);
      continue;
    }

    const expression = match![2] ? `${resource.resourceType}.${match![2]}` : resource.resourceType;

    issues.push({
      severity: 'warning',
      code: issue.code,
      expression: [expression],
      diagnostics: `${resource.resourceType}/${resource.id} does not conform to Plan-Net ${version}: ${issue.diagnostics}`,
    });
  }
  return issues;
}
