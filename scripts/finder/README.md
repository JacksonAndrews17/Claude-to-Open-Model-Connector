# How the finding models are made

The browser version has its own small models for finding names, places, numbers, birth dates and health details. These scripts make them from open texts, on an ordinary processor. Work in a folder of your own with `data/` and `enc/` in it.

| Script | What it does |
|---|---|
| `cast.py`, `health.py` | Invent private details: people, nicknames, family words, homes described in words, flats, birthdays, references, illnesses |
| `write.py` | An open model, Qwen3-4B, writes everyday texts around those details, and texts with nobody in them |
| `write_health.py` | The same model writes texts with health in everyday words, and marks those words itself |
| `prep.py` | Turns all texts into training rows. Private details are swapped for other invented ones each time, and so are ordinary dates, times and jobs |
| `label.py` | The published GLiNER PII Edge marks health words in the training texts |
| `tagger.py`, `train.py` | The model and its training |
| `export.py` | Writes the file the page loads. Weights are kept in 8 bits and widened when the model loads |

## Texts

- [Nemotron-PII](https://huggingface.co/datasets/nvidia/Nemotron-PII) by NVIDIA, CC BY 4.0, as `data/nemo.parquet`. Its text was written by Mistral-Small-24B-Instruct-2501 among others.
- [gretel-pii-masking-en-v1](https://huggingface.co/datasets/gretelai/gretel-pii-masking-en-v1) by Gretel, Apache 2.0, as `data/gretel.parquet`. Written by mistral-nemo-2407.
- Our own, by [Qwen3-4B](https://huggingface.co/Qwen/Qwen3-4B), Apache 2.0.

None was written by Claude, and none of the test files in this repository is used for training. The kinds of details in `cast.py` were chosen after seeing what the older models missed in those files, so results on them flatter these models. Only a set made afterwards is a fair test.
