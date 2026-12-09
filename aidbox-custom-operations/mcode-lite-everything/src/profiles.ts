/** mcode-lite profiles that decide which patient resources go into the bundle. */
const SD = "http://mitre.org/mcodelite/StructureDefinition";

export const BUNDLE_PROFILE = `${SD}/mcode-patient-bundle`;

/** Resource type -> mcode-lite profiles; a resource is kept if it validates against any of them. */
export const PROFILES: Record<string, string[]> = {
  Condition: [`${SD}/mcode-fh-cancer-condition`],
  Observation: [
    `${SD}/mcode-fh-cancer-disease-status`,
    `${SD}/mcode-fh-tumor-marker-test`,
    `${SD}/cancer-staging-tnm-primary-tumor-category`,
    `${SD}/cancer-staging-tnm-regional-node-category`,
    `${SD}/cancer-staging-tnm-distant-metastasis-category`,
    `${SD}/mcode-fh-history-of-metastatic-cancer`,
  ],
};
