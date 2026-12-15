import type { QuestionnaireOf } from '@formbox/renderer';
import { TIME_LIMIT } from './timer-theme';

const timeLimit = (seconds: number, onExpire: 'next' | 'end') => ({
  url: TIME_LIMIT,
  extension: [
    { url: 'seconds', valueInteger: seconds },
    { url: 'onExpire', valueCode: onExpire },
  ],
});
const word = (linkId: string, text: string) => ({ linkId, text, type: 'string' as const });

// Synthetic questionnaire: an untimed section with one timed question, a timed section that moves on, a timed section that ends the form.
export const questionnaire: QuestionnaireOf<'r4'> = {
  resourceType: 'Questionnaire',
  status: 'active',
  url: 'https://example.org/demo/Questionnaire/timed-recall',
  title: 'Timed recall task',
  item: [
    {
      linkId: 'intro',
      text: 'Before you start',
      type: 'group',
      item: [
        {
          linkId: 'intro-text',
          type: 'display',
          text: 'The next question and the two tasks after it are timed. A clock starts when its first question opens. When it runs out, the answers are locked.',
        },
        { linkId: 'sleep', text: 'Hours slept last night', type: 'integer' },
        {
          linkId: 'serial-7',
          text: 'Count back from 100 in sevens. What is the third number? (15 s)',
          type: 'integer',
          extension: [timeLimit(15, 'next')],
        },
      ],
    },
    {
      linkId: 'task-a',
      text: 'Task A: name an animal for each letter (30 s, then the next task)',
      type: 'group',
      extension: [timeLimit(30, 'next')],
      item: [word('a-b', 'B…'), word('a-c', 'C…'), word('a-d', 'D…')],
    },
    {
      linkId: 'task-b',
      text: 'Task B: name a city for each letter (20 s, then the form ends)',
      type: 'group',
      extension: [timeLimit(20, 'end')],
      item: [word('b-l', 'L…'), word('b-m', 'M…'), word('b-p', 'P…')],
    },
    {
      linkId: 'feedback',
      text: 'Feedback',
      type: 'group',
      item: [{ linkId: 'difficulty', text: 'How hard was it?', type: 'text' }],
    },
  ],
};
