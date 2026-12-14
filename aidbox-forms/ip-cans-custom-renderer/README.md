---
features: [Forms, Custom renderer, Custom theme, Gateway, Population, SMART Web Messaging]
languages: [TypeScript, React]
---
# IP-CANS custom renderer

An IP-CANS-style assessment on the [Formbox Renderer](https://github.com/HealthSamurai/formbox-renderer) with a custom
theme. The browser talks to Aidbox only through a small gateway (`server.ts`). The same page works as a custom
renderer in Forms Builder.

The questionnaires and data are synthetic.

![IP-CANS assessment](screenshot.png)

## Run

```sh
bun install
bun run build
docker compose up
```

1. http://localhost:8888: activate the Aidbox license (`admin` / `password`).
2. http://localhost:8080: the assessment.

## Features

| Feature | How |
|---|---|
| Rating table: 0–3 buttons under shared column headers | `choice` questions with `radio-button`, drawn as a table by the theme |
| Scores | `ordinalValue` on the options, totals via `calculatedExpression` |
| Optional note on every item, behind a pencil | `text` item nested in the answer |
| Note required at ratings 2 and 3 | `_required` expression on the note |
| Info tooltips | `help` |
| Row and button color by rating | theme |
| Rating with number keys 0–3 | theme |
| Answers carried over from the previous assessment | Aidbox [`$populate`](https://www.health-samurai.io/docs/formbox/aidbox-ui-builder-alpha/form-creation/how-to-guides/how-to-populate-forms-with-data) |
| Live preview in Forms Builder | [SDC SMART Web Messaging](https://github.com/brianpos/sdc-smart-web-messaging) |

## Carried-over answers

A new assessment is created with `$populate`, passing only the patient as `subject`. The Questionnaire finds the
patient's latest response with an `x-fhir-query` variable, fills the ratings from it, and starts each carried-over
note with "Carried over from previous assessment."

## Theme

`src/demo-theme.tsx` overrides a few `@formbox/hs-theme` components. Two extensions tell it what to draw:

- `https://example.org/demo/rating-table` on a domain group: a rating table with notes;
- `https://example.org/demo/summary-cards` on a group of totals: cards.

We don't use the standard `table` control because it drops items nested in answers, so the notes would be lost.

## Gateway

The page sends every request to `POST /api/forms/<tag>`. The gateway forwards it to Aidbox with its own credentials
only if it matches the tag:

| Tag | Proxied to Aidbox |
|---|---|
| `get-questionnaire` | `GET /fhir/Questionnaire/<id>` |
| `get-response` | `GET /fhir/QuestionnaireResponse/<id>` |
| `populate` | `POST /fhir/Questionnaire/<id>/$populate` |
| `create-response` | `POST /fhir/QuestionnaireResponse` |
| `save-response` | `POST /fhir/QuestionnaireResponse/$save` |
| `submit-response` | `POST /fhir/QuestionnaireResponse/$submit` |

Anything else is rejected. In production this is where you check the user's access.

## Forms Builder

The bundle registers `http://localhost:8080/preview` as the custom renderer **IP-CANS custom theme**. Pick it in the
builder's renderer selector to preview your edits live.

To plug in your own renderer, see [External Form Renderer in Builder Preview](https://www.health-samurai.io/docs/formbox/aidbox-ui-builder-alpha/external-form-renderer):
register its URL in `SDCConfig` (`builder.custom-renderers`) or with **Add custom renderer** in the builder.

## Links

- [Formbox Renderer](https://github.com/HealthSamurai/formbox-renderer): source, themes, [live demo](https://healthsamurai.github.io/formbox-renderer/)
- [Formbox documentation](https://www.health-samurai.io/docs/formbox)
- [External Form Renderer in Builder Preview](https://www.health-samurai.io/docs/formbox/aidbox-ui-builder-alpha/external-form-renderer)
- [How to populate forms with data](https://www.health-samurai.io/docs/formbox/aidbox-ui-builder-alpha/form-creation/how-to-guides/how-to-populate-forms-with-data)
- [SDC SMART Web Messaging](https://github.com/brianpos/sdc-smart-web-messaging)
