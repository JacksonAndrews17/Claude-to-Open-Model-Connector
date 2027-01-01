# Halfdoor online

A website and a connector, for asking Claude about a private document without installing anything. **Not online yet.**

Claude calls `ask_private_document` with a question and gets a link. The person opens it and picks a document. A model in their browser copies out the lines that bear on the question, private details are hidden, and the person checks the lines and sends them. Claude calls `get_private_lines` to collect them and works out the answer.

| Part | What it does |
|---|---|
| `page/` | The page, and the worker that runs the model |
| `src/server.ts` | The two tools, and the one address the page sends to |
| `src/box.ts` | Makes links, and locks and unlocks text |
| `src/store.ts` | Holds locked text for 10 minutes |
| `src/details.ts` | Finds and labels private details, with the desktop version's rules |
| `HOW.md`, `PRIVACY.md` | Shown on the site as they are |
| `LISTING.md` | Answers for the connector directory |
| `bench/` | How it was measured, and the results |

How it protects people, what someone could try, and what it can't stop: [SECURITY.md](SECURITY.md).

## Run it here

```
npm ci --ignore-scripts          # in the folder above, then again in this one
npm run build && npm start       # http://localhost:8790, with the connector at /mcp
```

## Put it online

`node build.ts --vercel` makes `build/vercel/.vercel/output`, which `vercel deploy --prebuilt` takes as it is. It needs three settings: `HALFDOOR_ORIGIN` (such as `https://mcp.halfdoor.app`), `HALFDOOR_SECRET` (32 or more random characters), and a Redis that speaks HTTPS, as `REDIS_URL` and `REDIS_TOKEN`. Set a limit on requests to `/mcp` and `/api/` in the host's firewall.
