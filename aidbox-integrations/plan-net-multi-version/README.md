---
features: [Da Vinci PDex Plan-Net, Provider Directory, IG versioning, Aidbox Apps, TokenIntrospector, AccessPolicy, Kong, Keycloak, "@atomic-ehr/codegen"]
languages: [TypeScript]
runtimes: [Bun]
---
# Two Plan-Net versions from one Aidbox, behind Kong and Keycloak

Serve one provider directory as [Da Vinci PDex Plan-Net](https://hl7.org/fhir/us/davinci-pdex-plan-net/) **1.0.0** and **1.2.0** at the same time:

```
http://localhost:8000/plannet/1.0.0/fhir/...   # clients that have not migrated yet
http://localhost:8000/plannet/1.2.0/fhir/...   # current version
```

**Keycloak** issues tokens with roles. **Kong** checks the token and rate-limits each client. **Aidbox** checks the token again and decides which versions the client may read. A small **Aidbox App** converts the stored data to the requested version.

```mermaid
flowchart LR
    C(["Client"])
    KC["Keycloak<br/><small>tokens with roles</small>"]
    K["Kong<br/><small>token check · rate limit</small>"]
    A["Aidbox<br/><small>AccessPolicy per role<br/>both Plan-Net packages</small>"]
    G["Version adapter App<br/><small>1.2.0 → 1.0.0</small>"]

    C -->|"1. token"| KC
    C ==>|"2. GET /plannet/1.0.0/fhir/Practitioner"| K
    K ==>|"3."| A
    A ==>|"4."| G
    G -.->|"5. read stored data"| A
```

## Run it

```bash
docker compose up -d
```

Open http://localhost:8080 and activate Aidbox, or put `BOX_LICENSE` in `.env` (see `.env.example`). Then read the same practitioner in both versions:

```bash
TOKEN=$(curl -s http://localhost:8081/realms/plannet/protocol/openid-connect/token \
  -d grant_type=client_credentials -d client_id=aggregator -d client_secret=aggregator-secret | jq -r .access_token)

curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8000/plannet/1.2.0/fhir/Practitioner/DemoNewCounselor | jq
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:8000/plannet/1.0.0/fhir/Practitioner/DemoNewCounselor | jq
```

The 1.0.0 response has no `practitioner-period` extension (1.0.0 doesn't define it), its profile ends in `|1.0.0`, and it carries `Deprecation` and `Sunset` headers.

To check that every resource conforms to the version it is served as (needs [Bun](https://bun.sh)):

```bash
bun scripts/check-conformance.ts
```

| Service | URL | Login |
|---|---|---|
| Presentation | http://localhost:3000 | — |
| Plan-Net API (Kong) | http://localhost:8000/plannet/{1.0.0,1.2.0}/fhir | token |
| Keycloak | http://localhost:8081 | `admin` / `admin` |
| Aidbox | http://localhost:8080 | `admin` / `FH0aSyoxTK` |

### Presentation

http://localhost:3000 walks through the demo in 10 slides. The live slides call Kong, Keycloak and Aidbox for real:
- the same resource in both versions, side by side;
- which client can read which version, and which AccessPolicy decided;
- granting and revoking a role for a new client.

Use Next/Back or the arrow keys; `#n` in the URL opens slide n. **Reset the demo** on the last slide deletes the client the roles slide creates. To change a slide, edit `presentation/index.html` and reload.

The presentation is for local demos only: it has no login, and it uses Keycloak's admin account to change the demo client's roles. Don't deploy it.

## Clients and roles

| Client | Secret | Roles |
|---|---|---|
| `legacy-directory` | `legacy-directory-secret` | `plannet-1.0.0-reader` |
| `member-portal` | `member-portal-secret` | `plannet-1.2.0-reader` |
| `aggregator` | `aggregator-secret` | both |

A client can read a version if its token has the role `plannet-<version>-reader`. Otherwise it gets 403.

**What goes where:**

| | Keycloak | Kong | Aidbox |
|---|---|---|---|
| Clients and secrets | ✔ | | |
| Which client has which role | ✔ | | |
| What a role allows | | | AccessPolicy |
| Token check | signs it | signature, expiry | signature, issuer, roles |
| Rate limit | | per client | |

So adding a client or changing its roles is a Keycloak-only change:

```bash
scripts/add-client.sh pharmacy-locator plannet-1.2.0-reader   # prints client_id and client_secret
scripts/client-role.sh grant  pharmacy-locator plannet-1.0.0-reader
scripts/client-role.sh revoke pharmacy-locator plannet-1.2.0-reader
scripts/client-role.sh list   pharmacy-locator
```

A role change applies to the client's next token (tokens live 5 minutes).

**Adding a role** touches Keycloak and Aidbox:

1. **Keycloak** (`keycloak/realm-plannet.json`): add the realm role and list it in `scopeMappings` for the `roles` scope. Only roles listed there are put into the token.
2. **Aidbox** (`init-bundle.json`): add an AccessPolicy for it, like the ones below.
3. **Kong** (`kong/kong.yml`): only if the role is for a new version, add a route for its URL.

## How a request is checked

```mermaid
sequenceDiagram
    participant C as Client
    participant KC as Keycloak
    participant K as Kong
    participant A as Aidbox
    participant G as App
    C->>KC: client id + secret
    KC-->>C: JWT with realm_access.roles
    C->>K: GET /plannet/1.0.0/fhir/Practitioner
    Note over K: bad or expired token: 401<br/>over 120 requests/min: 429
    K->>A: same request
    Note over A: bad token: 401<br/>no plannet-1.0.0-reader role: 403
    A->>G: App operation
    G->>A: read stored data, validate the result
    G-->>A: 1.0.0 Bundle
    A-->>C: response (via Kong)
```

Keycloak puts the client's roles into the token's `realm_access.roles` claim:

```json
{ "azp": "aggregator", "realm_access": { "roles": ["plannet-1.0.0-reader", "plannet-1.2.0-reader"] } }
```

Aidbox has one AccessPolicy per role. It applies to the App's search and read operations and requires the role and the matching version in the URL:

```json
{ "resourceType": "AccessPolicy", "id": "as-keycloak-client-read-plannet-1-0-0", "engine": "matcho",
  "link": [{ "reference": "Operation/plannet-search" }, { "reference": "Operation/plannet-read" }],
  "matcho": {
    "jwt": { "iss": "http://localhost:8081/realms/plannet",
             "realm_access": { "roles": { "$contains": "plannet-1.0.0-reader" } } },
    "params": { "version": "1.0.0" } } }
```

`params.version` comes from the URL path, `/plannet/{version}/fhir/...`. Because Aidbox makes the decision, it holds even for calls that skip Kong. The App reads Aidbox with its own client, which can only `GET` the Plan-Net types and call `Bundle/$validate`.

## How versions are served

- **Both packages are installed** by two `AidboxMigration`s in `init-bundle.json`. A resource's `meta.profile` picks the version: `plannet-Practitioner|1.0.0` or `|1.2.0`. Data is stored as 1.2.0.
- **The App** ([`app/src`](app/src)) serves `/plannet/{version}/fhir/{type}[/{id}]` and `/metadata`. For 1.0.0 it applies the rules below to each stored resource.
- **Every response is validated** against the profiles of the version it is served as, with one `Bundle/$validate` call. A resource that fails is still served, with an `OperationOutcome` entry that says why.

What differs between the versions, and what the App does for 1.0.0:

| 1.2.0 change | On 1.0.0 |
|---|---|
| `HealthcareService.category`, network address and NPI allow several values | keep one |
| New `practitioner-period` and `organization-period` extensions | drop them |
| New `InsurancePlan` plan type codes `catastrophic`, `catastrophicplan` | remove the code, keep its name as `text` (`"type": {"text": "Catastrophic-QHP"}`) |
| 6 new search parameters | 400 |
| Stricter rules (`Organization.address` required, etc.) | nothing: the data already meets both |

1.0.0 requires the `delivery-method` extension on every `HealthcareService`. The App can't invent it: the data must carry it.

## Things to know

- **Four 1.0.0 extension definitions are corrected** in `init-bundle.json`: `practitioner-qualification`, `qualification`, `communication-proficiency` and `contactpoint-availabletime`. As published, they are invalid. They constrain one type of `value[x]` with a separate element such as `Extension.extension:status.valueCode`, but `Extension` has no such element; R4 requires the type slice `value[x]:valueCode` ([ElementDefinition.id](https://hl7.org/fhir/R4/elementdefinition.html#id)). Aidbox builds validation from the differential, so with the published definitions it rejects valid qualification extensions. The HL7 validator accepts them because it checks the snapshot, where the IG Publisher has already rewritten these elements. The corrected versions put the constraints on `value[x]`, as Plan-Net 1.2.0 does, and are equally strict.
- **Response validation skips reference checks** (`BOX_FHIR_VALIDATION_SKIP_REFERENCE`). For 1.0.0, Aidbox rejects every reference target, although each target is valid on its own. Each target is validated anyway when it is served.
- **The Keycloak signing key is a demo key.** Generate your own. Open-source Kong holds a copy of the public key, so a key rotation also means updating `kong/kong.yml`.
- **The API is read-only**, as in Plan-Net. Writes go to Aidbox's `/fhir` API directly.

## Development

```bash
cd app && bun install
bun test                    # unit tests
bun run generate-types      # regenerate app/src/fhir-types from Plan-Net 1.2.0
```

Clean up: `docker compose down -v`.
