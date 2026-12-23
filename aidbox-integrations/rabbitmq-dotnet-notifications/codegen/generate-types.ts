import { APIBuilder, prettyReport } from "@atomic-ehr/codegen";

const r4 = (type: string) => `http://hl7.org/fhir/StructureDefinition/${type}`;

// Only the resources the notification service touches; data types are pulled in automatically.
const resources = [
  "Bundle",
  "CareTeam",
  "Communication",
  "EpisodeOfCare",
  "OperationOutcome",
  "Patient",
  "Practitioner",
  "QuestionnaireResponse",
  "Task",
];

const report = await new APIBuilder()
  .throwException()
  .fromPackage("hl7.fhir.r4.core", "4.0.1")
  .csharp({ rootNamespace: "Fhir.Types" })
  .typeSchema({
    treeShake: {
      "hl7.fhir.r4.core": Object.fromEntries(resources.map((type) => [r4(type), {}])),
    },
  })
  .outputTo("../NotificationService/FhirTypes")
  .cleanOutput(true)
  .generate();

console.log(prettyReport(report));
if (!report.success) process.exit(1);
