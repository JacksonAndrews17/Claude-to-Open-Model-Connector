# The live view

Its colors, type and words follow [docs/STYLE.md](../docs/STYLE.md).

People work in the chat. Nothing here has to be open. There are three sizes of the same picture:

- **The card in the chat** (`halfdoor-floor-chat.html`). An [MCP App](https://modelcontextprotocol.io/extensions/apps/overview) that Claude's app draws beside a job. Beside a job it shows one sentence, four counts and at most two buttons: Review, and Show controls. When everything is decided it offers to tell Claude to continue, which sends one fixed sentence into the chat. Apps that don't draw such cards show Claude's words alone.
- **The controls** are the same page with more room: after Show controls, or when someone asks Claude to show Halfdoor, which opens beside the chat where the app allows it. They list the jobs, private jobs that stay with the person, kept jobs and how much Claude has received, with buttons to pause, stop and open things. What those buttons may do, and why, is in [docs/CONTRACT.md](../docs/CONTRACT.md) under "The live view inside Claude, and pause".
- **The live view** (`halfdoor-floor-3d.html`), a small workshop, for anyone who wants to look closer. It is described below.

What a card shows is kept with the conversation, so it uses only counts, and job names that Claude wrote or can list. It asks for news only while it is on the screen and something can still change. **It has been tested in a stand-in for the chat app, and not in Claude yet.**

## The live view window

One page where you follow each file, see what waits for review and what Claude received, and stop work. Everything in the scene can be clicked: folders, workers, numbered files, the review door and Claude. The side panel explains what you clicked and offers what you can do there.

It reads `floor_status` and `floor_events` only, which hold counts, times and IDs. So Claude's desk can say which folders Claude has file names from, but not list them. The demo lists them, because its files are invented.

| File | Holds |
|---|---|
| `floor.js` | Turns events into the floor's state and plain-English history |
| `play.js` | The playable demo: invented files, a pretend model and a pretend Claude |
| `sources.js` | Saved logs, the local server, and Claude's connection |
| `scene.js`, `three-parts.js` | The 3D workshop, and the parts of three.js it needs |
| `art.js`, `app.js`, `style.css`, `page.html`, `stage.html` | Flat drawings, controls and page. `stage.html` is shared with the landing page |
| `chat.js`, `chat-page.js`, `chat.css`, `chat.html` | The card in the chat |
| `about.html` | The guide and setup sections. The local page leaves out everything inside `data-public` |
| `halfdoor-floor-chat.html` | **Built.** The card, with no demo or guide |
| `halfdoor-floor-3d.html` | **Built.** The 3D page, for the artifact and the local page |
| `halfdoor-floor.html` | **Built.** The light page without three.js, for the plugin. The local page uses it when the 3D file is missing |

Don't edit the built files. Run `npm run build:dashboard`, which also builds the landing page in [`site`](../site) and its privacy page from [`PRIVACY.md`](../PRIVACY.md). Run it after changing that file.

## The two views

The 3D view draws a frame only when an event, a click or a resize changes something, so a quiet floor uses almost no power. Movement is off when the person's device asks for reduced motion. The simple view shows the same facts as flat drawings. The page switches to it by itself when a browser cannot draw 3D, and anyone can choose it.

## Where the data comes from

| Source | When | Refresh |
|---|---|---|
| Demo | Anywhere. You start a job, approve, edit or reject, and change settings. Nothing is real | At once |
| Saved log | On the public demo page, choose any `events.jsonl`. It is read in the page and not uploaded | Plays by itself |
| Local page | The Home screen of the Halfdoor app, in a sandboxed frame. Also `/floor` on your own computer, from [`serve.ts`](../src/dashboard/serve.ts) | Every second |
| Claude artifact | **Switched off** until someone has seen it work in the Claude app: `LIVE_BUTTON` in `app.js`. When on, a Live button appears for the artifact's owner and reconnects by itself next time | Every 30 seconds |

On your own computer the page shows only your work. The guide is folded away at the bottom. Before the first job it offers two sentences to copy into the chat.

## What you can do from it

| | Demo | Local page | Claude artifact |
|---|---|---|---|
| Follow files, workers and jobs | Yes | Yes | Yes |
| Cancel a job, stop everything | Pretend | Yes | No |
| Approve, edit, reject, change privacy | Pretend | Opens the review window | Opens the review window |

Approving never happens on the floor itself. Stopping and cancelling send nothing to Claude, so they need no code from the review window.

Any program running on the same computer can read the local page, and can stop or cancel jobs. It shows job names and counts, never file names or contents.

## Publish it as a Claude artifact

1. Ask Claude: "Publish `dashboard/halfdoor-floor-3d.html` as an artifact, unchanged."
2. For live data, also ask it to declare the `mcp` capability for `host:halfdoor` and `host:Halfdoor`, with only `floor_status`, `floor_events` and `open_page`.
3. Open the artifact and use Share to choose who can see it.

Other people always see the demo. The live connection works only for the owner.

## On the app's Home screen

The Halfdoor app shows this page in a sandboxed frame at `/floor?in=home`. Then only the scene is drawn. The frame cannot fetch or reach the app's page. It sends `{halfdoor: 1, id, read}` to the app and gets `{halfdoor: 1, id, data}` back. It also sends `{halfdoor: 1, ready: '3d' | 'simple'}` once, after the first picture, and `{halfdoor: 1, open}` when a click leads to one of the app's screens. Without 3D it shows the same four stops as the card in the chat.
