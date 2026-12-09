/** Aidbox FHIR client (@health-samurai/aidbox-client), authenticated as the app's Client. */
import { AidboxClient, BasicAuthProvider, type Bundle } from "@health-samurai/aidbox-client";
import type { AnyResource } from "./fhir.ts";

const BASE_URL = process.env.AIDBOX_URL!;

const aidbox = new AidboxClient(
  BASE_URL,
  // @ts-expect-error Bun's fetch type has extra properties not in the SDK's AuthProvider interface
  new BasicAuthProvider(BASE_URL, process.env.AIDBOX_CLIENT_ID!, process.env.AIDBOX_CLIENT_SECRET!),
);

/** Read one resource; undefined when it does not exist. */
export async function read<T extends AnyResource>(type: T["resourceType"], id: string): Promise<T | undefined> {
  const result = await aidbox.read<T>({ type, id });
  if (result.isOk()) return result.value.resource;
  const { response, resource } = result.value;
  if (response.status === 404 || response.status === 410) return undefined;
  throw new Error(`GET ${type}/${id} failed: ${response.status} ${JSON.stringify(resource)}`);
}

type BatchEntry = { request: { method: "GET" | "POST"; url: string }; resource?: AnyResource };

/** Run requests in one batch Bundle; returns each entry's resource (undefined if not 2xx). */
async function batch(entry: BatchEntry[]): Promise<(AnyResource | undefined)[]> {
  if (entry.length === 0) return [];
  const result = await aidbox.batch({
    format: "application/fhir+json",
    bundle: { resourceType: "Bundle", type: "batch", entry } as Bundle & { type: "batch" },
  });
  if (result.isErr()) throw new Error(`batch failed: ${JSON.stringify(result.value.resource)}`);
  const response = result.value.resource as Bundle;
  return (response.entry ?? []).map((e) => (e.response?.status.startsWith("2") ? e.resource : undefined));
}

/** Run GET requests in one batch. */
export function batchGet(urls: string[]): Promise<(AnyResource | undefined)[]> {
  return batch(urls.map((url) => ({ request: { method: "GET", url } })));
}

type Outcome = AnyResource & { issue?: { severity: string }[] };

/**
 * Validate each resource against each profile ($validate, one batch).
 * Returns, per resource, whether it conforms to at least one of the profiles.
 */
export async function conformsToAny(resources: AnyResource[], profiles: string[]): Promise<boolean[]> {
  const outcomes = (await batch(
    resources.flatMap((resource) =>
      profiles.map((profile) => ({
        request: { method: "POST" as const, url: `${resource.resourceType}/$validate?profile=${encodeURIComponent(profile)}` },
        resource,
      })),
    ),
  )) as (Outcome | undefined)[];
  return resources.map((_, i) =>
    outcomes.slice(i * profiles.length, (i + 1) * profiles.length).some((outcome, j) => {
      if (!outcome) throw new Error(`$validate failed: ${resources[i]!.resourceType}/${resources[i]!.id} against ${profiles[j]}`);
      return !outcome.issue?.some((issue) => issue.severity === "error" || issue.severity === "fatal");
    }),
  );
}
