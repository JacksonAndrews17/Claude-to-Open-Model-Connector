# Credits

Projects that shaped this one, and the rule for reusing code from them.

**Status on 31 December 2026:** no code has been copied from any project below. Update this file in the same pull request that copies or adapts something.

## Studied for design ideas

| Project | License | What we learned from it |
|---|---|---|
| [local-llm-mcp](https://github.com/lealvona/local-llm-mcp) by Leal Vona | MIT | Scan the source for private values first, then check every outgoing text for those exact values. Have the model pick line ranges and let the server copy the text. Leak-test tools. A candid threat model |
| [Houtini LM](https://github.com/houtini-ai/houtini-lm) by Houtini | Apache 2.0 | Checking folder limits after resolving symlinks, sizing requests to the model's real context, handling reasoning models and strict output formats |
| [local-delegate-mcp](https://github.com/hwsy162122/local-delegate-mcp) by its contributors | MIT | Local requests that ignore system proxies, waiting while a model loads, a `doctor` command |
| [offload](https://github.com/ToxinNozaki/offload) by ToxinNozaki | MIT | How small the basic version of this idea can be |
| [Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents) by Pablo De Lucca | MIT | An event contract shared by server and page, and an office view driven by real agent events |

## Code included

| Project | License | Where |
|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) 0.187.0 by the three.js authors | MIT | Built unchanged into `dashboard/halfdoor-floor-3d.html` and `site/index.html`, with its license text |

## Models included

| Project | License | Where |
|---|---|---|
| [GLiNER PII Edge v1.0](https://huggingface.co/knowledgator/gliner-pii-edge-v1.0) by Knowledgator, built on [GLiNER](https://github.com/urchade/GLiNER) by Urchade Zaratiana and contributors and the [Ettin encoder](https://huggingface.co/jhu-clsp/ettin-encoder-32m) by Johns Hopkins University | Apache 2.0 (the encoder: MIT) | The extra check for private details. Changed: its last step is reordered and trimmed, and its weights are stored as 16-bit numbers. [`scripts/specialist-model.py`](scripts/specialist-model.py) makes every change |
| [Ettin encoders](https://huggingface.co/jhu-clsp) (17M and 32M) by Johns Hopkins University | MIT | The start of the finding models in the browser version. Changed: trained further and stored in 8 bits. [`scripts/finder/`](scripts/finder/) makes every change. The standard one starts from the encoder inside GLiNER PII Edge, which also marked health words in the training texts |
| [Gemma 4 E2B](https://ai.google.dev/gemma/docs) by Google, in the [form for LiteRT-LM](https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm) | Apache 2.0 | Answers a question in the browser version, if the person asks for it. Downloaded from Hugging Face by their browser, and not part of our files. Used as published |
| [ms-marco-MiniLM-L6-v2](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2) by the Sentence Transformers authors, in the [browser form by Xenova](https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2) | Apache 2.0 | Finds the lines that answer a question in the browser version. Used as published |
| [Nemotron-PII](https://huggingface.co/datasets/nvidia/Nemotron-PII) by NVIDIA | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Invented texts for training the finding models. Changed: private details are swapped for other invented ones. The texts themselves are not in this repository |
| [gretel-pii-masking-en-v1](https://huggingface.co/datasets/gretelai/gretel-pii-masking-en-v1) by Gretel | Apache 2.0 | The same |
| [Qwen3-4B](https://huggingface.co/Qwen/Qwen3-4B) by the Qwen team, Alibaba Cloud | Apache 2.0 | Wrote more invented texts for the same training |

## Words included

| Project | License | Where |
|---|---|---|
| [SCOWL](http://wordlist.aspell.net) by Kevin Atkinson, through the npm package [wordlist-english](https://www.npmjs.com/package/wordlist-english) 1.2.1 | SCOWL's own free license, copied in the file | `src/private/common-words.ts` |

## Packages that run the small model

Installed from npm, unchanged.

| Project | License | What it does |
|---|---|---|
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) by Microsoft | MIT | Runs the model in WebAssembly |
| [LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM) by Google | Apache 2.0 | Runs Gemma on the graphics chip, in the browser version |
| [Tokenizers.js](https://github.com/huggingface/tokenizers.js) by Hugging Face | Apache 2.0 | Splits text into the pieces the model knows |

## A model the person can add

| Project | License | What it does |
|---|---|---|
| [Wolf Defender Edge](https://huggingface.co/patronus-studio/wolf-defender-prompt-injection-edge) by Patronus Studio | Apache 2.0 | Warns about text in a file that gives an AI orders. Downloaded from its maker's page, unchanged, when the person presses Add |

## Packages that read files

Installed from npm, unchanged.

| Project | License | What it reads |
|---|---|---|
| [unpdf](https://github.com/unjs/unpdf), with Mozilla's [pdf.js](https://github.com/mozilla/pdf.js) | MIT, Apache 2.0 | PDF |
| [Tesseract](https://github.com/tesseract-ocr/tesseract), as built for [tesseract.js-core](https://github.com/naptha/tesseract.js-core), with its [English data](https://github.com/naptha/tessdata) | Apache 2.0 (npm lists the data package as MIT) | Scans and photos |
| [postal-mime](https://github.com/postalsys/postal-mime) by Postal Systems | MIT-0 | `.eml` |
| [msgreader](https://github.com/HiraokaHyperTools/msgreader) by Kenji Uno and contributors | Apache 2.0 | `.msg` |

## Looked at for the 3D floor

No code or art was taken from these: [Hermes Virtual Office](https://github.com/JuniorXcoder/hermes-virtual-office), [Claw3D](https://github.com/iamlukethedev/claw3d), [Rizal Agent HQ](https://github.com/rzlco666/rizal-agent-hq), [AI Office](https://github.com/Gaurav2693/ai-office), [Office Garden](https://github.com/gnas-design/office-garden) and [Viewer3D](https://discourse.threejs.org/t/viewer3d-real-time-3d-warehouse-scada-30k-pallets-in-vanilla-three-js-no-framework/92418). From the last one we took the idea of drawing a frame only when something changes.

The dashboard's figures, furniture and drawings are original. Every 3D shape is modelled in `dashboard/scene.js`.

## When code is reused

1. Check the license of the exact version being copied.
2. Keep its copyright and license text with the copied code. For Apache 2.0 code, also mark changed files and carry over any `NOTICE` file.
3. Move the project to a "Code reused" section here, with the source link, commit and our file path.
4. Check art separately from code. A repository's code license may not cover its images.

Packages installed as dependencies are listed in `package.json` and keep their own licenses.
