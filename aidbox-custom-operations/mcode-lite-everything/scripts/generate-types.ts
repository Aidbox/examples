/** Generate the FHIR R4 types used by src/ into src/fhir-types (committed). */
import { APIBuilder, prettyReport } from "@atomic-ehr/codegen";

const R4 = "http://hl7.org/fhir/StructureDefinition";

const report = await new APIBuilder()
  .throwException()
  .fromPackage("hl7.fhir.r4.core", "4.0.1")
  .typescript({ withDebugComment: false, generateProfile: false, openResourceTypeSet: false })
  .typeSchema({
    treeShake: {
      "hl7.fhir.r4.core": Object.fromEntries(
        ["Bundle", "Condition", "Observation", "OperationOutcome", "Patient"].map((t) => [`${R4}/${t}`, {}]),
      ),
    },
  })
  .outputTo("./src/fhir-types")
  .cleanOutput(true)
  .generate();

console.log(prettyReport(report));
if (!report.success) process.exit(1);
