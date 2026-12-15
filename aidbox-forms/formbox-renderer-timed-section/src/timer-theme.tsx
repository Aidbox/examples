// @formbox/nshuk-theme plus a countdown on any group or question that carries the time-limit extension:
//
//   { "url": "https://example.org/demo/time-limit", "extension": [
//       { "url": "seconds", "valueInteger": 60 },
//       { "url": "onExpire", "valueCode": "next" } ] }   // or "end"
//
// The NHS theme shows one question per page. On a question the countdown starts when its page
// opens; on a group, at the group's first question, and it stays above each of its questions.
// When it reaches zero while the item is on screen, its answers are locked and the form skips
// to the first question after it ("next"), or the host's onTimeUp is called ("end").
// Moving on before that stops the clock and locks the item too: a timed item is answered once.
// Going back to an earlier question leaves the clock running.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { theme as baseTheme } from '@formbox/nshuk-theme';
import type { GroupScaffoldProperties, QuestionScaffoldProperties } from '@formbox/theme';
import type { Timing } from './timings';
import './timer-theme.css';

export const TIME_LIMIT = 'https://example.org/demo/time-limit';

type TimeLimit = { seconds: number; onExpire: 'next' | 'end' };
type Extension = { url: string; valueInteger?: number; valueCode?: string; extension?: Extension[] };

export function parseTimeLimit(extension: Extension): TimeLimit | undefined {
  const part = (url: string) => extension.extension?.find((e) => e.url === url);
  const seconds = part('seconds')?.valueInteger;
  if (!seconds || seconds <= 0) return undefined;
  return { seconds, onExpire: part('onExpire')?.valueCode === 'end' ? 'end' : 'next' };
}

export type TimerHostValue = {
  // When each timed item was started and finished (ms), by linkId. The host seeds it from a saved
  // response (see timings.ts), so a reload continues the clock instead of restarting it.
  timings: Map<string, Timing>;
  // An item's clock started or stopped: save the response now.
  onTiming: (linkId: string) => void;
  // "end" ran out: the host decides what "out of the questionnaire" means.
  onTimeUp: (linkId: string) => void;
};
export const TimerHost = createContext<TimerHostValue>({ timings: new Map(), onTiming() {}, onTimeUp() {} });

// One of the item's question pages is on screen: the theme marks each question page data-step
// and hides all but the current one. "Check your answers" shows every question as a summary
// list, which does not count.
function isShown(element: HTMLElement) {
  return (
    element.checkVisibility() &&
    element.querySelector('[data-step]:not([hidden])') !== null &&
    element.querySelector('.nhsuk-summary-list') === null
  );
}

// The form moved past the item: the current question page comes after it, or the form is on
// "Check your answers". Back to an earlier question does not count.
function movedPast(element: HTMLElement) {
  const form = element.closest('form');
  if (form?.querySelector('.nhsuk-summary-list')) return true;
  const current = form?.querySelector('[data-step]:not([hidden])');
  return current != null && (element.compareDocumentPosition(current) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

// ponytail: skips by pressing the theme's Continue until the item is behind; a required
// question left empty stops it. Replace with a theme API for jumping steps if one appears.
function pressContinue(element: HTMLElement) {
  element.closest('form')?.querySelector<HTMLButtonElement>('button.nhsuk-button[type=button]')?.click();
}

function Timed({ linkId, limit, children }: { linkId: string; limit: TimeLimit; children: ReactNode }) {
  const host = useContext(TimerHost);
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [now, setNow] = useState(Date.now);
  // Not started or finished in time: no deadline to watch.
  const deadline = () => {
    const timing = host.timings.get(linkId);
    return timing === undefined || timing.finish !== undefined ? Infinity : timing.start + limit.seconds * 1000;
  };
  const fired = useRef(Date.now() >= deadline());
  const skipping = useRef(false);
  const wasShown = useRef(false);

  useEffect(() => {
    const id = setInterval(() => {
      const element = ref.current;
      if (!element) return;
      const visible = isShown(element);
      const time = Date.now();
      const timing = host.timings.get(linkId);
      if (visible && !timing) {
        host.timings.set(linkId, { start: time });
        host.onTiming(linkId);
      }
      // Moved on before the deadline: stop the clock.
      if (!visible && wasShown.current && timing && timing.finish === undefined && time < deadline()) {
        if (movedPast(element)) {
          timing.finish = time;
          host.onTiming(linkId);
        }
      }
      wasShown.current = visible;
      if (!fired.current && time >= deadline()) {
        fired.current = true;
        if (visible && limit.onExpire === 'end') host.onTimeUp(linkId);
        else if (visible) skipping.current = true;
      }
      if (skipping.current) {
        if (visible) pressContinue(element);
        else skipping.current = false;
      }
      setShown(visible);
      setNow(time);
    }, 250);
    return () => clearInterval(id);
  }, [linkId, limit, host]);

  const end = deadline();
  const secondsLeft = end === Infinity ? limit.seconds : Math.max(0, Math.ceil((end - now) / 1000));
  const expired = secondsLeft === 0;
  const finished = host.timings.get(linkId)?.finish !== undefined;
  const time = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;
  return (
    <div ref={ref}>
      {shown && (
        <div className={finished ? 'timer done' : expired ? 'timer expired' : secondsLeft <= 10 ? 'timer low' : 'timer'} role="timer">
          {finished ? 'Finished: answers are locked' : expired ? 'Time is up: answers are locked' : `Time left ${time}`}
        </div>
      )}
      {/* disabled fieldset turns off every native input and button inside */}
      <fieldset className="timed-body" disabled={expired || finished}>
        {children}
      </fieldset>
    </div>
  );
}

function GroupScaffold(props: GroupScaffoldProperties) {
  const Base = baseTheme.GroupScaffold;
  const limit = props.customExtensions?.timeLimit as TimeLimit | undefined;
  if (!limit || !props.linkId) return <Base {...props} />;
  return (
    <Base {...props}>
      <Timed linkId={props.linkId} limit={limit}>
        {props.children}
      </Timed>
    </Base>
  );
}

function QuestionScaffold(props: QuestionScaffoldProperties) {
  const Base = baseTheme.QuestionScaffold;
  const limit = props.customExtensions?.timeLimit as TimeLimit | undefined;
  if (!limit) return <Base {...props} />;
  return (
    <Timed linkId={props.linkId} limit={limit}>
      <Base {...props} />
    </Timed>
  );
}

export const theme = {
  ...baseTheme,
  GroupScaffold,
  QuestionScaffold,
  customExtensions: {
    ...baseTheme.customExtensions,
    timeLimit: { target: 'item' as const, url: TIME_LIMIT, repeats: false as const, extract: parseTimeLimit },
  },
};
