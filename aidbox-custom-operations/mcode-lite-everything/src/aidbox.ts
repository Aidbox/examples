/** Aidbox FHIR client (@health-samurai/aidbox-client), authenticated as the app's Client. */
import { AidboxClient, BasicAuthProvider } from "@health-samurai/aidbox-client";
import type { Bundle, OperationOutcome, Resource } from "./fhir-types/hl7-fhir-r4-core/index.ts";

const BASE_URL = process.env.AIDBOX_URL!;

const aidbox = new AidboxClient<Bundle, OperationOutcome>(
  BASE_URL,
  // @ts-expect-error Bun's fetch type has extra properties not in the SDK's AuthProvider interface
  new BasicAuthProvider(BASE_URL, process.env.AIDBOX_CLIENT_ID!, process.env.AIDBOX_CLIENT_SECRET!),
);

/** Read one resource; undefined when it does not exist. */
export async function read<T extends Resource>(type: T["resourceType"], id: string): Promise<T | undefined> {
  const result = await aidbox.read<T>({ type, id });
  if (result.isOk()) return result.value.resource;
  const { response, resource } = result.value;
  if (response.status === 404 || response.status === 410) return undefined;
  throw new Error(`GET ${type}/${id} failed: ${response.status} ${JSON.stringify(resource)}`);
}

/** Run GET requests in one batch Bundle; returns each entry's resource (undefined if not 2xx). */
export async function batchGet(urls: string[]): Promise<(Resource | undefined)[]> {
  const result = await aidbox.batch({
    format: "application/fhir+json",
    bundle: {
      resourceType: "Bundle",
      type: "batch",
      entry: urls.map((url) => ({ request: { method: "GET", url } })),
    },
  });
  if (result.isErr()) throw new Error(`batch failed: ${JSON.stringify(result.value.resource)}`);
  const response = result.value.resource as Bundle;
  return (response.entry ?? []).map((e) => (e.response?.status.startsWith("2") ? e.resource : undefined));
}
