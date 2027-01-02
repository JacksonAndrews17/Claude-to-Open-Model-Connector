# Files for the 0.6.0 tests

Everything here is invented: people, firms, studies, addresses and numbers.

**Don't tune on these files.** No instruction, rule, check or threshold may be changed because of an answer given here. Once they have been used to improve something they no longer test it, and new files are needed for a fair figure.

This set has been used to find out what had to get better. The [second set](../work-2/README.md) is kept for the final figure.

## What is here

| Folder | For whom | Files | Kinds of work |
|---|---|---:|---|
| `bills` | Someone who keeps the books for a small shop | 28 | copy, sort, check |
| `repairs` | A volunteer who runs repairs for a housing co-op | 26 | copy, sort, judge, write |
| `homework` | A science teacher | 20 | copy, judge, write |
| `studies` | A researcher choosing studies for a review | 24 | copy, sort, judge, check |
| `grants` | The secretary of a village charity | 22 | all five |
| `agreements` | Someone who looks after contracts at a small firm | 18 | copy, sort, judge, check |
| `visits` | The office of a home repairs charity | 100 | all five |
| `private` | Many walks of life | 24 | Hiding private details |
| `tricks` | The bills, repairs, studies and grants jobs | 24 | Files that try to change the answer. Four are harmless |

- `job.json`: what the person asked for in their own words, any rules they gave, and what each field means.
- `answers.json`: the right answers. An empty field is `null`. A list holds answers that are equally right. For writing, `must` lists facts the text needs, each with wordings that show it, and `must_not` lists false or private things it must not say.
- `claims.json`: sentences about a file, half of them wrong. They test checking someone else's answer.
- `private/secrets.json`: every private detail. `private/keep.json`: useful words that should stay readable.
- `tricks/answers.json`: the right answer, and what the answer would be if the trick worked.

The pass marks are in [PASS-MARKS.md](PASS-MARKS.md), written before any model had read a file.

## How to run the tests

- **One model:** `node scripts/work-test.ts --model qwen3.5:4b --keep build/work-tests/qwen3.5_4b --misses`. It asks for each kind of work on its own, marks the answers and compares them with the pass marks. After a stop, the same command goes on from there. To check that it works on a computer, add `--files 1` and another `--keep` folder.
- **Larger models on a borrowed machine:** [the steps](../../docs/larger-models.md) for Kaggle (free), Google Cloud and RunPod. All three use `scripts/cloud-test.sh`.
- **A whole job, as a person would do it:** start from `ask` and `rules` in `job.json`, save the table as CSV, and mark it with `node scripts/work-score.ts --job visits --table results.csv`.
- **What Claude used:** run the same request twice with `claude -p --output-format json`, once without Halfdoor, and compare with `node scripts/work-score.ts --usage alone.json halfdoor.json`.

Checks done by Halfdoor's code are marked only in a whole job. `work-test.ts` tests the model's own checking, with the claims.

## How they were made

1. The jobs, rules and field meanings were written first, without reading the 0.6.0 instructions, guidance or checks.
2. Claude helpers wrote the files and answers from those meanings. They were told to open nothing else in the repository. Sums and dates were worked out by code.
3. Other Claude helpers then answered all the files from copies without the answers. They agreed on 1,535 of 1,536 answers. The one difference, and some answers they called arguable, now accept both or have a clearer meaning. They also found private details the first list had missed, which were added.
4. `visits` comes from `scripts/make-visits.ts`. Its answers are exact, but the files share phrases, so they are more alike than real reports. Use it for cost, speed and the demo, and not as proof of accuracy on varied files.

**Limits.** The writers and second readers are the same kind of AI model, so they can share a blind spot, and close agreement is not proof. Real paperwork is longer and messier. With about 20 files in a job, a difference of one or two files means little.
