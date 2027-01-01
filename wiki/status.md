# Status

| Stage | State |
|---|---|
| 0. Prove the unknowns | Mostly done. See [findings](stage-0.md) |
| 1. Contract | Done. The sample run replays and tests pass with no real model |
| 2. Open mode | Done. A 40-file job, cancelling and losing the model all work on a real local model. See [speed and accuracy](stage-0.md#speed) |
| 3. Dashboard | Built. The demo, saved logs and the local page work. Not yet tried: the live connection inside the Claude app, and a non-technical reader. See [dashboard](../dashboard/README.md) |
| 4. Private mode | Built. Every leak test in the brief passes on a fake model. On a real 4B model on a Mac, 18 of 164 planted details got past redaction at `auto`, and 10 with the extra privacy check. The 11 we published before came from older code on Linux. See [the measurement](stage-0.md#what-gets-past-redaction). Also built: per-folder [choices of what Claude can see](../docs/PRIVATE-FOLDERS.md#choose-what-claude-can-see) |
| 5. Share it | Built: plugin, desktop file, document notes, README, privacy policy and [submission answers](../packaging/SUBMIT.md). The desktop file works in the Claude app on one Mac, including approve and reject. The plugin installs cleanly in Claude Code on Linux with a stand-in model. See [what has been tested](../README.md#what-has-been-tested) |

**0.6.0, being built.** Jobs with several steps: eight ready-made ones, kept jobs and Claude's guidance are in. Eight fresh Claude sessions turned eight different requests (flat repairs, research abstracts, school reports, food bank deliveries, a legal chronology, builders' quotes, a counsellor's notes, job applications) into steps `start_job` accepts, with stand-in answers and no model. The ready-made jobs run from start to end in the engine, on a stand-in model that makes no mistakes. The Jobs screens (plan, trial, run, results, saving, keeping) are in the window. They were walked through in Chromium with invented files, and Claude playing a beginner reviewed them.

**Windows.** All tests pass on a GitHub Windows machine. There, the Windows desktop file starts, runs a private job up to the approval page, opens that page in a browser, and can be deleted while its helper runs. A second account could not read the data folder or reach the helper. The plugin starts and runs the same job there. That used a stand-in model and no Claude app. Not yet tried: a real PC, the Claude app or Claude Code on Windows, or a real model there.

**Scores for local models, for 0.6.0.** Built: a first guess for any model, a short check of 100 made-up tasks, our own figures and the person's marks, shown in Settings. Tested with a stand-in model only. To see whether the tasks are fair, a Claude model that had seen only the questions answered all 100, and the code marked every answer right. Two tasks it found unclear were then reworded or given a second accepted answer. Not yet tried: a real model, LM Studio, and whether the score predicts how well real jobs go.

Run the tests with `npm install` and `npm test`. Node 22.18 or newer.
