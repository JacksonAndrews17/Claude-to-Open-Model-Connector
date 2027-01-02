/**
 * Stand-ins for the parts that plan, score, save and keep jobs with steps. They give fixed answers
 * in the agreed shapes, so the window and the guidance can be built before the real parts are there.
 * Every name and number is made up. For tests and for trying screens only: never shipped.
 */
import { KeptJob, LwError, Steps } from '../contract/index.ts';
import type { Helper, KeptJobs, KindScore, Mark, PlannedStep, Saver, SaveAs, Scores, Step, Work, WorkJob, WorkResult } from '../contract/index.ts';

const SCORES: KindScore[] = [
  { kind: 'copy', right: 0.95, low: 0.76, high: 0.99, basis: 'short_check', tasks: 20, when: '2027-01-01', suggestion: 'good' },
  { kind: 'sort', right: 0.85, low: 0.64, high: 0.95, basis: 'short_check', tasks: 20, when: '2027-01-01', suggestion: 'check_more' },
  { kind: 'judge', right: 0.5, low: 0.3, high: 0.7, basis: 'short_check', tasks: 20, when: '2027-01-01', suggestion: 'better_elsewhere' },
  { kind: 'write', right: 0.5, low: 0.1, high: 0.9, basis: 'guess', tasks: 0, suggestion: 'not_tried' },
  { kind: 'check', right: 0.5, low: 0.1, high: 0.9, basis: 'guess', tasks: 0, suggestion: 'not_tried' },
];
export function standInScores(): Scores & { marks: Parameters<Scores['mark']>[0][] } {
  const marks: Parameters<Scores['mark']>[0][] = [];
  const own: KindScore = { kind: 'copy', right: 0.95, low: 0.76, high: 0.99, basis: 'own_files', tasks: 20, when: '2027-01-01', suggestion: 'good' };
  return { marks, forPerson: () => [own, ...SCORES.slice(1)], forClaude: () => SCORES, mark(m) { marks.push(m) } };
}

export function standInSaver(): Saver & { saved: { job_id: string; as: SaveAs; name: string }[] } {
  const saved: { job_id: string; as: SaveAs; name: string }[] = [];
  return {
    saved,
    choices: r => r.documents.length ? [{ as: 'document_each', format: 'docx' }, { as: 'one_document', format: 'docx' }] : [{ as: 'table', format: 'xlsx' }, { as: 'table', format: 'csv' }],
    async save(r, as, name) {
      saved.push({ job_id: r.job_id, as, name });
      const files = as.as === 'document_each' ? r.documents.map(d => `${d.title}.${as.format}`) : [`${name}.${as.format}`];
      return { folder: '/made-up/Halfdoor finished copies', files, gaps: r.documents.reduce((n, d) => n + d.gaps.length, 0), failed: r.failures.length };
    },
  };
}

export function standInKeptJobs(): KeptJobs {
  let last = 0;
  const kept: KeptJob[] = [];
  return {
    list: () => [...kept],
    keep(j) { const k = KeptJob.parse({ ...j, id: `kept_${++last}` }); kept.push(k); return k },
    remove(id) { const at = kept.findIndex(k => k.id === id); if (at >= 0) kept.splice(at, 1) },
  };
}

/** One of each thing a step can be: copied by the model, worked out and checked by code, sorted, and left to the person. */
export const SAMPLE_STEPS: Step[] = Steps.parse([
  { id: 'details', title: 'Copy the sender, the total and the parts of each bill', kind: 'copy', instruction: 'Write down who the bill is from, its total and each amount in it.', output_schema: { type: 'object', properties: { from: { type: 'string' }, total: { type: 'number' }, parts: { type: 'number' } }, required: ['from', 'total'] } },
  { id: 'group', title: 'Say what each bill is for', kind: 'sort', uses: ['file', 'details'], instruction: 'Is this for the building, for supplies or for travel?', output_schema: { type: 'object', properties: { group: { enum: ['building', 'supplies', 'travel'] } }, required: ['group'] } },
  { id: 'table', title: 'Put both together', kind: 'copy', uses: ['details', 'group'], code: { do: 'join', left: 'details', right: 'group' } },
  { id: 'adds_up', title: 'Check that the parts add up to the total', kind: 'check', uses: ['details'], code: { do: 'compare', left: { step: 'details', field: 'parts' }, is: '=', right: { step: 'details', field: 'total' }, within: 0.01 } },
  { id: 'decide', title: 'Decide which bills to question', kind: 'judge', helper: 'person', uses: ['table'], instruction: 'Look at the bills that do not add up.' },
]);

const BILLS = [['alder.pdf', 'Alder Supplies', 120.5, 120.5, 'supplies'], ['brook.pdf', 'Brook Roofing', 940, 910, 'building'], ['cedar.pdf', 'Cedar Cabs', 31.2, 31.2, 'travel']] as const;

/** Work with three jobs: one to start, one finished with a table, one finished with letters. Buttons change what it says, and nothing else happens. */
export function standInWork(): Work {
  const score = (s: Step) => SCORES.find(x => x.kind === s.kind)!;
  const plan = (steps: Step[]): PlannedStep[] => steps.map(s => {
    const suggested: Helper = s.code ? 'code' : score(s).suggestion === 'better_elsewhere' ? 'claude' : 'local';
    return { ...s, who: s.helper ?? suggested, suggested, chosen_by: s.helper ? 'claude' : 'halfdoor', ...(!s.code && { score: score(s) }), can: s.code ? ['code'] : ['local', 'claude', 'person'] };
  });
  const base = { source: 'docs', mode: 'private', results_to: 'person', failed: 0, doubtful: 0, done: 0, unsaved: false, most_rounds: 1 } as const;
  const jobs: WorkJob[] = [
    { ...base, job_id: 'job_3', title: 'Sort this year\'s bills', state: 'to_start', steps: plan(SAMPLE_STEPS), output: 'table', files: 48, marked: {}, rounds: {} },
    { ...base, job_id: 'job_2', title: 'Sort this year\'s bills', trial: 4, state: 'done', steps: plan(SAMPLE_STEPS), output: 'table', files: 4, done: 3, failed: 1, doubtful: 1, unsaved: true, marked: {}, rounds: {} },
    {
      ...base, job_id: 'job_1', title: 'Write a reminder for each late bill', state: 'done', output: 'letter', files: 1, done: 1, doubtful: 1, unsaved: true, marked: {}, rounds: {},
      steps: plan(Steps.parse([
        { id: 'details', title: 'Copy the name and the amount', kind: 'copy', instruction: 'Who owes how much?', output_schema: { type: 'object', properties: { name: { type: 'string' }, owes: { type: 'number' } } } },
        { id: 'letter', title: 'Fill in the letter', kind: 'write', uses: ['details'], code: { do: 'fill_template', of: 'details', template: 'Dear {{name}},\n\nYou still owe {{owes}}. Please pay by {{day}}.' } },
      ])),
    },
  ];
  const results = new Map<string, WorkResult>([
    ['job_2', {
      job_id: 'job_2', source: 'docs', mode: 'private', title: 'Sort this year\'s bills', model: 'fake-model', documents: [], empty: [],
      columns: [{ key: 'from', title: 'From', type: 'text' }, { key: 'total', title: 'Total', type: 'number' }, { key: 'parts', title: 'Parts', type: 'number' }, { key: 'group', title: 'Group', type: 'text' }],
      rows: BILLS.map(([file, from, total, parts, group], k) => ({
        unit_id: `u${k + 1}`, n: 0, file, values: { from, total, parts, group }, quotes: [from],
        doubts: total === parts ? [] : [{ step: 'adds_up', code: 'check_failed', why: 'The parts come to 910, and the total is 940.' }],
      })),
      failures: [{ unit_id: 'u4', file: 'damaged.pdf', why: 'unreadable_file' }],
    }],
    ['job_1', {
      job_id: 'job_1', source: 'docs', mode: 'private', title: 'Write a reminder for each late bill', model: 'fake-model', columns: [], rows: [], failures: [], empty: [],
      documents: [{ unit_id: 'u1', n: 0, file: 'dale.docx', title: 'dale', text: 'Dear Robin Dale,\n\nYou still owe 75. Please pay by {{day}}.', gaps: ['day'], quotes: ['Robin Dale'], doubts: [{ step: 'letter', code: 'gap', why: 'The day is not in the file.' }] }],
    }],
  ]);
  const job = (id: string) => { const j = jobs.find(x => x.job_id === id); if (!j) throw new LwError('unknown_job', 'That job is not here any more.'); return j };
  const result = (id: string) => { const r = results.get(id); if (!r) throw new LwError('bad_input', 'This job has no results yet.'); return r };
  return {
    jobs: () => structuredClone(jobs),
    result: id => structuredClone(result(id)),
    async source(id, unit) {
      const r = result(id), made = [...r.rows, ...r.documents].find(x => x.unit_id === unit);
      if (!made) throw new LwError('bad_input', 'That answer is not here any more.');
      const quote = made.quotes[0]!, text = `A made-up file.\n\nFrom: ${quote}\n\nThank you.`, start = text.indexOf(quote);
      return { text, marks: [{ start, end: start + quote.length }], left_out: [], unsure: [] };
    },
    assign(id, step, who) { const s = job(id).steps.find(x => x.id === step); if (!s?.can.includes(who)) throw new LwError('bad_input', 'That can\'t be done for this step.'); Object.assign(s, { who, chosen_by: 'person' }) },
    async start(id) { const j = job(id); if (j.state !== 'to_start') throw new LwError('bad_input', 'This job was started already.'); j.state = 'running' },
    async runAgain(id, files) {
      const j = job(id), job_id = `job_${jobs.length + 1}`, { trial: _, ...rest } = structuredClone(j);
      jobs.unshift({ ...rest, job_id, state: 'running', ...(files !== 'all' && { trial: files }), files: files === 'all' ? 48 : files, done: 0, failed: 0, doubtful: 0, unsaved: false, marked: {}, rounds: {} });
      return job_id;
    },
    async redo(id, units) { const j = job(id); for (const u of units) { if ((j.rounds[u] ?? 0) >= j.most_rounds) throw new LwError('bad_input', 'This was done again as often as it is likely to help.'); j.rounds[u] = (j.rounds[u] ?? 0) + 1 } },
    async countOthers(id, counted) { const r = result(id); if (r.other_kind) r.other_kind.counted = counted },
    async fill(id, _step, unit, n, values) { const w = result(id).rows.find(x => x.unit_id === unit && x.n === n); if (w) Object.assign(w, { values: { ...w.values, ...values }, edited: true }) },
    edit(id, unit, n, change) {
      const r = result(id);
      if ('text' in change) { const d = r.documents.find(x => x.unit_id === unit && x.n === n); if (d) Object.assign(d, { text: change.text, edited: true }) }
      else { const w = r.rows.find(x => x.unit_id === unit && x.n === n); if (w) Object.assign(w, { values: { ...w.values, ...change.values }, edited: true }) }
    },
    mark(id, unit, mark: Mark) { job(id).marked[unit] = mark },
    saved(id) { job(id).unsaved = false },
    stop(id) { const j = job(id); if (j.state === 'running' || j.state === 'to_start') j.state = 'stopped' },
    goOnline() {},
    discard(id) { jobs.splice(jobs.indexOf(job(id)), 1); results.delete(id) },
  };
}
