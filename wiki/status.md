# Status

| Stage | State |
|---|---|
| 0. Prove the unknowns | Mostly done. See [findings](stage-0.md) |
| 1. Contract | Done. The sample run replays and tests pass with no real model |
| 2. Open mode | In progress. The background process, the Claude tools, the setup checker and Word and PDF reading are built and pass tests against a fake model. The real-model run is next |
| 3. Dashboard | Built. The demo, saved logs and the local page work. Not yet tried: the live connection inside the Claude app, and a non-technical reader. See [dashboard](../dashboard/README.md) |
| 4. Private mode | Can start on the leak tests. Private folders are refused until it is built |
| 5. Share it | Not started |

Run the tests with `npm install` and `npm test`. Node 22.18 or newer.
