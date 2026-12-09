/**
 * FHIR R4 types the SDK does not ship. The SDK's Resource only lists the resource types
 * it exports, so AnyResource opens resourceType; Condition and Observation are only
 * passed through, so they carry no fields of their own.
 */
import type { Bundle, Resource } from "@health-samurai/aidbox-client";

export type AnyResource = Omit<Resource, "resourceType"> & { resourceType: string };

export type Condition = AnyResource & { resourceType: "Condition" };

export type Observation = AnyResource & { resourceType: "Observation" };

/** A Bundle whose entries may hold any resource type. */
export type AnyBundle<T extends AnyResource = AnyResource> = Omit<Bundle, "entry"> & {
  entry?: { fullUrl?: string; resource?: T }[];
};
