import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Renderer, { type QuestionnaireResponseOf } from '@formbox/renderer';
import '@formbox/nshuk-theme/style.css';
import './page.css';
import { theme, TimerHost, TIME_LIMIT, parseTimeLimit, type TimerHostValue } from './timer-theme';
import { readTimings, withTimings, type Timing } from './timings';
import { questionnaire } from './questionnaire';

type QR = QuestionnaireResponseOf<'r4'>;
type Item = NonNullable<typeof questionnaire.item>[number];

// Every item with a time limit, for the side panel.
const timed = (function walk(items: Item[] = []): { linkId: string; text: string; seconds: number; onExpire: string }[] {
  return items.flatMap((item) => {
    const extension = item.extension?.find((e) => e.url === TIME_LIMIT);
    const limit = extension && parseTimeLimit(extension);
    const own = limit ? [{ linkId: item.linkId, text: item.text ?? item.linkId, ...limit }] : [];
    return [...own, ...walk(item.item)];
  });
})(questionnaire.item);
const label = (linkId: string) => timed.find((t) => t.linkId === linkId)?.text ?? linkId;

// The demo keeps the draft in localStorage; a real host saves it with $save.
const STORAGE = 'timed-recall-response';
const saved: QR | undefined = JSON.parse(localStorage.getItem(STORAGE) ?? 'null') ?? undefined;

function startAgain() {
  localStorage.removeItem(STORAGE);
  location.reload();
}

function App() {
  const [timings] = useState(() => readTimings(saved));
  const latest = useRef<QR | undefined>(saved);
  const [response, setResponse] = useState(saved);
  const [result, setResult] = useState<string>();

  // Every save carries the timings, so they come back with the draft.
  function save(next = latest.current ?? { resourceType: 'QuestionnaireResponse', status: 'in-progress' }) {
    latest.current = withTimings(next, timings);
    localStorage.setItem(STORAGE, JSON.stringify(latest.current));
    setResponse(latest.current);
  }

  const host = useMemo<TimerHostValue>(
    () => ({
      timings,
      onTiming: () => save(),
      onTimeUp: (linkId) => {
        save();
        setResult(`Time ran out on ${label(linkId).split(':')[0]}. The questionnaire ended there.`);
      },
    }),
    [],
  );

  return (
    <div className="demo">
      <div className="demo-form">
        {result ? (
          <div className="end-screen">
            <h2 className="nhsuk-heading-m">{result}</h2>
            <p>Every answer given in time was saved:</p>
            <SavedAnswers response={response} />
            <button type="button" className="nhsuk-button" onClick={startAgain}>
              Start again
            </button>
          </div>
        ) : (
          <TimerHost.Provider value={host}>
            <Renderer
              fhirVersion="r4"
              questionnaire={questionnaire}
              defaultQuestionnaireResponse={saved}
              theme={theme}
              onChange={(next) => save(next)}
              onSubmit={(next) => {
                save({ ...next, status: 'completed' });
                setResult('Submitted.');
              }}
            />
          </TimerHost.Provider>
        )}
      </div>
      <Panel timings={timings} response={response} />
    </div>
  );
}

// The demo's end screen: each section's questions with what the saved response holds for them.
function SavedAnswers({ response }: { response: QR | undefined }) {
  const answers = new Map<string, string>();
  (function collect(items: NonNullable<QR['item']> = []) {
    for (const item of items) {
      const values = (item.answer ?? []).map((answer) => {
        const key = Object.keys(answer).find((k) => k.startsWith('value'));
        return key ? String(answer[key as keyof typeof answer]) : '';
      });
      if (values.length > 0) answers.set(item.linkId, values.join(', '));
      collect(item.item);
    }
  })(response?.item);

  return (questionnaire.item ?? []).map((section) => (
    <div key={section.linkId}>
      <h3 className="nhsuk-heading-s">{section.text}</h3>
      <dl className="nhsuk-summary-list">
        {(section.item ?? [])
          .filter((item) => item.type !== 'display')
          .map((item) => (
            <div className="nhsuk-summary-list__row nhsuk-summary-list__row--no-actions" key={item.linkId}>
              <dt className="nhsuk-summary-list__key">{item.text}</dt>
              <dd className="nhsuk-summary-list__value">{answers.get(item.linkId) ?? <span className="none">Not answered</span>}</dd>
            </div>
          ))}
      </dl>
    </div>
  ));
}

function Panel({ timings, response }: { timings: Map<string, Timing>; response: QR | undefined }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  function status(linkId: string, seconds: number) {
    const timing = timings.get(linkId);
    if (timing === undefined) return <span className="status idle">Not started</span>;
    if (timing.finish !== undefined) {
      return <span className="status done">Done in {Math.round((timing.finish - timing.start) / 1000)} s</span>;
    }
    const left = Math.max(0, Math.ceil((timing.start + seconds * 1000 - now) / 1000));
    if (left === 0) return <span className="status up">Time is up</span>;
    return <span className="status running">{left} s left</span>;
  }

  return (
    <aside className="panel">
      <h1>Timed questions in Formbox</h1>
      <p>
        Some questions must be answered within a time limit. The patient sees the time left. When it runs out, the
        answers lock and the form moves on to the next part, or the questionnaire ends. This page does that with the
        Formbox renderer, its NHS theme and one custom extension.
      </p>

      <h2>Try it</h2>
      <ol>
        <li>Continue to the second question. A 15 s clock starts; let it run out and the form skips to Task A.</li>
        <li>Task A has 30 s for the whole group. The clock stays above each of its questions.</li>
        <li>Answer Task A before the time is up and press Continue: its clock stops, and the panel shows the time taken.</li>
        <li>
          Press <em>Back</em> into a timed item you already left: its answers are locked.
        </li>
        <li>Reload the page during a task: the clock carries on instead of restarting.</li>
        <li>When Task B runs out, the questionnaire ends.</li>
      </ol>

      <h2>Clocks</h2>
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Limit</th>
            <th>Then</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {timed.map((t) => (
            <tr key={t.linkId}>
              <td>
                <code>{t.linkId}</code>
              </td>
              <td>{t.seconds} s</td>
              <td>{t.onExpire === 'end' ? 'End form' : 'Next question'}</td>
              <td>{status(t.linkId, t.seconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>How it works</h2>
      <h3>1. An extension on the group or question</h3>
      <pre>{`{
  "url": "${TIME_LIMIT}",
  "extension": [
    { "url": "seconds", "valueInteger": 30 },
    { "url": "onExpire", "valueCode": "next" }
  ]
}`}</pre>
      <p>
        <code>next</code> skips to the first question after the item; <code>end</code> hands over to the host
        application, which can save the response and redirect the patient out.
      </p>
      <h3>2. A widget in the theme</h3>
      <p>
        <code>src/timer-theme.tsx</code> wraps the NHS theme’s group and question components. For an item with the
        extension it shows the countdown, locks the answers when time is up, and moves the form on.
      </p>
      <h3>3. Start and finish times in the response</h3>
      <p>
        When a clock starts or stops, the time is saved in the QuestionnaireResponse (extension <code>timing</code>).
        A draft opened later continues the same clock, and the trial data shows how long each part took.
      </p>

      <h2>For a real trial</h2>
      <ul>
        <li>
          Here the browser keeps time and locks the answers. To enforce the limit, the server should stamp the start
          and reject answers saved after the deadline.
        </li>
        <li>A required question left empty stops the skip, so questions in a timed item should be optional.</li>
      </ul>

      <details>
        <summary>QuestionnaireResponse, live</summary>
        <pre>{JSON.stringify(response ?? {}, null, 2)}</pre>
      </details>
      <button type="button" className="restart" onClick={startAgain}>
        Start again
      </button>
    </aside>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
