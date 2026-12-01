/**
 * Generate FHIR R4 + Plan-Net profile types from Plan-Net 1.2.0, the version
 * Aidbox stores.
 *
 *   bun run generate-types
 *
 * The Plan-Net StructureDefinitions are loaded as local files with only the
 * dependencies their profiles build on (R4 core + the US Core version they
 * derive from). Loading the whole 1.2.0 package also pulls in three aliased
 * US Core copies and Da Vinci HRex, and codegen fails resolving references
 * between those.
 */
import { APIBuilder, prettyReport } from '@atomic-ehr/codegen';
import { mkdir, readdir, rm } from 'node:fs/promises';

const PLAN_NET = 'hl7.fhir.us.davinci-pdex-plan-net';
const R4 = 'http://hl7.org/fhir/StructureDefinition/';
const PLAN_NET_SD = 'http://hl7.org/fhir/us/davinci-pdex-plan-net/StructureDefinition/';

const VERSIONS = [{ version: '1.2.0', usCore: '7.0.0' }];

const PROFILES = [
  'plannet-Endpoint',
  'plannet-HealthcareService',
  'plannet-InsurancePlan',
  'plannet-Location',
  'plannet-Network',
  'plannet-Organization',
  'plannet-OrganizationAffiliation',
  'plannet-Practitioner',
  'plannet-PractitionerRole',
];

for (const { version, usCore } of VERSIONS) {
  const sdDir = await downloadStructureDefinitions(version);
  const deps = [
    { name: 'hl7.fhir.r4.core', version: '4.0.1' },
    { name: 'hl7.fhir.us.core', version: usCore },
  ];

  const builder = new APIBuilder().throwException();
  for (const d of deps) builder.fromPackage(d.name, d.version);
  const report = await builder
    .localStructureDefinitions({ package: { name: PLAN_NET, version }, path: sdDir, dependencies: deps })
    .typescript({ withDebugComment: false, generateProfile: true, openResourceTypeSet: false })
    .typeSchema({
      treeShake: {
        'hl7.fhir.r4.core': Object.fromEntries(['Bundle', 'OperationOutcome', 'CapabilityStatement'].map((t) => [R4 + t, {}])),
        [PLAN_NET]: Object.fromEntries(PROFILES.map((p) => [PLAN_NET_SD + p, {}])),
      },
    })
    .outputTo(`./src/fhir-types/plan-net-${version}`)
    .cleanOutput(true)
    .generate();

  console.log(`\n== Plan-Net ${version}\n${prettyReport(report)}`);
  if (!report.success) process.exit(1);
  // The IR report is a debugging aid, not part of the types.
  await rm(`./src/fhir-types/plan-net-${version}/README.md`, { force: true });
}

/** Fetch the package from the FHIR registry and keep only its StructureDefinitions. */
async function downloadStructureDefinitions(version: string): Promise<string> {
  const dir = `.codegen-cache/plan-net-sd-${version}`;
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  const tgz = await fetch(`https://packages.fhir.org/${PLAN_NET}/${version}`);
  if (!tgz.ok) throw new Error(`Download of ${PLAN_NET}@${version} failed: ${tgz.status}`);
  const archive = `${dir}.tgz`;
  await Bun.write(archive, tgz);
  await Bun.$`tar -xzf ${archive} -C ${dir} --strip-components=1 --include='package/StructureDefinition-*.json'`.quiet();
  await rm(archive);

  if (!(await readdir(dir)).length) throw new Error(`No StructureDefinitions in ${PLAN_NET}@${version}`);
  return dir;
}
