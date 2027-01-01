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

## Fonts included

| Font | License | Where |
|---|---|---|
| [Barlow](https://github.com/jpt/barlow) and Barlow Semi Condensed by The Barlow Project Authors, from the Fontsource packages | SIL Open Font License 1.1 | `dashboard/fonts/`, with its [license](dashboard/fonts/OFL.txt), and embedded in `dashboard/halfdoor-floor.html` |

## Code included

| Project | License | Where |
|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) 0.187.0 by the three.js authors | MIT | Built unchanged into `dashboard/halfdoor-floor-3d.html` and `site/index.html`, with its license text |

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
