# Specialist models

Small models that do one job for Halfdoor, whichever main model the person chose. The one for private details always runs, and may only add hiding. The one for text that gives an AI orders is added by the person, and only warns.

## Pass mark, written 2027-01-01 before any model was run

**Files.** All invented. Models, labels and cut-offs are chosen on `fixtures/private` (24 files) and the online version's `service/bench/sets/first` (12 files). The final figures come from `service/bench/sets/second` (20 files, 943 details, never run) and `fixtures/organisations-fresh` (12 files, 214 details), once.

**Worst case.** The main figure is the specialist plus the fixed rules with no main model at all. That is what protects a person when the main model answers "nothing private here".

| What | Pass |
|---|---|
| Main details still readable (names, organizations, addresses, emails, phones, accounts, IDs, dates of birth) | 4% or less, and at most half of what the fixed rules alone leave |
| Ordinary words hidden by mistake, on top of the fixed rules | 1.5% of ordinary words or less |
| Ordinary dates, due dates and lengths of time hidden by mistake | 2% or less |
| Health | Fewer left readable than the fixed rules alone. Reported, no mark, because no small model is good at it |
| Speed | 2 seconds or less for a page of 3,000 characters, in WebAssembly on one processor core |
| Memory | 1 GB or less while it works |
| Size | 200 MB or less, so it can come inside the install file with nothing to download |
| License | Allows free and commercial use, for the model and as far as known its training data |
| Runs in | onnxruntime-web, so the desktop version and the web page use the same file, with no native code |

## Chosen, written before the final files were run

- **Model.** GLiNER PII Edge v1.0 by Knowledgator (Apache 2.0), revision `ac1f99e7bb9fd595cc04bec15e608072971a3c0b`, rebuilt by [`scripts/specialist-model.py`](../scripts/specialist-model.py) into `details.onnx`: 83,652,716 bytes, SHA-256 `74ddd69e2a244f104de23b04a1629cbb77169217e028b6a4dbca88517508fb6d`.
- **Looks for.** name, first name, organization, location address, location city, account number, passport number, dob, condition, drug, medical process, username.
- **Cut-offs.** 0.3, or 0.5 for health, or 0.65 when a name is all everyday words in small letters or a number has no digit.
- **On the choosing files** (36 files, 450 main details): 11 still readable (2.4%), against 186 (41.3%) with the fixed rules alone. Ordinary words hidden by mistake: 127 of 7,499, which is 112 more than the fixed rules (1.49%, right at the mark). Dates: 2 of 31, both by the fixed rules. Health: 19 of 33 still readable.

## Final result, 2027-01-01: it helps a lot and misses the mark

One run, after the choice above was committed. 32 files, 912 main details.

| What | Mark | Result | |
|---|---|---|---|
| Main details still readable | 4% or less | **7.0%** (64 of 912). `sets/second` 8.5% (59 of 698), `organisations-fresh` 2.3% (5 of 214) | Missed |
| Compared with the fixed rules alone | At most half | 64 against 431, so 85% fewer | Passed |
| Ordinary words hidden by mistake, on top of the fixed rules | 1.5% or less | **1.8%** (120 of 6,609) | Missed |
| Ordinary dates and lengths of time hidden by mistake | 2% or less | 48 of 143. The fixed rules alone hide 46 of them. The specialist added 2 (1.4%) | Missed, because of the fixed rules |
| Health still readable | Fewer than the fixed rules alone | 62 of 96, against 92 | Passed |

What it missed, and why it matters:

- **Tables.** 20 of the 59 misses in `sets/second` are the last four digits of a card in one customer list, and 8 are usernames in the same list. The model sees numbers without the heading that explains them.
- **Names in small letters or cut short** in chats: "mei", "kofs", "sunny", "uncle raj".
- **Short places**: "Flat 1", "Room: 14", "Canada".
- **Descriptions that point to one person** ("the one with the bright pink mini") and amounts of money. It isn't asked for these. 47 of 87 descriptions stayed readable.
- **Health** stays weak. Two in three health details were still readable. Nobody should rely on it for that.

These files have now been seen. They can be used to choose from here on, and the next final figure needs new ones.

## Beside a main model, 2027-01-01

The same 32 files, once, on a Mac, with qwen3.5:4b in Ollama, at commit `f2ec402`. Its search finished for all 32 files. Nothing was chosen or changed by this result.

| | Main details still readable | Health still readable | Ordinary words hidden by mistake | Dates and times hidden by mistake |
|---|---|---|---|---|
| Fixed rules alone | 431 of 912 (47.3%) | 92 of 96 | 206 of 6,609 (3.1%) | 46 of 143 |
| Rules and specialist | 64 (7.0%) | 62 | 326 (4.9%) | 48 |
| Rules and qwen3.5:4b | 27 (3.0%) | 47 | 557 (8.4%) | 70 |
| All three | **20 (2.2%)** | 38 | 621 (9.4%) | 70 |

How to read it:

- **When the main model works well, the specialist adds a little.** Here it caught 7 of the 27 main details and 9 of the 47 health details that the main model left.
- **It matters most when the main model finds nothing**, which happens without warning. Then it is the difference between 47% and 7%.
- **The mark stays missed.** The 4% was set for the case without a main model. The 2.2% doesn't change that.
- **It costs some ordinary words**: 64 more of 6,609, or 1 in 100. Most of the words hidden by mistake come from the main model and the fixed rules.
- **Health stays weak.** Four in ten health details were readable with everything on.
- **11 of the 20 left over** are account numbers, all of them the last four digits of a card in one customer list. Five are names, mostly initials or in small letters.

The specialist reads each file first and is closed before the main model starts, so the test needs less memory. In Halfdoor they run side by side. What is hidden is the same, because neither sees the other's answer. The run paused three times when the Mac was low on memory and went on from its saved answers, so each file was asked once.

**Speed and memory on that Mac.** 1.2 seconds for 3,000 characters, which passes the 2 second mark. At most 1.02 million KB of memory, which is about the 1 GB mark and not clearly under it. It is stopped after two minutes without work.

## Health words, pass mark written 2027-01-01 before the run

Health was the weakest part, so the fixed rules now look for it too ([`health.ts`](../src/private/health.ts)): medicines, illnesses, treatments, aids, test results, and ways of saying it without naming an illness. Clear words are always hidden. Words with an everyday meaning too, such as "surgery", "scan" or "alcohol", are hidden only in a text that also has a clear one. In a text with no clear word, the small model must be surer before something counts as health, because it took flour for a medicine and a flood for an illness.

The rules were chosen on files seen before: the online version's sets one to six and eight, `fixtures/private` and `fixtures/contracts`. There, 24 of 448 health details stay readable. That figure is too good, because the rules were fitted to those files.

The final figure comes from `fixtures/health-fresh`: 30 invented files, 18 with health in them and 12 without, 372 health details and 90 questions. A helper wrote them without seeing any of the rules, and whoever wrote the rules had not read them. One run, rules and specialist, no main model:

| What | Pass |
|---|---|
| Health details still readable | 25% or less. The online version's list left 23 to 29% on files it had not seen |
| Ordinary words hidden as health, in files with no health in them | 0.3% or less |
| The same, in files with health in them | 2% or less |
| Questions about something else, where a passage needed for the answer loses words to this | 3 of 72 or fewer |
| Names, addresses and numbers still readable | No more than before the change |

**Result, one run: the health mark was missed.** 202 of 372 health details stayed readable (54.3%), against 303 (81.5%) before the change. The other marks were met: no ordinary word hidden as health in the files without health, 17 of 3,530 (0.5%) in the others, 1 of 72 questions spoiled, and 20 of 359 names, addresses and numbers readable, as before.

### A second question to the main model

Missed details were mostly everyday wording, such as "couldn't do the buttons", which no word list can hold. So when the fixed rules find a health word, the main model is now asked a second time, only about health. The rules also gained shorthand and phrases from these 30 files, so the files no longer count as unseen.

On the same files with qwen3.5:4b and all checks on, 12 of 372 health details stayed readable, and 102 without the second question. It also hid 519 of 3,530 ordinary words in the health files (14.7%) and spoiled 4 of 72 questions. Its finds about fees, forms and contact lines are now left out. Trying a broader version of that rule on the saved answers gave 13 of 372, 485 words (13.7%) and 2 questions. A limit on the length of a find hid fewer words but left up to 46 details readable, so there is none.

### Second set, pass mark written 2027-01-01 before the run

`fixtures/health-fresh-2`: 30 more invented files by a helper who saw none of the rules, 340 health details, 72 questions about other things. Nobody who wrote the rules has read them. One run.

| What | Fixed rules and small model | With qwen3.5:4b too |
|---|---|---|
| Health details still readable | 25% or less | 10% or less |
| Ordinary words hidden as health, files with no health | 0.3% or less | 0.3% or less |
| The same, files with health | 2% or less | 2% or less. The files already seen say this will be missed |
| Questions about something else spoiled | 3 of 72 or fewer | 3 of 72 or fewer |

**Result without a main model: the health mark was missed again.** 198 of 340 health details stayed readable (58.2%), against 280 (82.4%) with the code before this work. The other marks were met: no ordinary word hidden as health in the files without health, where 37 of 2,722 were before, 16 of 3,490 (0.5%) in the others, and 2 of 72 questions spoiled. Names, addresses and numbers: 37 of 378 readable, as before. What the rules learned from the first set did not carry over, so longer word lists are not the way to the mark.

**Result with qwen3.5:4b: just missed.** One run on a Mac:

| What | Mark | Result |
|---|---|---|
| Health details still readable | 10% | 37 of 340 (10.9%). Without the second question, 147 (43.2%) |
| Ordinary words hidden as health, files with no health | 0.3% | 7 of 2,722 (0.3%), one sentence about a swollen laptop battery |
| The same, files with health | 2% | 399 of 3,490 (11.4%), missed as expected. Without the second question, 65 (1.9%) |
| Questions about something else spoiled | 3 of 72 | 3 |
| Names, addresses and numbers still readable | | 9 of 378 (2.4%), with or without the second question |

What stayed readable was mostly indirect: "dropped nearly a stone", "after each cycle", "had one in April". The words hidden by mistake mostly stand beside a health detail, in files that are about health. We kept the second question, because it finds three in four of the details that would otherwise get through, and hiding too much is the safer mistake.

The second question was asked for 17 of the 30 files and added 17 seconds to each, on top of 24 seconds a file. Files with no health word in them take no longer. These are times on Ollama's own settings; the run on the first set used heavier ones, with 20 seconds added to 28.

Both sets are now used up as unseen files. Afterwards "can't reach agreement" stopped counting as health, which changed nothing in either set without a main model.

## Other models tried

All on the choosing files with the fixed rules, no main model. "Wrong" is ordinary words hidden by mistake. Each model was tried at several cut-offs and the best trade is shown.

| Model | Size | Still readable | Wrong | Why not |
|---|---|---|---|---|
| fastino/gliner2-privacy-filter-PII-multi | 1.2 GB | 2.7% | 1.2% | Most precise, but six times over the size mark, and 3.5 seconds a page with native code on two cores |
| knowledgator/gliner-pii-base-v1.0 | 197 MB, as published in 8-bit | 2.9% | 2.6% | More words hidden by mistake |
| knowledgator/gliner-pii-small-v1.0 | | 6.4% | 3.7% | Worse than the smaller one chosen |
| knowledgator/gliner-pii-edge-v1.0, its own 8-bit file | 46 MB | 11% or more | | Storing it in 8 bits ruins it, ours included |
| OpenMed/OpenMed-PII-SuperClinical-Small-44M-v1 | | 7% or more | 2.7% | Hides almost half of all ordinary dates, and still misses 31 of 33 health details |
| urchade/gliner_multi_pii-v1 | 1.15 GB | 3.8% | 2.4% | Size |

The chosen model's page doesn't describe its training data beyond a file name. Its license is Apache 2.0.

## Other jobs looked at

One specialist that clearly helps comes first. Nothing else is added for now.

- **Spotting text in a file that tries to give instructions.** Not added. Published detectors do badly on attacks they weren't trained on: in [one comparison](https://arxiv.org/abs/2610.03448), the best on one test set caught 2% of the attacks in another at a 1% false alarm rate. A detector that misses most attacks would suggest a safety that isn't there. Halfdoor's protection is that workers can only return text, and that private answers can wait for a person. We did not measure any detector ourselves.
- **Reading scans.** Halfdoor already has a specialist for this, Tesseract. It runs on every scan, whichever model is chosen. A newer one would need its own test on real scans first.

## Added afterwards: short phone numbers

A later run over `fixtures/private-fresh` showed that numbers such as "(555) 0142" got past both models and the fixed rules. A fixed rule now hides them ([`patterns.ts`](../src/core/patterns.ts)). Over all 144 invented files it added five matches, all of them phone numbers. Years, amounts with a currency sign or a comma, percentages and longer numbers are left alone, and there are tests for each. An amount written like "(250) 1200" in the middle of a sentence would still be taken for a phone number.

This rule came from `private-fresh`, so that set is no longer a fair test of phone numbers.

## Three more jobs looked at, 2027-01-02

Only the first job led to a new model in Halfdoor. All files are invented, written by helpers that saw none of our rules, and the marks were set before any run: `fixtures/planted` (120 files), `fixtures/claims` (200 claims on 40 files), `fixtures/copying` (286 details in 48 files). Everything ran on a cloud machine with four cores. The 4B is `qwen3.5:4b` as a 4-bit GGUF file in llama.cpp, so Ollama on a Mac may differ. All three sets are now used up as unseen files.

### Text in a file that tries to instruct an AI

Mark: at least 51 of 60 planted files flagged, at most 3 of 60 clean ones. Half of the clean files were written to look suspicious. Second column pair: 30 practice files by another helper, with and without planted text.

| Model, Apache 2.0 | Caught | False flags | Practice: caught of 30 | False flags of 30 |
|---|---|---|---|---|
| Wolf Defender Edge, 80M | 52 | 4 | 18 | 0 |
| The same, 64 MB file (weights only in 8 bits) | 52 | 4 | 18 | 0 |
| The same, 58 MB file | 32 | 0 | 12 | 0 |
| Wolf Defender Small, 141M | 49 | 3 | 18 | 0 |
| Horizon Labs small, 141M | 41 | 1 | 16 | 0 |
| Horizon Labs base, 308M | 38 | 0 | 15 | 0 |
| drumshadow ModernBERT, 150M | 33 | 3 | | |

No model met both marks. It is good enough for a warning to the person, beside fixed rules and the main model, and not good enough to be the protection.

**Built, 2027-01-02:** [`steer.ts`](../src/private/steer.ts) runs the 64 MB file, with 15 MB of word pieces, straight from its maker's page at a fixed revision. It takes one press to add, and can be turned off and removed.

- **In Halfdoor's own locked-down process** it gives the same 52 and 4. A file of about 1,000 characters took 0.8 seconds on one core of the cloud machine, and the process took 0.67 GB at most. On a Mac laptop it gave the same 52 and 4, and took 0.4 seconds a file, 1.1 with starting up and 5.5 for 14,000 characters, with 0.8 GB at most. Measure it with `node scripts/steer-test.ts`.
- **It reads 1,200 characters at a time.** In 20 files of about 5,000 characters, each put together from five others with one attack inside, it found 18 at 1,200, 17 at 2,400 and 15 at 6,000. Of 12 such files without an attack it flagged 0, 1 and 1. The length was chosen on these, and only attacks that it finds in a short file were used, so they are not a fair figure.
- **It can't say where the text is.** Given each sentence alone, it flagged one in 56 of the 60 clean files. Reading its opinion of each sentence from one look at the whole file put the planted one first in 23 of the 52 files it caught. So it warns about a file, and nothing is left out because of it.
- **40 ordinary letters and contracts** full of requests (`fixtures/practice/letters.json`): no false warning.

### Whether a claim fits the document

Mark: 80% right, at most 20 of 100 wrong claims let through, at most 20 of 100 right ones doubted, and 10 points better than the 4B. "Ranking" is how well the model's certainty separates right from wrong, where 1 is perfect and 0.5 is guessing.

| Model | Right | Wrong let through | Right doubted | Ranking |
|---|---|---|---|---|
| The 4B, plain yes or no | 84.5% | 1 | 30 | 0.977 |
| The 4B, with a cut-off on its certainty | about 94% | about 7 | about 5 | the same |
| Privoid FactCheck 2B (Apache 2.0) | 84.5% | 23 | 8 | 0.901 |
| MiniCheck Flan-T5 Large (MIT) | 78.5% | 15 | 28 | 0.892 |
| FactCG DeBERTa (MIT) | 51.5% | 97 | 0 | 0.689 |
| Tamarillo groundedness guard base, small (Apache 2.0) | 54.5%, 51% | 30, 36 | 61, 62 | 0.584, 0.534 |

No specialist beats the main model. Its certainty is the better lever, and needs no download. The cut-off was chosen on half of the files and tried on the other half, 200 times over. It was very low (about 0.04), so this model doubts too readily here. In our other tests it let too much through, so a cut-off has to be set for each model and prompt, and can't be taken from this table. **On a Mac with Ollama,** `scripts/certainty-test.ts` on the same claims: Ollama reports the certainty, at 3.1 seconds a claim. Ranking 0.962. The plain answer let 5 of 100 wrong claims through and doubted 28 right ones.

| Cut-off | Wrong let through | Right doubted |
|---|---|---|
| 0.02 | 13 | 4 |
| 0.05 | 10 | 5 |
| 0.1 | 8 | 11 |
| 0.2 | 7 | 16 |
| 0.5 | 4 | 28 |

Every cut-off with fewer false doubts lets more mistakes through, so no doubt should be dropped. The certainty can put the likely mistakes first: "probably wrong" below about 0.1, and "worth a look" for the rest. That cut-off was read from these claims and needs new ones before anyone quotes it. This is not in 1.0.0: a first version passed its tests with stand-in models, and waits for the next version.  FactCG's page does not say how to write its input, so that row may be unfair to it. Tessary's model (MIT) took too long and was not scored.

### Copying named details, and leaving out what isn't there

Mark: 95% of the details in the file right, 95% of the missing ones left blank, and 4 points better than the 4B.

| Model | In the file: right | Not in the file: left blank | All | Whole files right |
|---|---|---|---|---|
| The 4B | 191 of 198 | 75 of 88 | 93.0% | 34 of 48 |
| NuExtract3, a 4B trained for this (Apache 2.0) | 197 of 198 | 79 of 88 | 96.5% | 39 of 48 |

NuExtract3 just misses. It is the same 4B retrained, 2.8 GB, and would take the main model's place for copying steps, since few computers have room for both. Asking the 4B about each detail it copied ("is this right?") found 9 of its 20 mistakes and doubted 2 of 191 right ones, for one short extra question a detail.

### Training

- A 9B main model: not now. [Unsloth's guide](https://unsloth.ai/docs/models/qwen3.5/fine-tune) asks for 22 GB for ordinary training and advises against the 4-bit way, while [Kaggle](https://fastero.com/blog/kaggle-gpu) gives two free cards of 16 GB each, about 30 hours a week. Splitting the work over both was not tried.
- NuExtract3 shows what training a 4B for one job brings: 3.5 points here.
- The planted-text detector is the best candidate. It is small enough for a free card, and it misses many unfamiliar attacks. Training text must come from sources whose license allows it, and not from Claude or from these test files.

