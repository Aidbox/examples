---
features: [Forms, Formbox Renderer, Custom theme, Custom extension, Timer, NHS theme]
languages: [TypeScript, React]
---
# Timed questions with Formbox Renderer

Some questionnaires, such as cognitive tests in clinical trials, need part of the form answered within a time limit.
This example adds that to [Formbox Renderer](https://github.com/HealthSamurai/formbox-renderer) without changing the
renderer: a custom extension sets the limit, and a custom theme shows the countdown and acts when it runs out.

- The patient sees the time left above every question in the timed part.
- When time runs out, the answers lock and the form moves to the next part, or the questionnaire ends.
- A part finished early is locked too, and the response records when each part started and finished.

The form uses the NHS theme ([`@formbox/nshuk-theme`](https://github.com/HealthSamurai/formbox-renderer/tree/master/themes/nshuk-theme)):
one question per page, then "Check your answers". The panel on the right explains the demo and shows each clock live.

![A timed group: the countdown above the question, clocks in the side panel](screenshot.png)

## Run

No Aidbox needed: the questionnaire is in `src/questionnaire.ts`, and the draft is kept in `localStorage`.

```sh
bun install
bun run dev    # http://127.0.0.1:5173
bun test       # timings round trip
```

## What the demo shows

| Item | Limit | When time runs out |
|---|---|---|
| Question 2, *Count back from 100 in sevens* | 15 s | skip to the next question |
| Group *Task A*: three questions | 30 s | skip to the next group |
| Group *Task B*: three questions | 20 s | end the questionnaire |

Things to try:

1. Let question 2 run out: the form skips to Task A.
2. Answer Task A in time and press **Continue**: its clock stops, and the panel shows the time taken.
3. Press **Back** into a timed item you already left: its answers are locked.
4. Reload the page during a task: the clock carries on instead of restarting.
5. Let Task B run out: the questionnaire ends and the end screen lists every answer that was saved.

![End screen: every answer given in time was saved](screenshot-end.png)

## How it works

### 1. The extension

Put it on a group or on a question:

```json
{
  "url": "https://example.org/demo/time-limit",
  "extension": [
    { "url": "seconds", "valueInteger": 30 },
    { "url": "onExpire", "valueCode": "next" }
  ]
}
```

| `onExpire` | When time runs out |
|---|---|
| `next` | The item's answers lock and the form skips to the first question after it |
| `end` | The item's answers lock and the host app's `onTimeUp` is called: save, redirect, show a message |

On a question the clock starts when its page opens. On a group it starts at the group's first question. Moving on
before the time is up stops the clock and locks the item: a timed item is answered once. Going back to an earlier
question leaves the clock running.

### 2. The theme

`src/timer-theme.tsx` takes the NHS theme, replaces two of its components and registers the extension:

```tsx
export const theme = {
  ...baseTheme,      // @formbox/nshuk-theme
  GroupScaffold,     // countdown + lock for a timed group
  QuestionScaffold,  // countdown + lock for a timed question
  customExtensions: {
    ...baseTheme.customExtensions,
    timeLimit: { target: 'item', url: TIME_LIMIT, repeats: false, extract: parseTimeLimit },
  },
};
```

The renderer reads the extension and passes its value to the components as `customExtensions.timeLimit`. A
component that gets one wraps the base component with the countdown, and disables the inputs with a
`<fieldset disabled>` when the item is locked. See [Custom extensions](https://github.com/HealthSamurai/formbox-renderer/blob/master/packages/theme/doc/index.md#custom-extensions)
in the theme docs.

### 3. The host app

The page that renders the form passes the timer state and two callbacks through the `TimerHost` context:

```tsx
<TimerHost.Provider value={{ timings, onTiming: () => save(), onTimeUp: (linkId) => endQuestionnaire(linkId) }}>
  <Renderer fhirVersion="r4" questionnaire={questionnaire} theme={theme} defaultQuestionnaireResponse={saved} onChange={save} />
</TimerHost.Provider>
```

`onTimeUp` is where "the patient is redirected out of the questionnaire" happens; here it shows the end screen.

### 4. Timings in the response

When a clock starts or stops, the time is saved in the QuestionnaireResponse as a root extension:

```json
{
  "url": "https://example.org/demo/timing",
  "extension": [
    { "url": "linkId", "valueString": "task-a" },
    { "url": "start", "valueDateTime": "2026-12-15T10:00:00.000Z" },
    { "url": "finish", "valueDateTime": "2026-12-15T10:00:21.000Z" }
  ]
}
```

`finish` is there only if the patient moved on in time. The extension sits on the response root because an item with
no answers is not in the response. A draft opened later continues the same clocks, and the trial data shows how long
each part took. `src/timings.ts` reads and writes it.

## Files

| File | What it is |
|---|---|
| `src/timer-theme.tsx` | The theme: extension, countdown, lock, skip |
| `src/timer-theme.css` | Countdown styles, in NHS colours |
| `src/timings.ts` | Start and finish times in the QuestionnaireResponse |
| `src/questionnaire.ts` | The demo questionnaire |
| `src/main.tsx` | The demo page: renderer, saving, end screen, side panel |

## Before production

- **Server-side enforcement.** The browser keeps time and locks the answers, so a determined user can bypass both.
  For a trial, have the server stamp the start time and reject answers saved after the deadline, on `$save` and
  `$submit`.
- **Required questions.** The skip presses the theme's **Continue**, so a required question left empty stops it.
  Keep questions in timed items optional, or move the skip into the theme.
- **Reload position.** After a reload the NHS theme starts again from the first question; the clocks and answers
  are kept.
- **Forms Builder.** The builder does not know this extension; add it in the item's JSON.

## Links

- [Formbox Renderer](https://github.com/HealthSamurai/formbox-renderer): source, themes, [live demo](https://healthsamurai.github.io/formbox-renderer/)
- [Building a custom theme](https://github.com/HealthSamurai/formbox-renderer/blob/master/packages/theme/doc/index.md)
- [Formbox documentation](https://www.health-samurai.io/docs/formbox)
