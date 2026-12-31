# Status

| Stage | State |
|---|---|
| 0. Prove the unknowns | Mostly done. See [findings](stage-0.md) |
| 1. Contract | Done. The sample run replays and tests pass with no real model |
| 2. Open mode | Done. A 40-file job, cancelling and losing the model all work on a real local model. See [speed and accuracy](stage-0.md#speed) |
| 3. Dashboard | Built. The demo, saved logs and the local page work. Not yet tried: the live connection inside the Claude app, and a non-technical reader. See [dashboard](../dashboard/README.md) |
| 4. Private mode | Built. Every leak test in the brief passes on a fake model, except the stamping ones, which belong to stage 5. Being measured on a real model |
| 5. Share it | Not started |

Run the tests with `npm install` and `npm test`. Node 22.18 or newer.
