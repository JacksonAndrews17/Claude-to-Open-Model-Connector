# Privacy policy

Halfdoor, in effect from 1 January 2027.

**The short version:** Halfdoor runs on your computer. It sends the people who make it no files, no messages and no error reports. If you connect a mailbox, Google and Microsoft can show them totals, such as how many people signed in. Text you release goes to Claude, and from then on Anthropic's terms apply to it. Your local model stays offline unless you let it look things up.

## What it handles

| What | Where it goes |
|---|---|
| Files in the folders you choose | Read on your computer and sent to the model app at the address in your settings. That is on the same computer, unless you choose [another one at home](#who-else-gets-it) |
| Messages in a mailbox, only if you connect one | Fetched from Google or Microsoft straight to your computer, and read by the model app there. See [Mailboxes](#mailboxes) |
| Results from an open folder, with file names | To the Claude app you are using |
| Results from a private folder or a mailbox | Held in memory until released under the approval level you chose, then sent to the Claude app. Results you keep to yourself are not sent |
| What your model types or sends on websites, only if you turn that on | To the websites you allow. See [Doing things on websites](#doing-things-on-websites) |
| Words your model looks up online, only if you turn that on | To a search company and to the websites it opens. See [Looking things up online](#looking-things-up-online) |
| Names of private folders and files | Stand-ins go to the Claude app. Real names go only if you choose to show them |
| Activity: job names, counts, sizes, times | To the Claude app when it asks, and to the dashboard on your computer |
| What you type to Claude | To Anthropic, as with any chat. Halfdoor receives only the instructions Claude passes on |

Automatic redaction misses things. It helps you review. It does not make text anonymous. See [LIMITATIONS.md](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md).

## Looking things up online

Your local model can search the web and read pages for a job with steps. This is off until you turn it on in Halfdoor, for a folder or for one job. Claude can suggest it and can't turn it on. For a folder you chose as private, Halfdoor doesn't tell Claude that anything was looked up.

- **What leaves your computer.** The search words, and the address of each page. The model writes the words after reading your file, so they can hold something from it. The file itself is not sent.
- **What you can choose.** See and change the words each time, be asked only when they look private, or let everything go. Halfdoor looks for private details in the words first. It misses some, above all a private fact put in other words. If you let everything go, nothing is held back.
- **Who gets it.** The search words go to whoever you choose. Nobody is chosen for you. [Parallel](https://parallel.ai/customer-terms) needs no account, and its terms let it train its AI on searches. [Brave Search](https://api-dashboard.search.brave.com/privacy-policy) needs your own key, and says it keeps searches for up to 90 days. We found nothing there about training. Or you give the address of a SearXNG search server that you run, which passes the words on to the search sites you set up in it. Your computer then opens up to three of the pages found for each file. The search company and those websites see your internet address and what was asked for, and keep it under their own terms, which can change.
- **Your key.** If you use Brave, your key goes only to Brave. It is encrypted in `.halfdoor` with a key held by your operating system. Where that isn't possible, it stays in memory until Halfdoor restarts. You can have it forgotten.
- **Two more choices, both off.** Letting the model open addresses it writes itself, which can carry words from your files to whoever owns the site. And letting those addresses lead to devices on your home network.
- **What it can't do.** Looking things up only searches and reads. It doesn't sign in, fill in forms, send or buy anything, and it uses none of your browser's sign-ins. Doing things on websites is a separate choice, described next.
- **What is saved.** A list of every search and page, with the time, the words and the name of your file, in plain text in `.halfdoor`. It is written before anything is sent. You see it in History and can delete it there. Claude isn't given it.
- **If you let Claude have answers from a private folder,** those answers can hold text from web pages. They still go through your approval level, and Claude is told not to trust them. A missing look can be one of the reasons an answer is marked doubtful, if you let Claude hear about doubts. Claude isn't told which reason it was.
- **Gmail.** Jobs on a Gmail mailbox can't look anything up. Nothing from those messages goes to a search company or a website.
- **Outlook.** You can allow it for an Outlook mailbox, with the same choices. It is off until you do. Search words can then hold something from a message, and a message from a stranger can be written to make your model search for what other messages say.

## Doing things on websites

Your local model can use websites for you: open them, fill in forms, send messages through them and prepare orders. All of this is off until you turn it on in Halfdoor. Each part is a separate choice, and each warning says what could go wrong. Claude can't turn it on, start it or see it. Halfdoor doesn't tell Claude that it happened.

- **The browser.** Halfdoor uses Chrome, Edge, Brave or Chromium on your computer, with a separate folder of its own. It doesn't touch your own browser's sign-ins, history or saved passwords. Halfdoor doesn't send your model's work through us or anyone else. The browser's maker may receive what that browser normally sends.
- **Signing in.** You do it yourself, in that browser. Halfdoor isn't connected to the window while you do, so it never sees your password or code. Each site keeps its sign-in in its own folder on your computer until you press "Sign out" or remove the site. Saving of passwords, cards and addresses is switched off in these windows.
- **What leaves your computer.** What goes into a form or message goes to that website, with real details in it if the task or the results you chose hold them. Websites also see your internet address, as in any browser. What was sent can't be taken back.
- **What you can choose.** See every field first, be asked only when something is new, looks private or is unclear, or let it go ahead. A message nobody looked at ends with a line that says it was sent automatically. The sites are the ones you name, or any site if you choose that.
- **What always waits for you.** Buying, paying and accepting terms. Halfdoor lets go of the page, and you press that button. It recognizes such pages by their words, prices and fields, and that can go wrong.
- **With results from your folders.** You can have your model use the results of a job on a website. That starts only when you press Start, and the model sees only the file it is working on, unless you choose all at once.
- **If a page tricks your model.** A web page can hold hidden instructions. Halfdoor's own code holds your choices, whatever the model says. But if you choose both "go ahead without asking" and "any website", a page can make your model send out what another page showed.
- **What is kept.** What was opened, filled in and sent, with the words and the file's name, in plain text on your computer. It is under History until you delete it.
- **Gmail.** Your model can't use Gmail's website, and results from a Gmail mailbox can't be used on websites.

## Mailboxes

You can connect a Gmail or Outlook mailbox. Nothing is connected unless you do it, and nothing is read until you choose what may be.

- **Services contacted.** For Gmail: `accounts.google.com`, `oauth2.googleapis.com` and `gmail.googleapis.com`. For Outlook: `login.microsoftonline.com` and `graph.microsoft.com`. Your computer talks to them directly. Nothing passes through us.
- **Permission asked for.** One of two, which you choose. Whole messages: Google's `gmail.readonly` or Microsoft's `Mail.Read`. Only sender, recipients, date and subject: `gmail.metadata` or `Mail.ReadBasic`. For Outlook it also asks for your basic profile and to stay connected. It cannot send, change or delete mail.
- **What is read.** Messages in the folders, dates and senders you chose, when a job or a preview needs them. Attachments are never opened.
- **What is saved.** The mailbox's address and your choices, until you disconnect it. Halfdoor holds messages in memory and does not save them. Your model app [may](#what-it-stores). An answer you release is saved as text Claude received, like any other.
- **Your sign-in.** Kept in memory until Halfdoor restarts or 8 hours pass without use. If you choose to stay signed in, it is encrypted in the `.halfdoor` folder with a key held by your operating system. It never goes to Claude or a log.
- **What Claude gets.** Answers released under your approval level, counts, and subject lines only if you choose to show them. It never gets the mailbox's address from Halfdoor, and can't search the mailbox by itself. It can suggest words to look for. The search runs on your computer, and you see the matches and choose which messages the model reads. If you show subject lines, a search of those alone runs without asking you.
- **What the makers see.** Halfdoor is registered with Google and Microsoft by the person who maintains it. Google shows that person daily totals: how many people signed in, how many requests were made and how many failed. It doesn't say who you are or what was read. Microsoft's pages don't spell out what it shows. We don't collect anything ourselves.
- **Disconnecting.** The Disconnect button deletes the sign-in and your choices. For Gmail it also asks Google to withdraw the permission. For Outlook you do that in your Microsoft account. If you connect the same Gmail account again with the smaller permission, Google may still list the wider one, so disconnect first. [How](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/MAIL.md#disconnect).

Halfdoor's use and transfer of information received from Google APIs to any other app will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. The use of information received from Google Workspace scopes will adhere to the [Google User Data Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), including the Limited Use requirements.

Data from Google Workspace APIs is not used to develop, improve or train AI or machine learning models by Halfdoor or its makers. What Anthropic may do with text you release depends on your Claude plan and its privacy settings. Before you connect a mailbox, turn off the setting that lets your chats improve Claude.

## What it stores

All of it is on your computer, in the `.halfdoor` folder in your home folder, readable only by your account:

- your settings, including folder paths, the address of any mailbox you connected, what may be read in it, and any words you asked to have hidden, in plain text
- your preferences for how answers are written, if you saved any, in plain text
- jobs you kept to use again, in plain text. Claude can read these
- how your model did on the short check and on answers you marked, as counts without any text or file names
- a log of activity, without file names or contents
- a copy of the text Claude received, including any folder and file names you chose to show
- results from open folders
- what your local model looked up online, if you allowed that: the words, the addresses and your file's name, in plain text
- what your local model did on websites, if you allowed that: the sites, what was filled in and sent, and your file's name, in plain text. Also the sites you named, and the sign-ins you made there, kept by the browser
- receipts
- results you haven't saved yet, with real details in them, only if you chose that
- your mailbox sign-in, encrypted, if you chose to stay signed in
- when it last looked for a new version and what it found, only if you let it look
- a technical log

If you have Halfdoor block Claude Code, it adds the paths of your private folders to Claude Code's own settings file and keeps a copy of the old file beside it. Claude Code may be able to read those paths.

If you add Halfdoor to your apps, it makes a small starter on your computer: in your own Applications folder on a Mac, in the Start menu on Windows, or in the applications menu on Linux. It holds the place where Halfdoor is installed and nothing about your files. You can remove it in Halfdoor, in Settings. On Windows and Linux, Halfdoor's window is Edge or Chrome with a separate profile in `.halfdoor`, apart from your own browsing. If no such window can open, your normal browser is used.

While Halfdoor runs, its history can show you your own file names next to what Claude received. Those names are in memory only. The lists of what was looked up and done online are the exception: they keep them until you delete it.

What you say in the private chat, and what the model answers, is in memory only in Halfdoor. Claude can't see it. It is gone when you press Clear or Halfdoor closes.

Letters, tables and documents you choose to save, with the real details in them, go in your own folder and stay there until you delete them. Until you save them, the results of a job you keep from Claude are in memory only. In Settings you can have them kept in the `.halfdoor` folder instead, so that a restart doesn't lose them. They then stay there until you remove the job, remove the folder, delete old records or change that setting. Results from a mailbox are never kept that way.

Apart from those, Halfdoor itself does not store private text that was never released. Your model app is a separate program and may. Ollama can save the full text of what a model read, in a form that can be read back. Version 0.3.0 and earlier do not prevent that. From version 1.0.0 Halfdoor prevents it by running its own copy of Ollama, and asks you first if it can't. Copies from earlier use may still be on your computer. [What we know about it, and how to clear them](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md). Other model apps may keep logs, so check their settings.

## How long it is kept

Until you delete it. In Halfdoor, under History, you can have Halfdoor delete old copies of what Claude received, results from open folders and receipts: when you press the button, after asking you, or automatically after a number of days you choose. Automatic deletion is off unless you turn it on, and runs only while Halfdoor is running. Old lines in the list of what was looked up online go together with the old copies of what Claude received. The activity log and your settings stay. Deleting here does not delete anything from Claude or from backups of your computer.

To erase everything, open Settings in Halfdoor, then What Halfdoor keeps, and press Delete everything. After you confirm, it stops all jobs, disconnects mailboxes, and deletes your history, settings, folder list and the rest of what is listed above. For Gmail it asks Google to withdraw the permission. For Outlook you do that in your Microsoft account. It does not delete your own files, what you saved with Halfdoor, what Claude received, the lines in Claude Code's settings, or text your model app saved by itself. It asks separately about models in Ollama. Uninstalling the plugin or extension alone does not delete what Halfdoor keeps. The steps are under [Remove it](https://github.com/JacksonAndrews17/Halfdoor/blob/main/README.md#remove-it).

## Who else gets it

- **Anthropic** receives what the Claude app receives, under [its privacy policy](https://www.anthropic.com/legal/privacy).
- **Your model app** receives the files' text, and [may save it](#what-it-stores) on your computer. Halfdoor refuses models it can recognize as cloud models. It cannot tell if another app quietly sends requests elsewhere.
- **Google or Microsoft**, if you connect a mailbox, sees that Halfdoor signed in and which messages it asked for. It gets no answers and nothing from your folders.
- **The search company you choose, and the websites it finds**, only if you let your model look things up. See [above](#looking-things-up-online).
- **The websites your model works on**, only if you let it. See [above](#doing-things-on-websites).
- **Your mail app**, only if you press "Open in my mail app" on a finished text and confirm it. It gets the title and the text, with real details in them, as a new message without a receiver. Most mail apps save that online at once, so your mail company can have it even if you never send it. Halfdoor can't send it or take it back.
- **Another computer in your home,** only if you turn that on and confirm it. The full text of files you use, private folders included, then goes to the model app on that computer over your home network, before anything is hidden. So do the names and words you asked to hide, when the model is asked to look for them, and what you write in the private chat. This is usually not encrypted, and Halfdoor tells you before you agree. That model app may keep its own logs, which Halfdoor can't check or delete. Turning it off ends jobs that are being read there. It can't undo what was sent. Every screen shows when it is on. Mail is never sent there. Halfdoor keeps that computer's address and the number of its network card, to recognize it.
- **Nobody else.** There are no analytics, no advertising and no sale of data. Nothing is used by us to train a model.

If you agree to download a model, Halfdoor asks Ollama on your computer to fetch a model, and Ollama contacts its own servers. Your files are not part of that.

The small model that looks for private details comes inside the desktop download. With the Claude Code plugin, Halfdoor downloads it once from its GitHub releases page, only after you say yes, and refuses a file that is not exactly the expected one. It runs on your computer and sends nothing.

Some models that you can add for single kinds of work come from huggingface.co instead of Ollama's library. Halfdoor downloads such a file only when you press Download, from one fixed address, and Ollama refuses it if it is not exactly the expected file. Hugging Face and its storage company then see your internet address, and nothing from your files.

You can add one more small model in Settings, which warns you about text in a file that gives an AI orders. Halfdoor downloads it once from huggingface.co when you press Add, and refuses a file that is not exactly the expected one. Hugging Face then sees your internet address, as with any download. Nothing about you or your files is sent, and the model works on this computer.

If you let Halfdoor look for new versions, it asks GitHub for its public list of versions once a day while it runs. It also asks when you press Look for a new version. GitHub sees your internet address and that the request comes from Halfdoor, under [its own privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). Nothing about you, your files or how you use Halfdoor is sent, not even which version you have. Halfdoor asks you before the first time, and you can turn it off in Settings. It never downloads or installs a version by itself.

Copy details for support, under Help, puts a short text about your computer and Halfdoor on your clipboard. It shows you the text first and sends it nowhere.

Installing from GitHub or npm shares the usual connection details with those services.

## Children

Halfdoor is not intended for people under 18.

## Changes and contact

Changes to this policy appear in [this file's history](https://github.com/JacksonAndrews17/Halfdoor/commits/main/PRIVACY.md). For questions, write to [jacksonandrews569@gmail.com](mailto:jacksonandrews569@gmail.com). Your message reaches the person who makes Halfdoor through Gmail, so leave private details out of it. You can also [open an issue](https://github.com/JacksonAndrews17/Halfdoor/issues), which is public. For something sensitive, use the [private report form](https://github.com/JacksonAndrews17/Halfdoor/security/advisories/new).
