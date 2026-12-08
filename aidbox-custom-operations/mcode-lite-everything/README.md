---
features: [mCODE, mcode-lite, Custom operations, Aidbox App, FHIR IG, FHIR package, SUSHI, Profile validation]
languages: [TypeScript]
---
# mCODE `$mcode-everything` on Aidbox (mcode-lite IG)

A TypeScript implementation of the mCODE [`$mcode-everything`](https://hl7.org/fhir/us/mcode/OperationDefinition-mcode-patient-everything.html) operation (`mcode-patient-everything`) as an external [Aidbox App](https://www.health-samurai.io/docs/aidbox/developer-experience/apps). It returns an mCODE Patient Bundle with a patient's resources that conform to the profiles of [mcode-lite](https://github.com/CodeX-HL7-FHIR-Accelerator/mcode-lite), a distilled mCODE for federal health initiatives (CMS EOM).

Like IPS `$summary`, the operation is loosely defined ("all of that patient's resources that conform to mCODE Profiles"). Keeping the logic in an external app makes it easy to change. The assembly logic follows the [IPS Chile `$summary`](../ips-ig-cl/) example.

## Architecture

```mermaid
sequenceDiagram
    actor C as Client
    participant A as Aidbox
    participant S as mcode-app (Node)
    C->>A: GET /fhir/Patient/{id}/$mcode-everything?start=&end=
    A->>S: http-rpc (App operation)
    S->>A: GET Patient/{id}
    S->>A: batch: Condition?patient=, Observation?patient=
    Note over S: filter by start/end
    S->>A: POST {type}/$validate?profile=<mcode-lite profile>
    Note over S: keep resources that conform to any profile
    S->>A: batch: GET referenced resources
    S-->>A: Bundle (collection, mcode-patient-bundle)
    A-->>C: Bundle
```

## Prerequisites

- Docker with Docker Compose (Aidbox needs about 4 GB of RAM)
- [Node.js](https://nodejs.org/) 24+ (runs the `.ts` files directly; no build step)
- [SUSHI](https://fshschool.org/docs/sushi/installation/): `npm install -g fsh-sushi`
- `git` and `tar` on `PATH`

## Quick start

```bash
npm run build-ig        # build the IG into dist/ (see "IG build")
docker compose up --build
```

Open [localhost:8080](http://localhost:8080) and activate Aidbox (admin / `password`). The init bundle installs the IG and seeds the mcode-lite example patient, Jane Anyperson.

## Call the operation

```bash
curl -u root:secret 'http://localhost:8080/fhir/Patient/cancer-patient-jane-anyperson/$mcode-everything'
curl -u root:secret 'http://localhost:8080/fhir/Patient/cancer-patient-jane-anyperson/$mcode-everything?start=2019-01-01&end=2019-12-31'
```

`start` and `end` are optional dates (inclusive). Unknown patient: `404` with an `OperationOutcome`.

Check the result against the mcode-lite bundle profile:

```bash
curl -s -u root:secret 'http://localhost:8080/fhir/Patient/cancer-patient-jane-anyperson/$mcode-everything' > bundle.json
curl -u root:secret -H 'content-type: application/fhir+json' --data-binary @bundle.json \
  'http://localhost:8080/fhir/Bundle/$validate?profile=http://mitre.org/mcodelite/StructureDefinition/mcode-patient-bundle'
```

## What goes into the bundle

1. The **Patient** (always, first entry).
2. The patient's **Condition** and **Observation** resources (the two slices of mcode-lite's bundle profile) that:
   - fall within `start`/`end`, by their clinical date: Observation `effective[x]` or `issued`; Condition `onset[x]`, `recordedDate` or the `condition-assertedDate` extension. **Resources without a clinical date are kept.**
   - pass Aidbox `$validate` against at least one mcode-lite profile ([`src/profiles.ts`](src/profiles.ts)): cancer condition, disease status, tumor marker, TNM T/N/M category, history of metastatic cancer.
3. **Referenced resources** of the above (one level deep, any `reference`), so the bundle has no dangling references. They are added regardless of the date range.

For the seed data this returns Jane, her breast cancer Condition, six mCODE Observations, the TNM stage group and her practitioner. Her body-weight Observation (`seed/`) is filtered out.

A resource is only as constrained as its profile: mCODE's TNM category profiles bind `code` and `value` with `preferred` strength, so the TNM stage group also conforms to them.

## IG build

mcode-lite is not published to a package registry. `npm run build-ig` ([`scripts/build-ig.ts`](scripts/build-ig.ts)) builds it from source, pinned to commit [`edeee4b`](https://github.com/CodeX-HL7-FHIR-Accelerator/mcode-lite/tree/edeee4b0302713cbb5b6f2cb5d3b01c6e1d56b01), into the gitignored `dist/`:

| Output | Content |
|---|---|
| `dist/package/fhir.mcodelite-0.1.0.tgz` | mcode-lite profiles and CapabilityStatement as a FHIR package |
| `dist/package/hl7.fhir.us.mcode-3.0.0.tgz` | official mCODE 3.0.0 from packages.fhir.org |
| `dist/init-bundle.json` | [`init-bundle.base.json`](init-bundle.base.json) (packages, Client, AccessPolicy, App) + IG examples + [`seed/`](seed/) |

Aidbox installs both packages from `file://` through `$fhir-package-install`. Deviations from the IG source, each forced by Aidbox:

- **Dependencies**: `hl7.fhir.uv.extensions#current` is dropped (a `current` build cannot be resolved). mCODE 3.0.0 is installed from the packages.fhir.org tarball, because Aidbox's registry copy declares `hl7.fhir.uv.extensions#current` too; the official one pins `5.1.0-ballot1`.
- **`setMetaProfile: always`**: examples declare their profile in `meta.profile`. Aidbox checks a reference's target profile against the referenced resource's `meta.profile`, so without it every resource that references Jane fails `$validate`. The same applies to your own data.
- **No birth sex on the seeded Patient**: US Core 5.0.1 binds `us-core-birthsex` to a VSAC ValueSet pinned to `v3-AdministrativeGender|2021-12-01`, a version no package provides, so Aidbox rejects the resource.

## Files

```
scripts/build-ig.ts      build mcode-lite with SUSHI into dist/
init-bundle.base.json    packages, Client, AccessPolicy, App (operation route)
seed/                    extra seed data (non-mCODE body weight)
src/server.ts            App endpoint (http-rpc dispatch, auth)
src/mcode-everything.ts  bundle assembly
src/profiles.ts          mcode-lite profiles used for selection
src/aidbox.ts            minimal FHIR client (read, batch, $validate)
```

`npm run typecheck` type-checks the sources (needs `npm install` for TypeScript).

**Out of scope**: POST / `Parameters` invocation, `$validate` performance tuning (one call per resource and profile), the mCODE resource types that mcode-lite comments out (MedicationAdministration, Procedure, Specimen, and others).
