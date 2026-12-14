// IP-CANS theme: @formbox/hs-theme with a rating table built from standard components.
//
// A domain group with the ratingTable extension draws the column header, and each
// question in it (radio-button control) is drawn as one row by QuestionScaffold,
// AnswerList, AnswerScaffold and RadioButtonList below. The note item nested in the
// answer arrives as AnswerScaffold children and opens under the row.
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { theme as baseTheme } from '@formbox/hs-theme';
import { ToggleGroup, ToggleGroupItem } from '@health-samurai/react-components';
import type {
  AnswerListProperties,
  AnswerScaffoldProperties,
  NumberInputProperties,
  GroupScaffoldProperties,
  QuestionScaffoldProperties,
  RadioButtonListProperties,
  TextAreaProperties,
} from '@formbox/theme';
import './demo-theme.css';

// Must match the answerOption order in scripts/init-bundle.ts: [N/A,] 0, 1, 2, 3.
const COLUMNS = ['N/A', '0', '1', '2', '3'];

type Row = {
  rating: number | undefined;
  setRating: (rating: number | undefined) => void;
  rate: { current?: (rating: number) => void };
  open: boolean;
};

// Set inside a ratingTable group.
const TableContext = createContext(false);
// Set inside a summaryCards group: its calculated questions are drawn as cards.
const SummaryContext = createContext(false);
// Set for the row's own AnswerList/AnswerScaffold/RadioButtonList; reset to
// undefined around the note so its components render as usual.
const RowContext = createContext<Row | undefined>(undefined);
// Lets the note's TextArea tell the row whether a note is filled in.
const NoteContext = createContext<((filled: boolean) => void) | undefined>(undefined);

function RatingRow({ linkId, header, children, errors }: QuestionScaffoldProperties) {
  const [rating, setRating] = useState<number>();
  const [hasNote, setHasNote] = useState(false);
  const rate = useRef<(rating: number) => void>(undefined);
  // The note's _required expression: rating 2 or 3.
  const noteRequired = rating !== undefined && rating >= 2;
  const [open, setOpen] = useState(noteRequired);
  useEffect(() => {
    if (noteRequired) setOpen(true);
  }, [noteRequired]);

  const missingNote = noteRequired && !hasNote;
  const label = missingNote ? 'Add note (required)' : hasNote ? 'View note' : 'Add note';
  const rowRef = useRef<HTMLDivElement>(null);

  function toggle() {
    setOpen(!open);
    if (!open) requestAnimationFrame(() => rowRef.current?.querySelector('textarea')?.focus());
  }

  return (
    <RowContext.Provider value={{ rating, setRating, rate, open }}>
      <NoteContext.Provider value={setHasNote}>
        <div
          ref={rowRef}
          className="rating-row"
          data-linkid={linkId}
          data-rating={rating}
          tabIndex={0}
          onKeyDown={(event) => {
            const target = event.target as HTMLElement;
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            if (target.closest('textarea, input:not([type=radio])')) return;
            if (/^[0-3]$/.test(event.key)) {
              event.preventDefault();
              rate.current?.(Number(event.key));
            }
          }}
        >
          <div className="rating-label">
            {header}
            <button
              type="button"
              className={missingNote ? 'note-button missing' : hasNote ? 'note-button filled' : 'note-button'}
              title={label}
              aria-label={label}
              aria-expanded={open}
              onClick={toggle}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 20h4L18.5 9.5a2.83 2.83 0 0 0-4-4L4 16v4" />
                <path d="m13.5 6.5 4 4" />
              </svg>
            </button>
          </div>
          {children}
          <div className="rating-errors">{errors}</div>
        </div>
      </NoteContext.Provider>
    </RowContext.Provider>
  );
}

function QuestionScaffold(props: QuestionScaffoldProperties) {
  const row = useContext(RowContext);
  const table = useContext(TableContext);
  const summary = useContext(SummaryContext);
  if (table && !row) return <RatingRow {...props} />;
  if (summary) {
    return (
      <div className="summary-card" data-linkid={props.linkId}>
        <div className="summary-label">{props.header}</div>
        <div className="summary-value">{props.children}</div>
      </div>
    );
  }
  const Base = baseTheme.QuestionScaffold;
  return <Base {...props} />;
}

function AnswerList(props: AnswerListProperties) {
  const row = useContext(RowContext);
  if (row) return <>{props.children}</>;
  const Base = baseTheme.AnswerList;
  return <Base {...props} />;
}

function AnswerScaffold(props: AnswerScaffoldProperties) {
  const row = useContext(RowContext);
  if (!row) {
    const Base = baseTheme.AnswerScaffold;
    return <Base {...props} />;
  }
  return (
    <>
      <div className="rating-control">{props.control}</div>
      <TableContext.Provider value={false}>
        <RowContext.Provider value={undefined}>
          <div className="rating-detail" hidden={!row.open}>
            {props.children}
            {props.errors}
          </div>
        </RowContext.Provider>
      </TableContext.Provider>
    </>
  );
}

function RadioButtonList(props: RadioButtonListProperties) {
  const row = useContext(RowContext);
  // Rows without N/A have only 0-3: their first option sits in the second column.
  const skip = COLUMNS.length - props.options.length;
  const column = (i: number) => COLUMNS[i + skip];
  const index = props.options.findIndex((option) => option.token === props.selectedOption?.token);
  const rating = index >= 0 && column(index) !== 'N/A' ? Number(column(index)) : undefined;
  useEffect(() => {
    if (!row) return;
    row.setRating(rating);
    row.rate.current = (value) => {
      const option = props.options[COLUMNS.indexOf(String(value)) - skip];
      if (option && !option.disabled && !props.disabled) props.onChange(option.token);
    };
  });
  if (!row) {
    const Base = baseTheme.RadioButtonList;
    return <Base {...props} />;
  }
  const selected = props.selectedOption?.token ?? '';
  return (
    <ToggleGroup
      type="single"
      id={props.id}
      className={skip ? 'rating-buttons no-na' : 'rating-buttons'}
      value={selected}
      // Clicking the selected button again clears the answer.
      onValueChange={(token) => props.onChange(token || undefined)}
      disabled={props.disabled}
      aria-labelledby={props.ariaLabelledBy}
      aria-describedby={props.ariaDescribedBy}
    >
      {props.options.map((option, i) => (
        <ToggleGroupItem key={option.token} value={option.token} disabled={option.disabled} className="rating-button">
          {column(i)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function TextArea(props: TextAreaProperties) {
  const reportNote = useContext(NoteContext);
  const filled = props.value.trim() !== '';
  useEffect(() => reportNote?.(filled), [reportNote, filled]);
  const Base = baseTheme.TextArea;
  return <Base {...props} />;
}

function GroupScaffold(props: GroupScaffoldProperties) {
  const Base = baseTheme.GroupScaffold;
  let children: ReactNode = props.children;
  if (props.customExtensions?.ratingTable) {
    children = (
      <>
        <div className="rating-row rating-head" aria-hidden="true">
          <span>Item</span>
          <div className="rating-cells">
            {COLUMNS.map((column) => (
              <span key={column}>{column}</span>
            ))}
          </div>
        </div>
        <TableContext.Provider value={true}>{props.children}</TableContext.Provider>
      </>
    );
  } else if (props.customExtensions?.summaryCards) {
    children = (
      <div className="summary-cards">
        <SummaryContext.Provider value={true}>{props.children}</SummaryContext.Provider>
      </div>
    );
  } else {
    return <Base {...props} />;
  }
  return (
    <section className="domain-panel">
      <Base {...props}>{children}</Base>
    </section>
  );
}

// Calculated totals in the summary render as plain numbers.
function NumberInput(props: NumberInputProperties) {
  const summary = useContext(SummaryContext);
  if (summary) {
    return (
      <output id={props.id} aria-labelledby={props.ariaLabelledBy} aria-live="polite">
        {props.value ?? 0}
      </output>
    );
  }
  const Base = baseTheme.NumberInput;
  return <Base {...props} />;
}

const DEMO = 'https://example.org/demo';
const flag = (url: string) => ({
  target: 'item' as const,
  url,
  repeats: false as const,
  extract: (extension: { valueBoolean?: boolean }) => extension.valueBoolean === true,
});

export const theme = {
  ...baseTheme,
  QuestionScaffold,
  AnswerList,
  AnswerScaffold,
  RadioButtonList,
  TextArea,
  GroupScaffold,
  NumberInput,
  customExtensions: {
    ...baseTheme.customExtensions,
    ratingTable: flag(`${DEMO}/rating-table`),
    summaryCards: flag(`${DEMO}/summary-cards`),
  },
};
