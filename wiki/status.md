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

**Scores for local models.** Built: a first guess for any model, a short check of 100 made-up tasks, our own figures and the person's marks, shown in Settings. On 2 January 2027 the whole check ran on a real `qwen3.5:4b` for the first time. On a Mac with an M3 it took 2.6 minutes.

- **Writing was scored too kindly.** The old tasks gave 17 of 20. They had short files and few things to include. We wrote 20 new ones, closer to real work: longer notes with things that don't belong in the text, several parts asked for, and often something that must not be said. The same model gets 12 of 20. It copies a remark it was told to leave out, adds a currency that isn't in the file, or misses a later correction.
- **Claims to check are harder too,** with several details each and one that is off. They now go through the same check step as in a job. The model gets 19 of 20.
- **How a check is asked matters more than how hard it is.** Asked with a plain job and a form that holds only yes or no, the same model got 11 of those 20 claims, and let 6 of 10 wrong ones through. So a score is about jobs with steps, not about every way to ask.
- **Are the tasks fair?** A Claude model that had seen only the questions did all 40 new ones. Its verdicts on the 20 claims matched ours. Of its 20 texts, the code first marked 17 as right, and the other three showed rules that were too strict. We then read every text the small model wrote, and corrected the marking in both directions: some rules were too strict, and one let a missing count through.

**The final run.** On 2 January 2027, `qwen3.5:4b` (Ollama's ID 7f3251fa6878) ran the [second set](../fixtures/work-2/README.md) once, through steps, on a Mac, with version 45f9874. These figures now stand in Settings for exactly those model files, in place of the short check.

| Work | Result | Pass mark | |
|---|---|---|---|
| Copy, fields | 493 of 546 (90.3%) | 95% | Missed |
| Copy, whole files | 104 of 138 (75.4%) | 80% | Missed |
| Sort | 115 of 118 (97.5%) | 90% | Passed |
| Judge, averaged over each possible answer, then over 22 questions | 78.6% | 85% | Missed |
| Write, texts without a fault found by code | 28 of 68 (41.2%) | 90% | Missed |
| Check, claims judged right | 46 of 72 (63.9%) | 85% | Missed |
| Check, wrong claims let through | 1 of 36 (2.8%) | at most 15% | Passed |

These are the marks that the scores rest on. Over the whole run, two of nine marks were met.

- **Judging:** the model tends to say yes when the right answer is no. It got 254 of 273 right where the answer was yes, and 104 of 133 where it was no. Counted plainly, 399 of 468 answers were right. That isn't the figure our mark is about.
- **Checking:** it accepted only 11 of 36 right claims. So it catches mistakes, and doubts much that is fine.
- **The short check was too kind about claims:** 19 of 20 there, 46 of 72 here. The app now says so beside that score for every other model. For writing it was 12 of 20 against 28 of 68.

Not yet tried: other models on the second set, LM Studio, and whether the score predicts how well real jobs go.

Run the tests with `npm install` and `npm test`. Node 22.18 or newer.
