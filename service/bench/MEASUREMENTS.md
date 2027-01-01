# Measurements for the online version, so far

Work in progress, paused on 2027-01-01. All files are invented. `sets/first` and `sets/second` were each written by a helper that had not seen Halfdoor's rules.

- `sets/first`: 12 files, 270 planted details. Used once, then one small change was made to the name rules after reading its misses. Don't tune on it further.
- `sets/second`: 20 files, 943 planted details. **Never run yet.** Set the pass mark before the first run. Some values are very short or ordinary words ("Will", "May", "w"), so match whole words. Score health, descriptions and amounts apart from the rest. Some ID numbers are deliberately not valid.

## Hiding, on `sets/first`

openai/privacy-filter (Apache 2.0, q4, 917 MB) in Node on 4 processor cores, with Halfdoor's fixed rules and the name rules in `src/details.ts`. "Silent" means it was neither hidden nor pointed out.

| Kind | Planted | Silent misses |
|---|---|---|
| Names | 83 | 6 (5 after the later rule change) |
| Organizations | 40 | 2 |
| Addresses | 20 | 4 |
| Account numbers | 12 | 3 |
| Emails, phones, IDs, dates of birth | 53 | 0 |
| Health | 33 | 21 |
| Descriptions that give someone away | 10 | 5 |
| Amounts | 18 | 18 (hiding amounts was off) |

The fixed rules for organizations added to the desktop version on 2027-01-01 were not in these runs. About 200 to 300 ms a file and 1.4 GB of memory, outside a browser.

The desktop version's model (Qwen3.5 4B, ONNX q4, not Ollama) was started on the same files for comparison and stopped after one file: 1 of 19 missed, 206 seconds on this processor. Not enough to quote.

## Answering

Qwen3.5 0.8B (ONNX q4): 1 of the first 4 contracts right, 5 wrong additions, about 10 to 18 seconds each on a processor. Stopped early, so this rules nothing out. The desktop version got 33 of 40 with Qwen3.5 4B in Ollama.

In a real browser (Chromium, WebAssembly) privacy-filter q4 does not start: onnxruntime-web has no GatherBlockQuantized there. It may still run on WebGPU.

## Not measured

Any real browser. WebGPU. Qwen3.5 2B. Specialist models other than privacy-filter.

## Candidates, with licenses from their Hugging Face pages

| Model | For | License | Size |
|---|---|---|---|
| Qwen3.5 2B (onnx-community/Qwen3.5-2B-ONNX-OPT, q4f16 text parts) | Answers. Chosen by the owner | the Hugging Face copy states none; the original is Apache 2.0 | 1.4 GB |
| openai/privacy-filter, q4 or q4f16 | Private details | Apache 2.0 | 0.9 or 0.8 GB |
| knowledgator/gliner-pii-edge-v1.0 | Private details | Apache 2.0 | 46 to 181 MB, has browser files |
| OpenMed/OpenMed-PII-SuperClinical-Small-44M-v1 | Private details, health text | Apache 2.0, trained on nvidia/Nemotron-PII | 566 MB, needs converting |
| fastino/gliner2-privacy-filter-PII-multi | Private details | Apache 2.0, synthetic data | 1.2 GB, needs converting |
| urchade/gliner_multi_pii-v1 | Private details | Apache 2.0 | 1.2 GB, needs converting |

## Next

1. Write down the pass mark, then run the desktop version and the specialists with all fixed rules on `sets/second`.
2. Qwen3.5 2B on all 40 contracts.
3. Speed and memory of both together in a real browser with WebGPU.
4. Change the page so a question is answered in the browser and only the short answer is sent. The page as drafted sends the whole cleaned document, which the owner has not agreed to.

## Pass mark, set 2027-01-01 before any of these runs

Qwen3.5 2B was chosen by the owner, so this checks whether the choice is good enough.

| What | Pass | Why |
|---|---|---|
| Short answers, 40 contracts | 30 or more exactly right, and no more than 8 wrong additions in all | The desktop version gets 33 with a model twice the size. Three fewer is a fair price for no install. A wrong addition is worse than a gap, because nobody looks for it |
| Short answers, private details still showing once labels are on | Names, organizations, addresses, emails, phones, accounts, IDs, dates of birth: 2% or less of those planted, on `sets/second` | Better than the desktop version's published 6.7%, because more people will use this and read less closely |
| Health and descriptions | No worse than the desktop version on the same files, and the page says plainly they can slip through | No version is good at these |
| Speed on a 16 GB laptop with built-in graphics | 20 seconds or less for a contract of two pages, once loaded | Longer feels broken in a chat |
| Memory | The tab stays under 4 GB | Leaves room on an 8 GB computer |

If answers fail but hiding passes, or the other way round, the page points to the desktop version for that job.
