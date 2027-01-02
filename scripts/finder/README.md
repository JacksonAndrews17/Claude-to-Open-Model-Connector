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

## The three models

| Level | Starts from | Training, on 4 cores |
|---|---|---|
| Light | `ettin-encoder-17m` | 25 minutes, then 20 more with the health texts. The two results are averaged |
| Standard | The encoder inside GLiNER PII Edge, itself an `ettin-encoder-32m` | 60 minutes, then 35 more, then 30 with the health texts. The last two results are averaged |
| Strong | `ettin-encoder-150m` | 150 minutes, all texts at once |

```
train.py --init enc/17m --out light1 --minutes 25 --lr 1e-4 --qwen data/texts.jsonl
train.py --init enc/17m --from_ light1.pt --out light2 --minutes 20 --lr 7e-5 --qshare .5 --qwen data/texts.jsonl --health data/health-texts.jsonl
train.py --init enc/edge --out small1 --minutes 60 --qwen data/texts.jsonl
train.py --init enc/edge --from_ small1.pt --out small2 --minutes 35 --qwen data/texts.jsonl
train.py --init enc/edge --from_ small2.pt --out small3 --minutes 30 --lr 4e-5 --qshare .5 --qwen data/texts.jsonl --health data/health-texts.jsonl
train.py --init enc/150m --out strong --minutes 150 --lr 5e-5 --qshare .45 --qwen data/texts.jsonl --health data/health-texts.jsonl
```

Averaging means the mean of every weight. Here it was as good as the better of the two on every set. Training runs against the clock, so another computer gives another model. The checksums in `service/src/files.ts` name the tested ones.

## Texts

- [Nemotron-PII](https://huggingface.co/datasets/nvidia/Nemotron-PII) by NVIDIA, CC BY 4.0, as `data/nemo.parquet`. Its text was written by Mistral-Small-24B-Instruct-2501 among others.
- [gretel-pii-masking-en-v1](https://huggingface.co/datasets/gretelai/gretel-pii-masking-en-v1) by Gretel, Apache 2.0, as `data/gretel.parquet`. Written by mistral-nemo-2407.
- Our own, by [Qwen3-4B](https://huggingface.co/Qwen/Qwen3-4B), Apache 2.0.

None was written by Claude, and none of the test files in this repository is used for training. The kinds of details in `cast.py` were chosen after seeing what the older models missed in those files, so results on them flatter these models. Only a set made afterwards is a fair test.
