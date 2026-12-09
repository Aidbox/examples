/**
 * Aidbox App endpoint: Aidbox forwards GET /fhir/Patient/{id}/$mcode-everything
 * here as an http-rpc call (POST /aidbox) and returns our response to the client.
 */
import { createServer, type ServerResponse } from "node:http";
import { json } from "node:stream/consumers";
import { mcodeEverything, PatientNotFound } from "./mcode-everything.ts";

const PORT = Number(process.env.PORT ?? 3000);
const PUBLIC_URL = process.env.AIDBOX_PUBLIC_URL!;
const APP_AUTH = "Basic " + Buffer.from(`${process.env.APP_ID}:${process.env.APP_SECRET}`).toString("base64");

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/fhir+json" });
  res.end(JSON.stringify(body));
}

const outcome = (code: string, text: string) => ({
  resourceType: "OperationOutcome",
  issue: [{ severity: "error", code, diagnostics: text }],
});

const FHIR_DATE = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;

/** A FHIR date (YYYY, YYYY-MM or YYYY-MM-DD) whose day exists in the calendar. */
function isDate(value: string): boolean {
  if (!FHIR_DATE.test(value)) return false;
  if (value.length < 10) return true;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Handle one Aidbox http-rpc operation call. */
async function handleOperation(call: any, res: ServerResponse) {
  if (call.operation?.id !== "mcode-everything") {
    return send(res, 404, outcome("not-supported", `Unknown operation ${call.operation?.id}`));
  }
  const patientId = call.request["route-params"].id;
  const { start, end } = call.request.params ?? {};
  for (const [name, value] of Object.entries({ start, end })) {
    if (value !== undefined && !isDate(value)) {
      return send(res, 400, outcome("invalid", `Parameter '${name}' must be a date (YYYY, YYYY-MM or YYYY-MM-DD)`));
    }
  }
  try {
    send(res, 200, await mcodeEverything(patientId, { start, end }, PUBLIC_URL));
  } catch (error) {
    if (error instanceof PatientNotFound) return send(res, 404, outcome("not-found", error.message));
    console.error(error);
    send(res, 500, outcome("exception", String(error)));
  }
}

createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") return send(res, 200, { status: "ok" });
  if (req.method !== "POST" || req.url !== "/aidbox") return send(res, 404, outcome("not-found", "Not found"));
  if (req.headers.authorization !== APP_AUTH) return send(res, 401, outcome("security", "Unauthorized"));
  await handleOperation(await json(req), res);
}).listen(PORT, () => console.log(`mcode-app listening on :${PORT}`));
