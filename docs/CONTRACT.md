# The contract

What the MCP server, dashboard, approval page and tests agree on. The code in
[`src/contract`](../src/contract) is the source of truth. This page explains it.

| File | Holds |
|---|---|
| [`common.ts`](../src/contract/common.ts) | Modes, approval levels, origin tags, IDs, error codes |
| [`events.ts`](../src/contract/events.ts) | Every event and its exact fields |
| [`tools.ts`](../src/contract/tools.ts) | The tools: inputs, outputs, hints and limits |
| [`receipt.ts`](../src/contract/receipt.ts) | The receipt |
| [`config.ts`](../src/contract/config.ts) | The settings file |

Every object is strict: an unknown field is an error. That is deliberate. A field nobody
agreed to is how private text would leak into the log.

## Event log

`events.jsonl` in the data folder. One JSON object per line, append-only. `seq` rises by
exactly 1 and carries on after a restart.

- Events hold counts, sizes, times and IDs. No file names in either mode, no contents, no
  instructions, no error text, no results.
- The only free text is `label` on `job.queued` and `text` on `claude.step`. Claude wrote
  both, and both go through the fixed redaction patterns first.
- `floor_status` and `floor_events` are never logged. A dashboard polling them would fill
  the log with its own reads.
- A reader must ignore event types it does not know, so types can be added later.

**Order you can rely on.** `job.queued`, then its `unit.queued` events, then `job.started`
before the first `unit.started`. A unit ends in one `unit.done` or `unit.failed`, or in
neither if its job was cancelled or the server restarted. A job ends in exactly one
`job.done`, `job.failed` or `job.cancelled`, and nothing about its units follows.

**When a job counts as failed.** `job.failed` means the job could not continue, or every
unit failed. If some units failed, the job is `job.done` with `totals.failed` above zero,
and readers must show that number.

**Sizes and times in private jobs.** Claude writes the instruction, so it could ask for one word
if a file mentions something and a page if it doesn't, then read the answer from its length.
Private events therefore leave out `chars_out` and `ms` on units and `chars` on held items, and
unit errors say only `withheld`. `gate.approved`, `gate.edited` and `gate.auto_released` carry
`chars`, because that text was released. The contract rejects an event that breaks this.
Two smaller channels remain: whether a unit failed, and when events happen. Stage 4 has to
close them or list them in `LIMITATIONS.md`.

**Added to the brief:** `server.started`, `floor.stopped` and `floor.resumed`. Without them
a dashboard cannot tell why running units vanished or that everything is on hold.

## Tools

Claude calls `start_job`, then `check_job` until `status` is `done`, `failed` or
`cancelled`. `check_job` returns when the job ends, when a page of results is full, or when
the wait runs out, whichever is first. It does not return for every single result, because
each call costs Claude tokens. Pass `next_after` back as `after`. While `more` is true there
is another page ready now. `failed_units` lists the first 100; `progress.failed` is the count.

- **`output_schema` describes one finding.** Each file returns a list of them, which may be
  empty. A file with no matching clause gives `items: []`, so the model is never forced to
  invent one.
- **Results are untrusted.** Each page carries a fixed `note` saying so, because file text
  can hold instructions aimed at Claude.
- **Page size** is 60,000 characters, to stay under Claude Code's default limit.
- **Errors** are `{"error": {"code", "message"}}` with `isError`. For a private folder the
  message is generic and names no file.
- **There is no approve tool and no tool that loosens a setting.**
- `open_page` opens the dashboard or the approval page on the person's screen. Claude gets no address.
- `stamp_copy` takes only a file already in the output folder and writes a new copy beside it.

## Status of a private job

- `running` while any unit is queued or running, even if some items already wait.
- `waiting_approval` once every unit has ended and at least one item still waits.
- `done` only when every item is settled: released, rejected or expired.
- `progress.waiting_approval` and `progress.withheld` count within `progress.done`, so units
  still add up. Claude must tell the person when `withheld` is above zero.

## Private folders

Every answer goes to the approval desk ([`src/private`](../src/private)) before Claude can have it.

- **The level in force** is the stricter of the settings file and what the person last confirmed on the approval page. A looser level in the file does nothing until confirmed. `bypass` in the file is ignored: it exists only in memory, with an end time.
- **Waiting text** is held in memory, never on disk, in events or in errors. Released results of private jobs are also in memory, so a restart ends the job and Claude cannot fetch them again.
- **Failures** say only `withheld`. The person sees the reason on the page.
- **The approval page** is on `127.0.0.1` at a port chosen at start. `local-workers review` opens it. Its address is never written down or returned to a caller.
- **The model** must be on this computer.

An `open` folder needs the person's confirmation before it can be used, because another program could edit the settings file. Until then it reports `needs_confirmation`.

## Data folder

`~/.local-workers`, or `LOCAL_WORKERS_HOME`. Readable only by the person's own account.

| File | Holds |
|---|---|
| `config.json` | Settings |
| `confirmed.json` | Folders and modes the person confirmed |
| `events.jsonl` | The event log |
| `jobs/` | Results of open-folder jobs, with origin tags. Private results are never written here |
| `roles/` | The person's own worker roles. Optional |
| `received.jsonl` | The exact text Claude received, with time, job and size |
| `receipts/` | One file per receipt |
| `run.sock` | How each Claude window reaches the background process |
| `daemon.lock` | Keeps a second background process from starting |
| `daemon.log` | Start-up and crash messages from the background process |
