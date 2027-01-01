# Specialist models

Small models that do one job for Halfdoor and always run, whichever main model the person chose. The first job is finding private details. A specialist may only add hiding. It never removes any.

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
