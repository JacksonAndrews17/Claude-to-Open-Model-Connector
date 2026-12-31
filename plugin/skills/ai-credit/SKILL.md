---
name: ai-credit
description: Say honestly who did what when local workers helped. Use when opening a pull request or finishing a document that used results from a Local Workers job, or when the user asks to stamp, label or record AI help.
---

# Crediting the work

## Get the receipt

When the job has ended, call `get_receipt` with:

- `did`: what you did yourself
- `checked`: what you really checked
- `not_checked`: what nobody checked. This is required. Use "nothing known" only when that is true.

Leave out names, file names and private details. The server adds the counts from its log. Keep your account and its counts apart, and never change a count.

## Pull requests

Add the returned `pr_text` to the description, unchanged. Keep Claude Code's own credit line. If the work came from a private folder, remind the user that Claude Code can also add a link to the session.

## Documents

1. The file has to be in the user's output folder already. Never move or copy a file from a source folder to get it there.
2. Call `stamp_copy`. It writes a new copy beside the original and leaves the original alone.
3. Tell the user the new file's name and where the note is, using the `where` text.

Never stamp a signed document or evidence. Never hide a note in white text, invisible characters or a secret mark.

Before a document leaves their organization, remind the user once to choose how it is marked (a visible line, the file's properties, or only the local receipt), and to check whether the client, court or regulator expects to be told.

If anyone asks whether AI was used, say yes, even when the file has no note.
