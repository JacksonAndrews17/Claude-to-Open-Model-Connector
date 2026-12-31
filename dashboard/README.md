# The workshop floor

One page that shows what each local worker is doing, what waits for approval, and what Claude received. It reads `floor_status` and `floor_events` only, which hold counts, times and IDs.

| File | Holds |
|---|---|
| `floor.js` | Turns events into the floor's state and plain-English history |
| `sources.js` | Replay, the local server, and Claude's connection |
| `art.js`, `app.js`, `style.css`, `page.html` | Drawings, page and controls |
| `about.html` | The guide and setup sections. The local page leaves out everything inside `data-public` |
| `local-workers-floor.html` | **The built page.** Don't edit it. Run `npm run build:dashboard` |

## Where the data comes from

| Source | When | Refresh |
|---|---|---|
| Demo | Anywhere. Uses [`demo-run.jsonl`](../fixtures/demo-run.jsonl), a scripted run with invented files | Plays by itself |
| Saved log | Choose any `events.jsonl`. It is read in the page and not uploaded | Plays by itself |
| Local page | `/floor` on your own computer, from [`serve.ts`](../src/dashboard/serve.ts) | Every second |
| Claude artifact | A Live button appears for the artifact's owner inside the Claude app. **Not tested yet** | Every 30 seconds |

Any program running on the same computer can read the local page. It shows job names and counts, never file names or contents.

## Publish it as a Claude artifact

1. Ask Claude: "Publish `dashboard/local-workers-floor.html` as an artifact, unchanged."
2. For live data, also ask it to declare the `mcp` capability for `host:local-workers` and `host:Local_Workers`, with only `floor_status` and `floor_events`.
3. Open the artifact and use Share to choose who can see it.

Other people always see the demo. The live connection works only for the owner.
