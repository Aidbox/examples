---
features: [mCODE, mcode-lite, Custom operations, Aidbox App, FHIR IG, FHIR package, SUSHI, Profile validation]
languages: [TypeScript]
---
# mCODE `$mcode-everything` on Aidbox (mcode-lite IG)

A TypeScript implementation of the mCODE [`$mcode-everything`](https://hl7.org/fhir/us/mcode/OperationDefinition-mcode-patient-everything.html) operation (`mcode-patient-everything`) as an external [Aidbox App](https://www.health-samurai.io/docs/aidbox/developer-experience/apps). It returns an mCODE Patient Bundle with a patient's resources that conform to the profiles of [mcode-lite](https://github.com/CodeX-HL7-FHIR-Accelerator/mcode-lite), a distilled mCODE for federal health initiatives (CMS EOM).

Like IPS `$summary`, the operation is loosely defined ("all of that patient's resources that conform to mCODE Profiles"). Keeping the logic in an external app makes it easy to change. The assembly (patient, profiled resources, their references) follows the [IPS Chile `$summary`](../ips-ig-cl/) example.

## Architecture

```mermaid
sequenceDiagram
    actor C as Client
    participant A as Aidbox
    participant S as mcode-app (Bun)
    C->>A: GET /fhir/Patient/{id}/$mcode-everything?start=&end=
    A->>S: http-rpc (App operation)
    S->>A: GET Patient/{id}
    S->>A: batch: Condition?patient=, Observation?patient=&date=
    S->>A: batch: $validate each resource against each mcode-lite profile
    S->>A: batch: GET referenced resources
    S-->>A: Bundle (collection, mcode-patient-bundle)
    A-->>C: Bundle
```

## Prerequisites

Docker with Docker Compose (Aidbox needs about 4 GB of RAM). Everything else runs in containers.

## Quick start

```bash
docker compose up --build
```

The `build-ig` service builds the IG first (see "IG build"), then Aidbox starts.

**Activate Aidbox.** Open [localhost:8080](http://localhost:8080) and click *Continue with Aidbox account*, then log in with your [aidbox.app](https://aidbox.app) account (free to create). Until you do, Aidbox answers every API call with a `302` redirect to the activation page.

The init bundle installs the IG and seeds the mcode-lite example patient, Jane Anyperson.

## Call the operation

```bash
curl -u root:secret 'http://localhost:8080/fhir/Patient/cancer-patient-jane-anyperson/$mcode-everything'
curl -u root:secret 'http://localhost:8080/fhir/Patient/cancer-patient-jane-anyperson/$mcode-everything?start=2019-01-01&end=2019-12-31'
```

`start` and `end` are optional dates (inclusive; `YYYY`, `YYYY-MM` or `YYYY-MM-DD`). A malformed date: `400`. Unknown patient: `404`. Both come with an `OperationOutcome`.

Check the result against the mcode-lite bundle profile:

```bash
curl -s -u root:secret 'http://localhost:8080/fhir/Patient/cancer-patient-jane-anyperson/$mcode-everything' > bundle.json
curl -u root:secret -H 'content-type: application/fhir+json' --data-binary @bundle.json \
  'http://localhost:8080/fhir/Bundle/$validate?profile=http://mitre.org/mcodelite/StructureDefinition/mcode-patient-bundle'
```

## What goes into the bundle

1. The **Patient** (always, first entry).
2. The patient's **Condition** and **Observation** resources (the two slices of mcode-lite's bundle profile) that:
   - validate against an mcode-lite profile of their type ([`src/profiles.ts`](src/profiles.ts)): cancer condition, disease status, tumor marker, TNM T/N/M category, history of metastatic cancer. The app searches all of the patient's Conditions and Observations, then sends each one to `$validate?profile=` for each profile, in one batch. A resource is included if at least one validation has no errors. **`meta.profile` is not consulted**: a conforming resource is included whether or not it declares the profile.
   - fall within `start`/`end`. Observations are searched with the FHIR R4 [`date`](https://hl7.org/fhir/R4/searchparameter-registry.html#clinical-date) search parameter (clinical-date, `Observation.effective[x]`): `date=ge{start}&date=le{end}`. A second query, `date:missing=true`, keeps **Observations without an effective date**. clinical-date is not defined for Condition, so **Conditions are not filtered by date**.
3. **Referenced resources** of the above (one level deep, any `reference`), so the bundle has no dangling references. They are added regardless of the date range.

For the seed data this returns Jane, her breast cancer Condition, six mCODE Observations, and the TNM stage group and practitioner the Condition references. Her body-weight Observation (`seed/`) conforms to no mcode-lite profile and is left out.

## IG build

mcode-lite is not published to a package registry. The one-shot `build-ig` compose service ([`Dockerfile.build-ig`](Dockerfile.build-ig): Node 24, git, SUSHI) runs [`scripts/build-ig.ts`](scripts/build-ig.ts), which builds it from source, pinned to commit [`edeee4b`](https://github.com/CodeX-HL7-FHIR-Accelerator/mcode-lite/tree/edeee4b0302713cbb5b6f2cb5d3b01c6e1d56b01). The output goes to the `ig-dist` volume, which Aidbox mounts read-only at `/srv/ig`. Every `docker compose up` rebuilds it.

| Output | Content |
|---|---|
| `package/fhir.mcodelite-0.1.0.tgz` | mcode-lite profiles and CapabilityStatement as a FHIR package |
| `package/hl7.fhir.us.mcode-3.0.0.tgz` | official mCODE 3.0.0 from packages.fhir.org |
| `init-bundle.json` | [`init-bundle.base.json`](init-bundle.base.json) (packages, Client, AccessPolicy, App) + IG examples + [`seed/`](seed/) |

Aidbox installs both packages from `file://` through `$fhir-package-install`. Deviations from the IG source, each forced by Aidbox:

- **Dependencies**: `hl7.fhir.uv.extensions#current` is dropped (a `current` build cannot be resolved). mCODE 3.0.0 is installed from the packages.fhir.org tarball, because Aidbox's registry copy declares `hl7.fhir.uv.extensions#current` too; the official one pins `5.1.0-ballot1`.
- **`setMetaProfile: always`**: examples declare their profile in `meta.profile`. The operation does not select by `meta.profile`, but Aidbox checks a reference's target profile against the referenced resource's `meta.profile`. So a resource that is the target of a profiled reference needs `meta.profile`, in your own data too. Example: a disease status Observation whose `focus` is a Condition without `meta.profile` fails validation and is left out.
- **No birth sex on the seeded Patient**: US Core 5.0.1 binds `us-core-birthsex` to a VSAC ValueSet pinned to `v3-AdministrativeGender|2021-12-01`, a version no package provides, so Aidbox rejects the resource.

## Files

```
Dockerfile.build-ig        build-ig service image (Node 24, git, SUSHI)
scripts/build-ig.ts        build mcode-lite with SUSHI into the ig-dist volume
init-bundle.base.json      packages, Client, AccessPolicy, App (operation route)
seed/                      extra seed data (non-mCODE body weight)
Dockerfile                 mcode-app image (Bun)
src/server.ts              App endpoint (http-rpc dispatch, auth)
src/mcode-everything.ts    bundle assembly
src/profiles.ts            mcode-lite profiles the resources are validated against
src/aidbox.ts              FHIR client (@health-samurai/aidbox-client)
src/fhir.ts                FHIR types the SDK does not ship (Condition, Observation)
```

mcode-app runs on [Bun](https://bun.sh/): `@health-samurai/aidbox-client` 1.0.0 ships ESM with extensionless imports, which Node cannot load. For local development: `bun install`, then `bun run typecheck`.

**Out of scope**: POST / `Parameters` invocation, the mCODE resource types that mcode-lite comments out (MedicationAdministration, Procedure, Specimen, and others).
