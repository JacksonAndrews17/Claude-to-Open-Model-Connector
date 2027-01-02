# Halfdoor online

A website and a connector, for asking Claude about a private document without installing anything. **Not online yet.**

Claude calls `ask_private_document` with a question and gets a link. The person opens it and picks a document. Two small models in their browser pick out the lines that bear on the question and find private details to hide, and the person checks the lines and sends them. Claude calls `get_private_lines` to collect them and works out the answer.

It also helps people find a model for their own computer. `ask_about_computer` gives a link to a page that shows the few facts it would send. `suggest_models` turns them, or what the person said in the chat, into two to four suggestions, with the same list and rules as the desktop version.

| Part | What it does |
|---|---|
| `page/` | The page, and the worker that runs the two models |
| `src/lines.ts`, `src/ranker.ts` | Splits a document into lines and picks the ones that matter, with ms-marco-MiniLM-L6-v2 |
| `src/spot.ts` | Rules for what the private-detail model misses |
| `page/computer.ts`, `src/computer.ts` | The page about the person's computer, and the exact text it can send |
| `src/server.ts` | The four tools, and the one address the page sends to |
| `src/card.ts` | The card in the chat: opens the page, and one tap to carry on |
| `src/work.ts` | What has been read of each document, time left, and when the app is suggested |
| `src/box.ts` | Makes links, and locks and unlocks text |
| `src/store.ts` | Holds locked text for 10 minutes |
| `src/details.ts` | Finds and labels private details, with the desktop version's rules |
| `HOW.md`, `PRIVACY.md` | Shown on the site as they are |
| `LISTING.md` | Answers for the connector directory |
| `bench/` | How it was measured, and the results |

How it protects people, what someone could try, and what it can't stop: [SECURITY.md](SECURITY.md).

## Run it here

```
# in the folder above
npm ci --ignore-scripts
python scripts/specialist-model.py     # makes the private-detail model, needs onnx 1.24.0 and numpy
# in this folder
npm run models && npm run build
npm start                              # http://localhost:8790, with the connector at /mcp
```

## Try it in the Claude app, with nothing online

`node service/pack-local.ts <folder>`, run in the folder above, makes `Halfdoor-Online-Trial.mcpb`. Opened with the Claude app, it runs the page and the connector on that computer only.

## Put it online

The four files in `build/online-models` go to `https://halfdoor.app/models/`, because Vercel's free plan takes 100 MB at most. That site must allow other sites to read them, as GitHub Pages does.

`node build.ts --vercel` makes `build/vercel/.vercel/output`, which `vercel deploy --prebuilt` takes as it is. It needs three settings: `HALFDOOR_ORIGIN` (such as `https://mcp.halfdoor.app`), `HALFDOOR_SECRET` (32 or more random characters), and a Redis that speaks HTTPS, as `REDIS_URL` and `REDIS_TOKEN`. Set a limit on requests to `/mcp` and `/api/` in the host's firewall.

## Credits

- [ms-marco-MiniLM-L6-v2](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2) by the Sentence Transformers authors, Apache 2.0, in the [browser form by Xenova](https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2). Used as published.
- The private-detail model, its runtime and its word list are in [CREDITS.md](../CREDITS.md).
