/** Minimal Aidbox FHIR client: Basic auth as the app's Client, native fetch. */
export type Resource = { resourceType: string; id: string; [key: string]: any };

const BASE = `${process.env.AIDBOX_URL}/fhir`;
const AUTH =
  "Basic " +
  Buffer.from(`${process.env.AIDBOX_CLIENT_ID}:${process.env.AIDBOX_CLIENT_SECRET}`).toString("base64");

async function request(path: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const res = await fetch(`${BASE}/${path}`, {
    ...init,
    headers: { authorization: AUTH, "content-type": "application/fhir+json", accept: "application/fhir+json" },
  });
  return { status: res.status, body: await res.json() };
}

/** Read one resource; undefined when it does not exist. */
export async function read(type: string, id: string): Promise<Resource | undefined> {
  const { status, body } = await request(`${type}/${id}`);
  if (status === 404 || status === 410) return undefined;
  if (status !== 200) throw new Error(`GET ${type}/${id} failed: ${status} ${JSON.stringify(body)}`);
  return body;
}

/** Run GET requests in one batch Bundle; returns each entry's resource (undefined if not 2xx). */
export async function batchGet(urls: string[]): Promise<(Resource | undefined)[]> {
  const { status, body } = await request("", {
    method: "POST",
    body: JSON.stringify({
      resourceType: "Bundle",
      type: "batch",
      entry: urls.map((url) => ({ request: { method: "GET", url } })),
    }),
  });
  if (status !== 200) throw new Error(`batch failed: ${status} ${JSON.stringify(body)}`);
  return body.entry.map((e: any) => (e.response?.status?.startsWith("2") ? e.resource : undefined));
}

/** True when Aidbox $validate reports no error-level issue for resource against profile. */
export async function conformsTo(resource: Resource, profile: string): Promise<boolean> {
  const { body } = await request(`${resource.resourceType}/$validate?profile=${encodeURIComponent(profile)}`, {
    method: "POST",
    body: JSON.stringify(resource),
  });
  return !(body.issue ?? []).some((i: any) => i.severity === "error" || i.severity === "fatal");
}
