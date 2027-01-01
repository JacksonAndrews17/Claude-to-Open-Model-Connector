# Halfdoor online

A website and a connector, for asking Claude about a private document without installing anything. **Not online yet.**

Claude calls `ask_private_document` with a question and gets a link. The person opens it and picks a document. A model in their browser reads it and writes a short answer, private details are hidden, and the person checks it and sends it. Claude calls `get_private_answer` to collect it.

| Part | What it does |
|---|---|
| `page/` | The page, and the worker that runs the model |
| `src/server.ts` | The two tools, and the one address the page sends to |
| `src/box.ts` | Makes links, and locks and unlocks answers |
| `src/store.ts` | Holds locked answers for 10 minutes |
| `src/details.ts` | Finds and labels private details, with the desktop version's rules |
| `HOW.md`, `PRIVACY.md` | Shown on the site as they are |
| `LISTING.md` | Answers for the connector directory |
| `bench/` | How it was measured, and the results |

## Why it is safe to run

- The server never has a document. The page's content security policy stops the browser sending one.
- A link holds a signed id and a key. The key sits after the `#`, which browsers never send. The server saves only locked text under the id and forgets the key after each call.
- Only ids this server signed can store anything, each holds one answer of up to 12,000 characters, and everything expires by itself.
- Nothing is logged. Keep the host's own request logs off or as short as it allows.
- Still open to misuse: someone could send another person a link made in their own chat, to get that person's answer. The page says which code the chat should show, and to close it if the link came from anyone else.

## Run it here

```
npm ci --ignore-scripts          # in the folder above, then again in this one
npm run build && npm start       # http://localhost:8790, with the connector at /mcp
```

## Put it online

`node build.ts --vercel` makes `build/vercel/.vercel/output`, which `vercel deploy --prebuilt` takes as it is. It needs three settings: `HALFDOOR_ORIGIN` (such as `https://mcp.halfdoor.app`), `HALFDOOR_SECRET` (32 or more random characters), and a Redis that speaks HTTPS, as `REDIS_URL` and `REDIS_TOKEN`. Set a limit on requests to `/mcp` and `/api/` in the host's firewall.
