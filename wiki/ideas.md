# Ideas for later

Not built, and not promised.

- **Choose the files for a job in any private folder.** People already pick them for a whole drive, and when names are hidden and Claude looks for certain files.
- **Hide file counts and types.** They can hint at what a folder holds.
- **The same hiding for open folders.** Some public work still has details worth leaving out.
- **Say when another app takes up the memory.** With 16 GB or less Halfdoor keeps one of its own models open at a time. A model that someone has open in another app is counted and left alone, and nothing on screen says that memory is short because of it.

## Mail limits that could become a choice for Outlook

Apart from looking things up online, which only Outlook can have, Gmail and Outlook have the same rules today. Gmail's stay until Google's review is over. Google's review doesn't cover Outlook, so these could open up there, each off at first and with one warning. Nothing here is built, and Microsoft's own terms have not been checked for it.

| Limit today | The choice it could become | What has to change first |
|---|---|---|
| The person always picks the messages for a search | Claude may, as for folders | `PRIVACY.md` ("What Claude gets") and `docs/MAIL.md` |
| Unsaved results are never kept on the disk | Keep them, as for folders | `PRIVACY.md` ("What is saved" and "What it stores") and `docs/MAIL.md` |
| Claude can't hear which answers look doubtful | The fourth choice for full jobs, as for folders | `PRIVACY.md` ("What Claude gets") |
| Mail is never read on another computer at home | Allow it for the computer the person agreed to | `PRIVACY.md` ("Who else gets it") and `docs/CONTRACT.md` |
| Protection can't be paused | A pause that ends by itself | `docs/MAIL.md` |
| A mailbox can't be made open | Answers and subject lines without hiding | `docs/MAIL.md`. The pause may be enough |
| At most 500 messages | More | Only a size. Speed and the service's own limits need a try |
| Attachments are never opened | Read them like other files | `PRIVACY.md` ("What is read") and new code. Attachments come from strangers, so this is a feature and not a switch |

Sending, changing or deleting mail is not on the list. It needs a wider permission from Microsoft, and a message can hold text written to trick a model.

The privacy text covers both services in one list, so it would first have to say which rules are for Gmail and which for Outlook.
