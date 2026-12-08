/**
 * FHIR R4 types the SDK does not ship. The SDK's Resource only lists the resource types
 * it exports, so AnyResource opens resourceType; Condition and Observation carry just
 * the fields this app reads.
 */
import type { Bundle, Period, Reference, Resource } from "@health-samurai/aidbox-client";

export type AnyResource = Omit<Resource, "resourceType"> & { resourceType: string };

type Clinical = AnyResource & {
  subject?: Reference;
  extension?: { url: string; valueDateTime?: string }[];
};

export type Condition = Clinical & {
  resourceType: "Condition";
  onsetDateTime?: string;
  onsetPeriod?: Period;
  recordedDate?: string;
};

export type Observation = Clinical & {
  resourceType: "Observation";
  effectiveDateTime?: string;
  effectivePeriod?: Period;
  effectiveInstant?: string;
  issued?: string;
};

/** A Bundle whose entries may hold any resource type. */
export type AnyBundle<T extends AnyResource = AnyResource> = Omit<Bundle, "entry"> & {
  entry?: { fullUrl?: string; resource?: T }[];
};
