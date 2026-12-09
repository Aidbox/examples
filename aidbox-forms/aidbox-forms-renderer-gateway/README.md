---
features: [Forms renderer, Questionnaire, Web components, Gateway, Reverse proxy, onFetch]
languages: [JavaScript, HTML]
---
# aidbox-forms-renderer-gateway

Example of running Aidbox Forms Renderer behind your own backend, so that the browser never talks to Aidbox
directly and Aidbox credentials stay on the server.

![Renderer behind the gateway, with the log of requests the page made](screenshot.png)

```
Browser ──► gateway (server.js) ──► Aidbox
  index.html                 page
  renderer runtime files     proxied as is
  onFetch(url, { tag })      POST /api/forms/<tag>, checked and sent to Aidbox with the gateway's credentials
```

## Run

```sh
docker compose up
```

1. Open http://localhost:8888 and activate the Aidbox license (login `admin` / `password`).
2. Open http://localhost:8080 — the renderer shows the `Wellbeing check` form from `init-bundle.json`.

## How it works

The page loads the web component from the gateway and points the renderer to it with `base-url`:

```html
<script src="/static/aidbox-forms-renderer-webcomponent.js"></script>
```

```js
const renderer = document.createElement('aidbox-form-renderer');
renderer.setAttribute('base-url', location.origin);
renderer.setAttribute('questionnaire-response-id', 'gateway-demo-response');
renderer.setAttribute('config', JSON.stringify({
  form: { 'hide-print-button': true },
  theme: { 'main-color': '#0f766e', button: { 'submit-color': '#0f766e' } },
}));

document.getElementById('form').append(renderer);

renderer.onFetch = async (url, init) => {
  return fetch(`/api/forms/${init.tag}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url, method: init.method || 'GET', body: init.body }),
  });
};
```

- `base-url` decides where the renderer iframe (`/ui/sdc/renderer`) and its files are loaded from. The gateway
  proxies only these paths to Aidbox.
- Every request the renderer makes for data goes to `onFetch` with a `tag` naming the operation. The gateway
  accepts a request only if its method and path match the tag, and sends it to Aidbox with its own credentials.
- Set `onFetch` right after the element is added to the page: the renderer re-reads its configuration when it is
  connected, so a handler set before that is not picked up.
- `onFetch` has to return a response for every request. If it returns `undefined`, the renderer sends the request
  to Aidbox itself.
- Configuration and theme are passed inline in `config` (same fields as `SDCConfig` and `QuestionnaireTheme`).
  With a `config` attribute the renderer does not load `/$sdc-config` on startup, before `onFetch` is set, and an
  inline theme is not loaded from `/fhir/QuestionnaireTheme`.

Tags used by the renderer:

| Tag | Request |
|---|---|
| `get-config` | `POST /$sdc-config` (not sent: config is inline) |
| `get-theme` | `GET /fhir/QuestionnaireTheme/<id>` (not sent: theme is inline) |
| `get-questionnaire` | `GET /sdc/Questionnaire/<id>` or `/sdc/Questionnaire/?url=<canonical>` |
| `get-response` | `GET /sdc/QuestionnaireResponse/<id>` |
| `search-choice-options` | `POST /sdc/ValueSet/$expand` |
| `save-response` | `POST /fhir/QuestionnaireResponse/$save` |
| `submit-response` | `POST /fhir/QuestionnaireResponse/$submit` |
| `repopulate` | `POST /fhir/Questionnaire/$populate` |

## Before using it in production

The gateway in this example has no users: anyone who opens the page can read and save any questionnaire
response. In `server.js`, check on every `/api/forms/<tag>` request that the signed-in user may run this operation
on these resources, or replace the Aidbox call with your own API.
