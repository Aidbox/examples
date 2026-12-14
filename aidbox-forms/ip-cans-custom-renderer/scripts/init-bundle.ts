// Generates the demo Questionnaires and sample responses into init-bundle.json,
// which Aidbox loads on startup. Run `bun run bundle` after changing this file.
import type {
  QuestionnaireItemOf,
  QuestionnaireOf,
  QuestionnaireResponseOf,
} from '@formbox/renderer';

type Version = '6-21' | '0-5';
type Item = { id: string; text: string; na?: boolean };
type Domain = {
  id: string;
  title: string;
  description: string;
  strengths?: boolean;
  items: Item[];
};

const needScale = [
  'No evidence',
  'History or suspicion; monitor',
  'Interferes with functioning; action needed',
  'Disabling, dangerous; immediate or intensive action needed',
];
const strengthScale = ['Centerpiece strength', 'Useful strength', 'Identified strength', 'No evidence'];

const domains: Record<Version, Domain[]> = {
  '6-21': [
    {
      id: 'ben',
      title: 'Behavioral/emotional needs',
      description:
        'Identifies behavioral health needs. Not a diagnostic tool. Ratings of 2 or 3 indicate action is needed.',
      items: [
        { id: 'ben-1', text: '1. Psychosis (thought disorder)' },
        { id: 'ben-2', text: '2. Impulsivity/hyperactivity' },
        { id: 'ben-3', text: '3. Depression' },
        { id: 'ben-4', text: '4. Anxiety' },
        { id: 'ben-5', text: '5. Oppositional' },
      ],
    },
    {
      id: 'str',
      title: 'Strengths',
      description:
        'Assets of the child or youth that support healthy development. Strengths are not the opposite of needs; 0 is a centerpiece strength.',
      strengths: true,
      items: [
        { id: 'str-32', text: '32. Family strengths' },
        { id: 'str-33', text: '33. Interpersonal' },
        { id: 'str-34', text: '34. Educational setting', na: true },
        { id: 'str-35', text: '35. Talents and interests' },
      ],
    },
  ],
  '0-5': [
    {
      id: 'ec',
      title: 'Early childhood: challenges',
      description:
        'Rate within the child’s age and development. This is a synthetic subset for demonstrating the workflow.',
      items: [
        { id: 'ec-1', text: 'EC1. Impulsivity/hyperactivity' },
        { id: 'ec-2', text: 'EC2. Depression' },
        { id: 'ec-3', text: 'EC3. Anxiety' },
        { id: 'ec-5', text: 'EC5. Attachment difficulties' },
        { id: 'ec-9', text: 'EC9. Sleep (12 months to 5 years)', na: true },
      ],
    },
    {
      id: 'ecs',
      title: 'Early childhood: strengths',
      description: 'Assets of the child and family that support development; 0 is a centerpiece strength.',
      strengths: true,
      items: [
        { id: 'ecs-25', text: 'EC25. Family strengths' },
        { id: 'ecs-26', text: 'EC26. Interpersonal' },
        { id: 'ecs-29', text: 'EC29. Relationship permanence' },
        { id: 'ecs-30', text: 'EC30. Playfulness' },
      ],
    },
  ],
};

const VERSION = '2.0-demo';
const system = 'https://example.org/demo/CodeSystem/ip-cans-rating';
const ordinal = 'http://hl7.org/fhir/StructureDefinition/ordinalValue';
const weight = 'http://hl7.org/fhir/StructureDefinition/itemWeight';
const control = 'http://hl7.org/fhir/StructureDefinition/questionnaire-itemControl';

const itemControl = (code: string) => ({
  url: control,
  valueCodeableConcept: { coding: [{ system: 'http://hl7.org/fhir/questionnaire-item-control', code }] },
});
// Read by the theme in src/demo-theme.tsx (customExtensions).
const demoFlag = (name: string) => ({ url: `https://example.org/demo/${name}`, valueBoolean: true });
const expr = (expression: string) => ({
  extension: [
    {
      url: 'http://hl7.org/fhir/StructureDefinition/cqf-expression',
      valueExpression: { language: 'text/fhirpath', expression },
    },
  ],
});
const help = (linkId: string, text: string): QuestionnaireItemOf<'r4'> => ({
  linkId,
  type: 'display',
  text,
  extension: [itemControl('help')],
});
const legend = (strengths?: boolean, na?: boolean) =>
  (strengths ? strengthScale : needScale).map((text, n) => `${n} = ${text}`).join('\n') +
  (na ? '\nN/A = Not applicable' : '');
// Carry-over, evaluated by Aidbox $populate (called with only `subject`): `previous` is the patient's
// latest response to this Questionnaire, found with an x-fhir-query. Aidbox puts the found resources,
// not a Bundle, into the variable.
const previousResponse = (questionnaire: string) => ({
  url: 'http://hl7.org/fhir/StructureDefinition/variable',
  valueExpression: {
    name: 'previous',
    language: 'application/x-fhir-query',
    expression: `QuestionnaireResponse?subject={{%subject.reference}}&questionnaire=${questionnaire}&_sort=-_lastUpdated&_count=1`,
  },
});
const previous = (linkId: string) =>
  `%previous.first().repeat(item | answer.item).where(linkId = '${linkId}').answer.value`;
const initial = (expression: string) => ({
  url: 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-initialExpression',
  valueExpression: { language: 'text/fhirpath', expression },
});
const CARRIED_OVER = 'Carried over from previous assessment.';

const calculated = (linkId: string, text: string, expression: string): QuestionnaireItemOf<'r4'> => ({
  linkId,
  type: 'integer',
  text,
  readOnly: true,
  extension: [
    {
      url: 'http://hl7.org/fhir/uv/sdc/StructureDefinition/sdc-questionnaire-calculatedExpression',
      valueExpression: { language: 'text/fhirpath', expression },
    },
  ],
});
// The renderer exposes answer-option ordinalValue as itemWeight in expression snapshots.
const weights = (domainId: string) =>
  `%resource.item.where(linkId = '${domainId}').item.where(linkId.endsWith('-rating')).answer.extension.where(url = '${weight}').value`;

function makeQuestionnaire(version: Version): QuestionnaireOf<'r4'> {
  const [needs, strengths] = domains[version];
  const totals = [
    calculated('total-needs', 'Total needs', `${weights(needs.id)}.aggregate($this + $total, 0)`),
    calculated('total-strengths', 'Total strengths', `${weights(strengths.id)}.aggregate($this + $total, 0)`),
    calculated('actionable', 'Actionable (2 or 3)', `${weights(needs.id)}.where($this >= 2).count()`),
  ];
  return {
    resourceType: 'Questionnaire',
    id: `demo-ip-cans-${version}`,
    url: `https://example.org/demo/Questionnaire/ip-cans-${version}`,
    version: VERSION,
    status: 'draft',
    title: `IP-CANS ${version} · Synthetic demo subset`,
    extension: [previousResponse(`https://example.org/demo/Questionnaire/ip-cans-${version}|${VERSION}`)],
    item: [
      ...domains[version].map(
        (domain): QuestionnaireItemOf<'r4'> => ({
          linkId: domain.id,
          type: 'group',
          text: domain.title,
          extension: [demoFlag('rating-table')],
          item: [
            ...domain.items.map(
              (item): QuestionnaireItemOf<'r4'> => ({
                linkId: `${item.id}-rating`,
                type: 'choice',
                text: item.text,
                required: true,
                extension: [itemControl('radio-button'), initial(previous(`${item.id}-rating`))],
                // N/A first, then 0-3; src/demo-theme.tsx relies on this order.
                answerOption: [
                  ...(item.na ? [{ valueCoding: { system, code: 'NA', display: 'N/A' } }] : []),
                  ...[0, 1, 2, 3].map((n) => ({
                    valueCoding: { system, code: String(n), display: String(n) },
                    extension: [{ url: ordinal, valueDecimal: n }],
                  })),
                ],
                item: [
                  {
                    linkId: `${item.id}-note`,
                    type: 'text',
                    text: 'Assessment note',
                    required: false,
                    // Carried-over ratings get a note saying so, followed by the previous note.
                    extension: [
                      initial(
                        `iif(${previous(`${item.id}-rating`)}.exists(), '${CARRIED_OVER}' + iif(${previous(`${item.id}-note`)}.exists(), ' ' + ${previous(`${item.id}-note`)}, ''), {})`,
                      ),
                    ],
                    // Required when the rating is 2 or 3.
                    _required: expr(
                      `%resource.item.where(linkId = '${domain.id}').item.where(linkId = '${item.id}-rating').answer.extension.where(url = '${weight}').value >= 2`,
                    ),
                  },
                  help(`${item.id}-legend`, legend(domain.strengths, item.na)),
                ],
              }),
            ),
            help(`${domain.id}-legend`, `${domain.description}\n\n${legend(domain.strengths)}`),
          ],
        }),
      ),
      {
        linkId: 'summary',
        type: 'group',
        text: 'Summary',
        // Drawn as cards by the theme.
        extension: [demoFlag('summary-cards')],
        item: totals,
      },
    ],
  };
}

export const questionnaires = { '6-21': makeQuestionnaire('6-21'), '0-5': makeQuestionnaire('0-5') };

// Sample answers for the 6-21 form; the 0-5 sample starts empty.
const sampleRatings: Record<string, string> = {
  'ben-1': '0',
  'ben-2': '1',
  'ben-3': '2',
  'ben-4': '3',
  'ben-5': '0',
  'str-32': '1',
  'str-33': '2',
  'str-34': 'NA',
  'str-35': '0',
};
const sampleNotes: Record<string, string> = {
  'ben-3': 'Withdrawn from friends; school counselor involved.',
};

export const PATIENT = { resourceType: 'Patient', id: 'ip-cans-demo-patient', name: [{ given: ['Alex'], family: 'Demo' }] };

export function seed(version: Version): QuestionnaireResponseOf<'r4'> {
  const ratings = version === '6-21' ? sampleRatings : {};
  return {
    resourceType: 'QuestionnaireResponse',
    id: `ip-cans-demo-seed-${version}`,
    status: 'in-progress',
    subject: { reference: `Patient/${PATIENT.id}` },
    questionnaire: `${questionnaires[version].url}|${VERSION}`,
    item: domains[version].map((domain) => ({
      linkId: domain.id,
      item: domain.items.map((item) => {
        const code = ratings[item.id];
        const note = sampleNotes[item.id];
        if (code === undefined) return { linkId: `${item.id}-rating` };
        return {
          linkId: `${item.id}-rating`,
          answer: [
            {
              valueCoding: { system, code, display: code === 'NA' ? 'N/A' : code },
              ...(code === 'NA' ? {} : { extension: [{ url: ordinal, valueDecimal: Number(code) }] }),
              ...(note ? { item: [{ linkId: `${item.id}-note`, answer: [{ valueString: note }] }] } : {}),
            },
          ],
        };
      }),
    })),
  };
}

if (import.meta.main) {
  // Default Forms config: registers /preview as a custom renderer in Forms Builder.
  const sdcConfig = {
    resourceType: 'SDCConfig',
    id: 'ip-cans-demo',
    name: 'ip-cans-demo',
    default: true,
    builder: { 'custom-renderers': [{ name: 'IP-CANS custom theme', url: 'http://localhost:8080/preview' }] },
  };
  const resources = [
    sdcConfig,
    PATIENT,
    ...Object.values(questionnaires),
    ...(['6-21', '0-5'] as const).map(seed),
  ];
  const bundle = {
    resourceType: 'Bundle',
    type: 'transaction',
    entry: resources.map((resource) => ({
      request: { method: 'PUT', url: `/${resource.resourceType}/${resource.id}` },
      resource,
    })),
  };
  await Bun.write(new URL('../init-bundle.json', import.meta.url), JSON.stringify(bundle, null, 2) + '\n');
  console.log('Wrote init-bundle.json');
}
