import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Renderer, { type QuestionnaireOf, type QuestionnaireResponseOf } from '@formbox/renderer';
import { useSmartMessaging, SmartMessagingPhase } from 'sdc-smart-web-messaging-client/react';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  CodeEditor,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tag,
} from '@health-samurai/react-components';
import '@health-samurai/react-components/bundle.css';
import '@formbox/hs-theme/style.css';
import './page.css';
import { theme } from './demo-theme';

type Q = QuestionnaireOf<'r4'>;
type QR = QuestionnaireResponseOf<'r4'>;

// Synthetic patient from init-bundle.json; every assessment is about this patient.
const PATIENT = 'Patient/ip-cans-demo-patient';

const FORMS = [
  { id: 'demo-ip-cans-6-21', title: 'IP-CANS 6–21' },
  { id: 'demo-ip-cans-0-5', title: 'IP-CANS Early Childhood' },
];

// Every Aidbox request goes through the gateway (server.ts) under a tag naming the operation.
async function aidbox(tag: string, url: string, method = 'GET', body?: object) {
  const response = await fetch(`/api/forms/${tag}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url, method, body: body && JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${tag}: HTTP ${response.status}: ${text.slice(0, 600)}`);
  return JSON.parse(text);
}

function unwrap(parameters: { parameter?: { name: string; resource?: QR }[] }): QR {
  const resource = parameters.parameter?.find((p) => p.name === 'response')?.resource;
  if (!resource) throw new Error('Operation returned no response');
  return resource;
}

type Status = { color: 'gray' | 'blue' | 'green' | 'red'; text: string };

// A new draft starts from Aidbox $populate with only the subject: the Questionnaire's x-fhir-query
// finds the patient's latest response and carries its ratings and notes over.
async function newAssessment(questionnaireId: string): Promise<QR> {
  const populated = unwrap(
    await aidbox('populate', `/fhir/Questionnaire/${questionnaireId}/$populate`, 'POST', {
      resourceType: 'Parameters',
      parameter: [{ name: 'subject', valueReference: { reference: PATIENT } }],
    }),
  );
  return aidbox('create-response', '/fhir/QuestionnaireResponse', 'POST', { ...populated, status: 'in-progress' });
}

function FormSession({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<{ q: Q; qr: QR }>();
  const [snapshot, setSnapshot] = useState<QR>();
  const [status, setStatus] = useState<Status>({ color: 'gray', text: 'Loading…' });
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const queue = useRef(Promise.resolve());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    (async () => {
      const q: Q = await aidbox('get-questionnaire', `/fhir/Questionnaire/${id}`);
      const url = new URL(location.href);
      const responseId = url.searchParams.get('response');
      const qr: QR = responseId
        ? await aidbox('get-response', `/fhir/QuestionnaireResponse/${responseId}`)
        : await newAssessment(id);
      if (!active) return;
      if (qr.questionnaire !== `${q.url}|${q.version}`) {
        throw new Error('Response belongs to a different Questionnaire version');
      }
      const isCompleted = qr.status === 'completed' || qr.status === 'amended';
      url.searchParams.set('questionnaire', id);
      url.searchParams.set('response', qr.id!);
      history.replaceState(null, '', url);
      setLoaded({ q, qr });
      setSnapshot(qr);
      setCompleted(isCompleted);
      setStatus(isCompleted ? { color: 'green', text: 'Submitted' } : { color: 'gray', text: 'Draft' });
    })().catch((e) => {
      if (!active) return;
      setError(e.message);
      setStatus({ color: 'red', text: 'Not loaded' });
    });
    return () => {
      active = false;
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, [id]);

  function persist(answers: QR, submit = false) {
    // The renderer emits answer snapshots; keep the persisted id and canonical.
    const qr = { ...loaded?.qr, ...answers, id: loaded?.qr.id, questionnaire: loaded?.qr.questionnaire };
    const operation = submit ? 'submit' : 'save';
    clearTimeout(timer.current);
    // Saves run one at a time so an older one never overwrites a newer one.
    queue.current = queue.current
      .catch(() => {})
      .then(async () => {
        if (mounted.current) {
          setError('');
          setStatus({ color: 'blue', text: submit ? 'Submitting…' : 'Saving…' });
        }
        const saved = unwrap(
          await aidbox(`${operation}-response`, `/fhir/QuestionnaireResponse/$${operation}`, 'POST', {
            resourceType: 'Parameters',
            parameter: [{ name: 'response', resource: qr }],
          }),
        );
        if (!mounted.current) return;
        if (submit) setCompleted(true);
        setSnapshot(saved);
        setStatus({
          color: 'green',
          text: `${submit ? 'Submitted' : 'Saved'} · version ${saved.meta?.versionId ?? ''}`,
        });
      })
      .catch((e) => {
        if (!mounted.current) return;
        setError(e.message);
        setStatus({ color: 'red', text: 'Not saved — changes remain in this tab' });
      });
  }

  return (
    <>
      <div className="session-bar">
        <Tag color={status.color} vibrance="subtle" shape="round" role="status">
          {status.text}
        </Tag>
        {loaded && <span className="session-id">QuestionnaireResponse/{loaded.qr.id}</span>}
        <span className="session-hint">Click a row and press 0–3 to rate</span>
      </div>
      {error && (
        <Alert variant="critical" className="session-alert">
          <AlertTitle>Aidbox request failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {loaded && (
        <Tabs defaultValue="form" variant="secondary">
          <TabsList>
            <TabsTrigger value="form">Assessment</TabsTrigger>
            <TabsTrigger value="response">QuestionnaireResponse</TabsTrigger>
            <TabsTrigger value="questionnaire">Questionnaire</TabsTrigger>
          </TabsList>
          {/* forceMount keeps the form (and its unsaved state) alive while JSON tabs are open */}
          <TabsContent value="form" forceMount className="tab-form">
            <fieldset disabled={completed} className="form-fieldset">
              <Renderer
                fhirVersion="r4"
                questionnaire={loaded.q}
                defaultQuestionnaireResponse={loaded.qr}
                theme={theme}
                onChange={(qr) => {
                  setSnapshot(qr);
                  if (completed) return;
                  clearTimeout(timer.current);
                  timer.current = setTimeout(() => persist(qr), 650);
                }}
                onSubmit={(qr) => {
                  if (!completed) persist(qr, true);
                }}
              />
            </fieldset>
          </TabsContent>
          <TabsContent value="response">
            <Json value={snapshot} />
          </TabsContent>
          <TabsContent value="questionnaire">
            <Json value={loaded.q} />
          </TabsContent>
        </Tabs>
      )}
    </>
  );
}

function Json({ value }: { value: unknown }) {
  return (
    <div className="json-view">
      <CodeEditor readOnly mode="json" currentValue={JSON.stringify(value, null, 2)} />
    </div>
  );
}

function Standalone() {
  const [id, setId] = useState(new URL(location.href).searchParams.get('questionnaire') ?? FORMS[0].id);
  return (
    <>
      <header className="app-header">
        <div className="app-title">
          <span className="app-logo">IP</span>
          <div>
            <h1>IP-CANS assessment</h1>
            <p>FHIR R4 · Formbox renderer · saved in Aidbox through the gateway</p>
          </div>
          <Tag color="yellow" vibrance="subtle" size="small">
            Synthetic demo
          </Tag>
        </div>
        <div className="app-actions">
          <Select
            value={id}
            onValueChange={(value) => {
              const url = new URL(location.href);
              url.searchParams.delete('response');
              history.replaceState(null, '', url);
              setId(value);
            }}
          >
            <SelectTrigger className="form-select" aria-label="Questionnaire">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FORMS.map((form) => (
                <SelectItem key={form.id} value={form.id}>
                  {form.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="secondary"
            onClick={() => {
              const url = new URL(location.href);
              url.searchParams.delete('response');
              location.href = url.toString();
            }}
          >
            New assessment
          </Button>
        </div>
      </header>
      <main className="app-main">
        <FormSession key={id} id={id} />
      </main>
    </>
  );
}

// Forms Builder preview: the builder drives this page over SDC SMART Web Messaging. The hook answers
// status.handshake, sdc.configure, sdc.configureContext, sdc.displayQuestionnaire(Response) and
// sdc.requestCurrentQuestionnaireResponse, and sends sdc.ui.changedQuestionnaireResponse for our changes.
function Preview() {
  const { questionnaire, questionnaireResponse, context, config, phase, onQuestionnaireResponseChange } =
    useSmartMessaging({
      application: { name: 'IP-CANS custom theme', publisher: 'Health Samurai' },
      capabilities: { extraction: false, focusChangeNotifications: false },
    });

  // Our own changes come back as questionnaireResponse. Any other value was sent by the builder
  // (a new Questionnaire, or a response to show), so the form is rebuilt from it.
  const sent = useRef<unknown>(undefined);
  const received = useRef<unknown>(undefined);
  const generation = useRef(0);
  if (questionnaireResponse !== sent.current && questionnaireResponse !== received.current) {
    received.current = questionnaireResponse;
    generation.current += 1;
  }

  // sdc.configureContext: launch context resources (patient, encounter, ...) for expressions.
  const launchContext = useMemo(
    () =>
      Object.fromEntries(
        (context?.launchContext ?? []).map((item) => [item.name, item.contentResource ?? item.contentReference]),
      ),
    [context],
  );

  if (!questionnaire || phase !== SmartMessagingPhase.Ready) {
    return <p className="preview-wait">Waiting for Forms Builder… ({phase})</p>;
  }
  return (
    <main className="preview-main">
      <Tag color="gray" vibrance="subtle" size="small" className="preview-tag">
        Builder preview · not saved by this page
      </Tag>
      <Renderer
        key={generation.current}
        fhirVersion="r4"
        questionnaire={questionnaire as Q}
        defaultQuestionnaireResponse={(questionnaireResponse ?? undefined) as QR | undefined}
        launchContext={launchContext}
        theme={theme}
        terminologyServerUrl={config?.terminologyServer}
        onChange={(qr) => {
          sent.current = qr;
          onQuestionnaireResponseChange(qr);
        }}
      />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(location.pathname === '/preview' ? <Preview /> : <Standalone />);
