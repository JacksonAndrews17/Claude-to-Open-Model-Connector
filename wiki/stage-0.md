# Stage 0 findings

Tested on 31 December 2026 on one Mac, with invented files only. Claude Desktop 20.10192.1, Claude Code 2.1.282, Ollama 0.40.26.

| # | Question | Answer |
|---|---|---|
| 1 | Can an artifact call a local server through `host:NAME`? | **Open.** The test page is ready and needs the owner to press Allow. From the docs: only the artifact's owner can use a local server, only inside the Claude app, and automatic refresh is no faster than about every 30 seconds |
| 2 | Does that data pass through Anthropic? | **Assume yes.** The docs say the service sees which tool ran and not what was sent to it. They do not say the same about what comes back. Floor tools stay metadata only |
| 3 | Can the server open the approval page? | **Yes from Claude Code:** the page loaded in the default browser 0.1 seconds after the server asked. **Claude Desktop chat: not tested,** because adding a server means restarting the app |
| 4 | How many requests at once, and how fast? | See [Speed](#speed) |
| 5 | Which small model is good enough? | See [Speed](#speed) |
| 6 | Can we stop Claude opening a private folder directly? | **Partly. No single setting does it.** See below |

## Blocking the other routes to a private folder

One invented file, one `Read(...)` deny rule in Claude Code's settings.

| Route | With the deny rule |
|---|---|
| Claude Code's own Read tool | Blocked |
| `cat` in Claude Code's shell | Blocked |
| A short Python script in Claude Code's shell | **Read the file** |
| Another local server with file access (Desktop Commander) | **Read the file** |

Claude Code's shell sandbox adds denied folders to a list the operating system enforces, which should close the script route. We saw the folder on that list and did not test the block itself. The sandbox covers shell commands only, so it does nothing about other local servers.

**So setup must do three things:** add the deny rule, turn on the shell sandbox, and remove or restrict every other local server that can read files. `doctor` warns about the first and last. Even then, this lowers the risk and does not remove it.

## Also learned

- Claude Code starts its own copy of a local server and stops it on exit, which confirms the need for one shared background process.
- Claude Code negotiates the 2026-07-28 protocol. Older apps still open with `initialize`, and we answer both.
- Inside Claude Code's shell sandbox, a program cannot open a browser or listen on a local port. Our server is not affected, because Claude Code starts it outside the sandbox.

## Speed

Measured on a laptop with Ollama 0.40, invented contracts of about 2,900 characters each, and a context of 8,192 tokens. Another download was running at the time, so treat the times as rough.

| Model | At once | Files | Files per minute |
|---|---|---|---|
| qwen3.5:4b | 1 | 12 | 30 |
| qwen3.5:4b | 2 | 12 | 40 |
| qwen3.5:4b | 4 | 12 | 59 |
| qwen3.5:4b | 4 | 40 | 78 |

The same 40 files took 69 seconds when run through the built program and an MCP client, which is about 35 files per minute.

**Accuracy.** The task was to find every clause that allows ending the contract with less than 30 days notice.

| Model | Files fully right | Clauses found | Missed | Wrongly added |
|---|---|---|---|---|
| qwen3.5:4b | 31 of 40 | 35 of 39 | 4 | 5 |

- All four misses were in contracts with two such clauses. The model found the first and left out the second.
- All five wrong additions were clauses with 30 days or more.
- So a small model is good for a first pass that Claude or a person then checks. It is not good enough to rely on alone.

The larger model, qwen3.5:9b, has not been measured yet.

Measure your own with `node scripts/bench.ts --model <name> --parallel 4`.
