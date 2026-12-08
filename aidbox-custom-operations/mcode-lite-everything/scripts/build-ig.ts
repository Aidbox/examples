/**
 * Build the mcode-lite IG into dist/ (the ig-dist volume of the build-ig compose service):
 *   dist/package/fhir.mcodelite-0.1.0.tgz    FHIR package with the mcode-lite profiles
 *   dist/package/hl7.fhir.us.mcode-3.0.0.tgz official mCODE 3.0.0 from packages.fhir.org
 *   dist/init-bundle.json                    init-bundle.base.json + IG examples + seed/
 *
 * mcode-lite is not published to a package registry, so it is built from source
 * with SUSHI at a pinned commit, in work/. Each run rebuilds and overwrites dist/.
 */
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = "https://github.com/CodeX-HL7-FHIR-Accelerator/mcode-lite.git";
const COMMIT = "edeee4b0302713cbb5b6f2cb5d3b01c6e1d56b01";

// Aidbox's registry copy of mCODE 3.0.0 declares hl7.fhir.uv.extensions#current, which
// Aidbox cannot resolve; the packages.fhir.org tarball pins 5.1.0-ballot1 instead.
const MCODE_URL = "https://packages.fhir.org/hl7.fhir.us.mcode/3.0.0";
const MCODE_TGZ = "hl7.fhir.us.mcode-3.0.0.tgz";

// US Core 5.0.1 binds birth sex to a VSAC ValueSet pinned to
// v3-AdministrativeGender|2021-12-01, which no package provides, so Aidbox rejects it.
const BIRTH_SEX = "http://hl7.org/fhir/us/core/StructureDefinition/us-core-birthsex";

const PACKAGE_JSON = {
  name: "fhir.mcodelite",
  version: "0.1.0",
  type: "IG",
  canonical: "http://mitre.org/mcodelite",
  fhirVersions: ["4.0.1"],
  // From mcode-lite's sushi-config.yaml, minus hl7.fhir.uv.extensions#current:
  // a "current" build cannot be resolved from the registry, and the profiles
  // only use extensions shipped in R4 core.
  dependencies: {
    "hl7.fhir.r4.core": "4.0.1",
    "hl7.fhir.us.mcode": "3.0.0",
    "hl7.fhir.us.core": "5.0.1",
    "hl7.fhir.uv.genomics-reporting": "2.0.0",
  },
};

const CONFORMANCE_TYPES = ["StructureDefinition", "CapabilityStatement"];

type Resource = { resourceType: string; id: string; extension?: { url: string }[] };

/** Run a shell command (a shell also resolves sushi.cmd on Windows). */
const run = (cmd: string, cwd?: string) => execSync(cmd, { cwd, stdio: "inherit" });

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

/**
 * Shallow-fetch mcode-lite at COMMIT into dir, with setMetaProfile switched to "always":
 * the examples then declare their profile in meta.profile. $mcode-everything selects
 * resources by meta.profile (_profile search), and Aidbox checks the target profiles of
 * references between them against it.
 */
function checkout(dir: string) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  run("git init -q", dir);
  run(`git fetch -q --depth 1 ${REPO} ${COMMIT}`, dir);
  run("git checkout -q FETCH_HEAD", dir);
  const config = join(dir, "sushi-config.yaml");
  writeFileSync(config, readFileSync(config, "utf8").replace("setMetaProfile: inline-only", "setMetaProfile: always"));
}

/** Run SUSHI and return the generated resources. */
function sushi(dir: string): Resource[] {
  run("sushi build .", dir);
  const out = join(dir, "fsh-generated", "resources");
  return readdirSync(out).map((f) => readJson(join(out, f)));
}

/** Write the conformance resources as a FHIR npm package (.tgz rooted at package/). */
function pack(resources: Resource[], buildDir: string, outDir: string): string {
  const pkgDir = join(buildDir, "package");
  rmSync(pkgDir, { recursive: true, force: true });
  mkdirSync(pkgDir, { recursive: true });
  writeFileSync(join(pkgDir, "package.json"), JSON.stringify(PACKAGE_JSON, null, 2));
  for (const r of resources) {
    writeFileSync(join(pkgDir, `${r.resourceType}-${r.id}.json`), JSON.stringify(r, null, 2));
  }
  mkdirSync(outDir, { recursive: true });
  const tgz = `${PACKAGE_JSON.name}-${PACKAGE_JSON.version}.tgz`;
  rmSync(join(outDir, tgz), { force: true });
  run(`tar -czf ${resolve(outDir, tgz)} package`, buildDir);
  return tgz;
}

/** Download the official mCODE 3.0.0 package next to ours. */
async function downloadMcode(outDir: string) {
  const res = await fetch(MCODE_URL);
  if (!res.ok) throw new Error(`GET ${MCODE_URL} failed: ${res.status}`);
  writeFileSync(join(outDir, MCODE_TGZ), Buffer.from(await res.arrayBuffer()));
}

/** Drop the us-core-birthsex extension (see BIRTH_SEX). */
function withoutBirthSex(r: Resource): Resource {
  if (!r.extension) return r;
  const extension = r.extension.filter((e) => e.url !== BIRTH_SEX);
  return { ...r, extension: extension.length ? extension : undefined };
}

/** Init bundle: base config entries, then IG examples and seed/ resources as PUTs. */
function initBundle(examples: Resource[]) {
  const base = readJson("init-bundle.base.json");
  const seed: Resource[] = readdirSync("seed").map((f) => readJson(join("seed", f)));
  const puts = [...examples.map(withoutBirthSex), ...seed].map((resource) => ({
    resource,
    request: { method: "PUT", url: `${resource.resourceType}/${resource.id}` },
  }));
  return { ...base, entry: [...base.entry, ...puts] };
}

async function main() {
  const srcDir = join("work", "mcode-lite-src");
  const buildDir = join("work", "build");
  checkout(srcDir);
  const resources = sushi(srcDir);

  const conformance = resources.filter((r) => CONFORMANCE_TYPES.includes(r.resourceType));
  // Example instances become seed data; the example Bundle is the expected shape, not data.
  const examples = resources.filter(
    (r) => !CONFORMANCE_TYPES.includes(r.resourceType) && !["ImplementationGuide", "Bundle"].includes(r.resourceType),
  );

  const tgz = pack(conformance, buildDir, join("dist", "package"));
  await downloadMcode(join("dist", "package"));
  writeFileSync(join("dist", "init-bundle.json"), JSON.stringify(initBundle(examples), null, 2));

  console.log(`Built dist/package/${tgz} (${conformance.length} conformance resources)`);
  console.log(`Downloaded dist/package/${MCODE_TGZ}`);
  console.log(`Built dist/init-bundle.json (${examples.length} IG examples as seed data)`);
}

await main();
