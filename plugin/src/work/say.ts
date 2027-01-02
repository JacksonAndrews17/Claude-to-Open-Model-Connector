/** What a code step does, in a sentence for the person who looks at the plan. */
import type { CodeStep, Value } from '../contract/index.ts';

const field = (f: string) => `“${f.replace(/[_-]+/g, ' ')}”`;
const words = (v: Value) => 'step' in v ? field(v.field) : typeof v.value === 'number' ? String(v.value) : `“${v.value}”`;
const list = (all: string[], and = 'and') => all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} ${and} ${all.at(-1)}`;
const IS = { '=': 'the same as', '!=': 'different from', '<': 'less than', '<=': 'at most', '>': 'more than', '>=': 'at least', yes: 'yes', no: 'no', stated: 'stated', not_stated: 'not stated' } as const;

export function sayCode(c: CodeStep): string {
  switch (c.do) {
    case 'sum': return `${c.field ? `Adds up ${field(c.field)}` : 'Counts the rows'}${c.by ? ` for each ${field(c.by)}` : ''}.`;
    case 'compare': return `Looks whether ${words(c.left)} is ${IS[c.is]} ${words(c.right)}${c.within ? `, give or take ${c.within}` : ''}.`;
    case 'date_difference': return `Counts the ${c.unit} from ${words(c.from)} to ${words(c.to)}.`;
    case 'shift_date': return `Works out the date ${words(c.by)}${'step' in c.by ? '' : ` ${c.unit}`} ${c.direction === 'later' ? 'after' : 'before'} ${words(c.from)}.${'step' in c.by || c.unit === 'months' || c.unit === 'years' ? ` If a month is too short, ${c.month_end === 'last_day' ? 'its last day counts' : 'the first day of the next one counts'}.` : ''}`;
    case 'conditions': return `Looks whether ${{ all: 'all of these hold', any: 'at least one of these holds', none: 'none of these holds' }[c.need]}: ${list(c.of.map(x => `${words(x.value)} is ${IS[x.is]}${x.to ? ` ${words(x.to)}` : ''}`))}. What is not stated is left open.`;
    case 'changes': {
      const to = c.against === 'earlier' ? `the one before it${c.order_by ? `, in order of ${field(c.order_by)}` : ''}` : 'step' in c.against ? 'an earlier step' : c.against.rows.length === 1 ? 'values written in the plan' : `a list of ${c.against.rows.length} written in the plan`;
      return `Compares ${list((c.fields.length ? c.fields : c.match).map(field))}${c.fields.length && c.match.length ? `, for the same ${list(c.match.map(field))},` : ''} with ${to}, and says what is the same, different, missing or new.`;
    }
    case 'duplicates': return `Finds rows with the same ${list(c.fields.map(field))}.`;
    case 'in_file': return `Looks whether ${list(c.fields.map(field))} ${c.fields.length > 1 ? 'stand' : 'stands'} in the file, word for word. Dates, times and amounts may be written another way.`;
    case 'sort_rows': return `Sorts by ${field(c.by)}, ${c.order === 'up' ? 'lowest' : 'highest'} first.`;
    case 'join': return `Puts two lists side by side${c.on ? `, matched by ${field(c.on)}` : ''}.`;
    case 'fill_template': return 'Fills the gaps in a fixed text.';
  }
}
