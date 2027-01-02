# How Halfdoor online protects people, and what it can't stop

For anyone who wants to check it. The code is small: `src/` is the server, `page/` is the page.

## The promise

The document stays in the person's browser. Claude gets only the text they saw and sent.

## Who holds what

| | The document | The approved text | The key |
|---|---|---|---|
| The person's browser | Yes | Yes | Yes, in the link |
| Our server | Never | Locked, for 10 minutes at most. Readable for the moment Claude collects it | For that same moment, never stored |
| Our storage provider | Never | Locked | Never |
| Claude and Anthropic | Never | Yes, once collected. Also the question and the link | Yes, in the chat |
| The site that holds the model files, `halfdoor.app` | Never | Never | Never. It sees an internet address and which file was fetched |
| Hugging Face, which holds the larger model, and only if the person asks for it | Never | Never | The same |

Anyone who can read the chat can use the link and session in it for as long as they work: 60 minutes to send, and 10 more to collect.

## What keeps the promise

- **The browser enforces it, not just our code.** The page's content security policy allows connections only to this site and to `halfdoor.app`, where the model files are, and to the folder on Hugging Face with the larger model and the address it passes downloads on to. It allows no inline scripts, no frames and no forms. The page only ever fetches from those two, and sends nothing.
- **The server has nowhere to put a document.** It takes one thing from the page: up to 12,000 characters of locked text, under an id it signed itself.
- **The text is locked in the browser** with AES-256-GCM and tied to its id. The key is random, 256 bits long, and sits after the `#` in the link, which browsers don't send when they open a page.
- **The card in the chat knows almost nothing.** It holds the link that is in the chat anyway. It asks our server whether something was sent, without the key, and never gets the document or the lines.
- **Nothing can be sent before the look for private details is finished.** The person can choose to have it done only around their lines, or to read only some pages. Nothing in the link can choose that.
- **Everything expires by itself.** The storage deletes the text, so it goes even if our server stops.
- **What is shown is what is sent.** The page draws the exact pieces it will send. Document text is only ever added to the page as text, never as HTML.
- **No model writes anything that goes to Claude.** One gives each line a number and one marks private details. The lines are cut from the document by code, so a model can't change or add a word. The larger model does write, but its answer is only shown on the page.
- **The model files are pinned.** The page checks each file against a fingerprint and refuses any other, so a changed file can't reach people unnoticed.

## The page about your computer

`/computer` sends at most five facts, through the same locked way. The page writes them as text, shows that text, and sends exactly it. `suggest_models` accepts only text with values from its own short lists and refuses anything else. Both pages use the same kind of link, so Claude could also collect the text with `get_private_lines`, which returns it as the person sent it. The full name of a graphics card is shown to the person and never sent.

## What someone could try

| Attempt | What happens |
|---|---|
| Hide instructions in a document, to make a small model leak it | Neither model follows instructions or writes text. The most a document can do is get a line picked or a detail missed, and the person sees the lines before sending |
| Hide instructions in a document, to steer the model that answers on the computer | It can then give a wrong answer. It has no tools and no connection, and its answer is shown as plain text. The page tells the person to check it against the lines |
| Hide instructions in a document, to steer Claude | If the person sends such a line, Claude sees it. The tool tells Claude to treat it as part of the file. That helps and is not a guarantee |
| Have Claude ask for everything | The person sees the question and what it brought back. There is a size limit |
| Guess or change a link | Ids carry 96 random bits and a 128-bit signature. A wrong key opens nothing |
| Steal the storage | It holds only locked text from the last 10 minutes |
| Send text from another website | Refused. The browser says which site a request comes from |
| Fill up the storage | Each link holds one small text and expires. Making links is free, so the host's request limits must be on |
| **Send someone a link made in the attacker's own chat**, so their text goes to the attacker | Not prevented. The page shows a code to compare with the chat and says to close it if the link came from anyone else |

## What it can't stop

- **Missed details.** Hiding is a guess made by rules and small models. It misses some, most often health details and descriptions. On the last eight sets of invented documents, each used before anyone had tuned on it, 0 of 335, 2 of 511, 4 of 241, 11 of 287, 19 of 443, 9 of 405, 83 of 1,593 and 64 of 1,873 names, addresses and numbers in the picked lines were missed. The newest is the largest, and the first with the models we trained ourselves. The page then asks about up to five words it isn't sure of. With good answers, 8 of the 405, 60 of the 1,593 and 61 of the 1,873 were still readable, so this helps less than reading does. It depends on the person answering well, and the person can skip the questions or turn them off after a warning. Nothing in the link from Claude can do that. Health details are much weaker: 103 of 171 were missed on a set where many were worded indirectly, then 8 of 42, 8 of 30, 50 of 219 and 111 of 321 on the sets after it. Real documents can do worse. Reading before sending is the real protection.
- **Us.** We serve the page, so a dishonest or hacked Halfdoor could serve a different one. The source is public, but a browser can't prove that it got that source. The same goes for whoever controls the domain or the host. Someone who can't accept that should use the desktop version.
- **Us, at the moment of collection.** The key passes through our server when Claude collects the text. We don't record it, and that is a promise, not something the design prevents.
- **The rest of the computer.** A harmful browser extension or program can read any page, this one too.
- **What happens after sending.** The text is then in a Claude chat, under Anthropic's terms.
- **Wrong or missing lines.** Halfdoor can overlook one. Claude is told to say so.

It makes nothing anonymous, and it is not a way to meet a legal duty.

## Reporting a problem

[Privately on GitHub](https://github.com/JacksonAndrews17/Halfdoor/security/advisories/new).
