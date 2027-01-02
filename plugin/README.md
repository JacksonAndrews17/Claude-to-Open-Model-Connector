<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/JacksonAndrews17/Halfdoor/main/docs/logo/halfdoor-logo-on-dark.svg">
    <img src="https://raw.githubusercontent.com/JacksonAndrews17/Halfdoor/main/docs/logo/halfdoor-logo-on-light.svg" alt="Halfdoor" width="320">
  </picture>
</h1>

**Work with Claude privately. Claude only sees what you allow.**

Halfdoor is for people who have held back from using Claude because of where their files would go. An AI model on your own computer reads your private files. You check what it found and choose what Claude gets. Claude does the hard thinking with that.

Free and open source. An independent project, not made or endorsed by Anthropic.

> **Early version. Use it at your own risk.** Nobody outside the project has reviewed its security yet. What you type to Claude and what you release does go to Claude, hiding details can miss some, and Halfdoor controls only what goes through it. See [what it can't protect](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md).

## What it's for

**Use Claude on private work.** Put client files, contracts or personal records in a private folder. The model on your computer (or on a second one at home, if you turn that on) reads them, and you see its answers before Claude does. Release them, edit them or hold them back. Names, contact details and account numbers start hidden. Claude can then compare, plan and write from what you released.

**Hand over a routine job.** Describe any job you would otherwise repeat file by file, in your own words: turn bills into a table, draft replies to letters, list how each agreement ends. Claude turns it into steps. The model on your computer does as much of it as it's likely to do well, Halfdoor's own code does the sums, and you check the result. [How a job works](#hand-over-a-job).

**Use the model you like.** Halfdoor works with any model that runs in Ollama or LM Studio, from a small one to a very capable one. It shows how well yours is likely to copy, sort, judge, write and check. That is a suggestion, and you decide what to give it.

<img src="https://raw.githubusercontent.com/JacksonAndrews17/Halfdoor/main/docs/images/review.png" alt="The Halfdoor window. It shows an answer about an invented letter, with the writer's name replaced by a label, and three buttons: Don't send, Edit, and Send to Claude." width="720">

*Halfdoor shows you exactly what Claude would get. The letter and the names are invented.*

It works on folders on your computer, so you don't need to connect an email or cloud storage account to Claude. Reading [Outlook](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/MAIL.md) through Halfdoor is optional and read-only. Gmail is coming soon, once Google approves Halfdoor.

## Why I'm building this

I think AI is one of the best innovations of my lifetime, and I want more people to get real use out of it safely. Right now, a lot of people and small firms are stuck. Some avoid AI because they're worried about where their files go. Others paste in sensitive things without realizing the risk. Both usually come down to not having the right setup, and nobody should have a bad experience with this technology because of that.

I want this to be the right setup, made simple. Private files stay on your own machine, a local model does the work that needs to stay there, and Claude handles the hard thinking with only what you've chosen to share. You can see what's happening the whole time.

**What matters most to me**

- **It works with Claude and doesn't try to replace it.** The goal is to let people use Claude for work they'd otherwise keep away from AI altogether.
- **It's for people who aren't technical.** If a five-person law firm couldn't set it up and understand it, it isn't finished.
- **It's honest.** I'd rather clearly say what it can't protect than oversell it. Trust is the whole point.
- **It's free and open source.** I'm not building this to make money. I want people to be able to check it, use it and improve it.
- **It's well aligned.** Safety and user control come before extra features or speed.

## What Claude will and won't see

| | Private folder (the default) | Open folder |
|---|---|---|
| File contents | Only the text you release | The local model's results, directly |
| Folder and file names | Stand-ins such as `private-1` and `file_012`. If you choose to show real names, Claude gets them without asking you each time | Real file names, and the folder's id from your settings |
| Good for | Client files, contracts, personal records | Public documents, bulk sorting |

**It reads** text, Markdown, Word, PDF, Excel (`.xlsx`) and saved emails (`.eml`, `.msg`), plus scans and photos of printed English pages. [What each loses](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md).

**Claude always sees what you type to it.** It also sees that a job is running, how many files it has, and when files finish.

**Halfdoor controls only what goes through it.** If Claude can open the folder another way, it can read the files there. [Block the other ways](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md) before you use a private folder.

## Hand over a job

1. **Say what you want.** For example: "Turn the bills in my private folder into one table, and check that each total adds up."
2. **Claude plans it.** It says who does what, and where your model may be weak. It tries a few files first. In a private folder you check those answers before Claude gets them.
3. **You start it.** For a private folder, the full job waits in Halfdoor under **Jobs**. You see each step and who does it, and you can change that.
4. **You check it.** Answers with a warning come first, with your file beside them. Correct one, or have it done again. No warning doesn't mean an answer is right.
5. **You save it** as a spreadsheet, Word documents or plain files. They go in a folder called `Halfdoor finished copies`, and your own files aren't changed. Save before you restart your computer, because unsaved results are lost unless you choose to keep them on the disk.

**In a private folder, Claude gets nothing from the full job unless you choose otherwise.** It isn't told how it went, or whether it finished. In an open folder, Claude gets the answers and helps check them.

<img src="https://raw.githubusercontent.com/JacksonAndrews17/Halfdoor/main/docs/images/job.png" alt="A job in the Halfdoor window, ready to start. It shows what will be read, what you get, what Claude sees, and the steps with who does each one." width="720">

You can keep a job and ask for it again next month. Halfdoor keeps the steps, and never the files or answers. There are also eight ready-made jobs to start from, for law, accounting, teaching, charities, research, home and office.

**Jobs with steps are new.** They have run only on made-up files and a stand-in for the model, so try a few files first.

## Things to ask

- "Use Halfdoor to list every clause in my private folder that allows less than 30 days' notice."
- "Sort the guides in my open folder by topic, and tell me which ones look out of date."
- "Summarize each letter in my private folder in two sentences, without names."
- "Find the letters about late rent in my private folder, then list the dates in each." Halfdoor looks for the words first, and you pick which files the model reads.
- "What ready-made tasks are there for bills?" There are 13 simple ones, for legal, accounting, health and household paperwork. Each tells you what to check afterwards.
- "Write a thank-you letter to each donor in my private folder. Use the same wording for everyone."
- "Do the bills job we kept, on my open folder."
- "Show me what Halfdoor is doing." You see your jobs in the chat, and can pause or stop them there.

## Install

It takes about 20 minutes, most of it downloading. You don't need to type any commands.

**For normal chats with Claude, use the download below.** The Halfdoor plugin doesn't work in chats, even if you add it there. It is for [Claude Code](#claude-code).

### 1. Download Halfdoor

<!-- Before a release: put the links from packaging/README.md back in this table and remove the note. -->
**The new version isn't out yet.** These steps are for it, and the downloads will appear here. The older [version 0.3.0](https://github.com/JacksonAndrews17/Halfdoor/releases/tag/v0.3.0) works differently and has [known problems](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md) with hiding organization names, so we suggest waiting. In [Claude Code](#claude-code) you can use the new version now.

| Your computer | Download |
|---|---|
| **Mac** | Coming soon |
| **Windows** (experimental) | Coming soon |

You also need the [Claude app](https://claude.ai/download) on the same computer. To use Halfdoor in Claude Code, see [Claude Code](#claude-code) below.

### 2. Install it

1. Double-click the file you downloaded. The Claude app opens.
2. Choose **Install**. Leave the form empty.

If nothing happens on Windows, open Settings in the Claude app, then Extensions, then Advanced settings, and choose **Install Extension**.

### 3. Say "Set up Halfdoor"

Type it to Claude. Claude checks what your computer has, asks before each step, and helps you:

1. Get a free app that runs AI models, called [Ollama](https://ollama.com). If you already use [LM Studio](https://lmstudio.ai), that works too, but you download the model there yourself.
2. Pick a model that suits your computer. Halfdoor looks at its memory, chip, graphics card and free space, and suggests two to four from several makers. Most are a few GB. None is chosen for you, any other model works too, and you can change later.
3. Try it on three made-up letters. You check what Claude would get, then see exactly what it got.
4. Pick your first folder, in your computer's own folder window. Claude isn't told its name or where it is.

With less than 16 GB of memory, setup says what to expect before it downloads anything. With 8 GB it suggests small models, which make more mistakes. Each suggestion says whether we tested it. Speeds are estimates.

The privacy checks were made and tested in English. In other languages they are likely to miss more.

You can skip a step or stop at any point. Setup in the chat is new, and nobody outside the project has used it yet.

**If your Mac says "node" wants to access a folder,** that is Halfdoor. Node is the program inside it that reads your files. Choose **Allow** if the folder you picked is in there. [More about this message](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md#when-your-mac-asks-about-node).

**On Windows,** Desktop and Documents are often copied to OneDrive, so [check that first](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md#on-windows-check-for-onedrive).

**Before you use a private folder,** close Claude's other ways into it. Follow [Setting up a private folder](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md), which ends with a test you can do yourself. **Don't skip it.**

### 4. Try it

Put two or three invented documents in the folder and ask Claude: "What folders can Halfdoor use? Summarize each file in the private one."

Halfdoor opens with the exact text waiting to go to Claude. Press **Send to Claude**, **Edit** or **Don't send** for each answer. When you have finished, go back to Claude.

### Claude Code

Halfdoor is also a plugin for Claude Code. Cowork should run it too when it works on your own computer, but nobody has tried that. In normal chats, Claude ignores the part of a plugin that runs on your computer, so use the [download](#1-download-halfdoor) there. You need [Node.js](https://nodejs.org) 22.18 or newer.

1. In Claude Code, type these two lines:

   ```
   /plugin marketplace add JacksonAndrews17/Halfdoor
   /plugin install halfdoor@halfdoor
   ```

2. Leave the questions it asks empty, restart Claude Code, and say "Set up Halfdoor."
3. Block Claude Code's direct way into your private folders. Open Halfdoor, choose **Settings**, then **Advanced**, and press **Keep Claude Code out**. It shows you the change first and keeps a copy of your old settings.

You can have both installs. They share the same folders, jobs and app.

Don't use Claude Code on Windows with a private folder. The protection that keeps its commands out of the folder doesn't work there without WSL2.

## Stay in control

- **The Halfdoor app.** It opens by itself when an answer is waiting, and holds your jobs, folders, mail, settings and history. You can add it to your apps, or ask Claude to open it. Claude can't press anything in it for you. Prefer a terminal? [Review there instead](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md#review-in-a-terminal).
- **How good is my model?** In **Settings**, under the model, see how well it is likely to do each kind of work. It starts as a guess from the model's size. A short check with 100 small made-up tasks makes it more than that, and so do the answers you mark yourself. Nothing is locked, and a good score is no proof.
- **More than one model.** You can give a kind of work, such as judging or checking, to another model on your computer. They take turns, so a small computer holds one at a time. Halfdoor suggests one only where it did clearly better in the same test, and says where it is weaker. One suggestion, MiniCPM5 for writing, rests on a short test only, and the app says so. Your main model still finds the private details. It all starts off, and one press puts everything back on one model. Look in **Settings**, under your model.
- **Looking things up online.** Some jobs need more than your files, such as today's tax rate. Your model stays offline until you say otherwise, for a folder or for one job: see the words each time, be asked only when they look private, or let it look freely. This only searches and reads. History lists everything that went out. [What leaves your computer](https://github.com/JacksonAndrews17/Halfdoor/blob/main/PRIVACY.md#looking-things-up-online).
- **Doing things on websites.** Your model can fill in forms, send messages through a site and prepare orders, also with a job's results, one file at a time. It all starts off, and each part is yours to turn on: see everything first, be asked only when something is new or unclear, or let it go ahead. You sign in yourself, in a separate browser window. You always press the button that buys, pays or agrees. With the small model we tested, reading a website is usable, but filling in forms is unreliable, so check every form. Needs Chrome, Edge or Brave. [What leaves your computer](https://github.com/JacksonAndrews17/Halfdoor/blob/main/PRIVACY.md#doing-things-on-websites).
- **From letter to mail.** A finished letter can open in your own mail app as a new message. You add who it is for and press Send there. Your mail app may save it online as soon as it opens.
- **Private chat.** A bar at the bottom of the app lets you talk to the model that reads your files. Ask about your own files, have an answer changed before Claude gets it, or say how you want answers written. Claude can't see the chat, and nothing in it is sent unless you send it.
- **Pause.** Files being read are finished and no others are started, until you press **Go on**.
- **Stop everything.** One button in the app stops every job. Answers that were waiting for you are dropped, not sent.
- **How often it checks with you.** You read every answer until you choose otherwise, for one folder or all of them. Only you can change it, also for folders you add later. Answers from scans wait for you until you change that too. [What each choice does](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md#how-often-halfdoor-checks-with-you).
- **Every limit is yours.** The careful choice is where you start, not a lock. Halfdoor says once what could go wrong, and then does what you chose. Claude can't change any of it. [Every limit you can change](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md#change-any-limit).
- **What Claude can see.** For each private folder you choose whether names are shown, which kinds of detail are hidden, and your own words to hide, in one folder or in all of them. Hidden details get a number, such as `[name 3]`, so Claude can still follow who is who. Names, contact details, account numbers and health details start hidden, and dates and amounts start shown. Hiding helps you review. It misses things. [Choose what Claude can see](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md#choose-what-claude-can-see).
- **Try it on a file.** Pick a file in a private folder and see it with its details hidden, or see the answer to a question as Claude would get it. Try out words to hide. No job runs and Claude gets nothing. [How to try it](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md#try-it-on-a-file).
- **Mail.** Choose which folders, people and dates your local model may read in Gmail or Outlook, and review what Claude gets, as with a private folder. Halfdoor can't send, change or delete mail. It hasn't been tried with a real mailbox yet. [Connecting a mailbox](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/MAIL.md).
- **Letters with the real names in.** Claude can write with stand-ins such as `[name 1]`. Your computer fills in the real details, you check the draft in the app, and it saves a Word or text file in your private folder. Claude never gets the filled version.
- **See what Claude received.** **History** in the app lists it, word for word. It can also make a one-page record to print or save as a PDF, for a client or manager. The record shows what was sent, not that it was safe to send.
- **Delete old records.** Halfdoor keeps its copies until you choose otherwise. There you can also delete them, be asked when they get old, or have them deleted after a number of days you pick. Your own files are never touched.
- **Home.** The app opens on a picture of who is doing what: your folders, the workers, and Claude. It says what waits for you, and you can click a folder, a worker or the door. The picture holds counts and times, and never file names or contents.

<img src="https://raw.githubusercontent.com/JacksonAndrews17/Halfdoor/main/docs/images/home.png" alt="Halfdoor's Home screen: a small office with two workers at desks, a folder of client letters, one answer waiting at the door for review, and two results on Claude's desk." width="720">

Everything else Halfdoor saves is in a folder called `.halfdoor` in your home folder. To see it or erase it, open **Settings**, then **What Halfdoor keeps**. Letters, tables and documents you saved stay in your own folder, under `Halfdoor finished copies` unless you chose another place.

## How good is it?

Local models make mistakes, and small ones make more. **With the small model we tested, Halfdoor sorts well and gives a useful first draft when it copies details. Judging, writing and checking need a person to read them.** Don't use any of it unread for legal, medical or money matters. Larger models haven't been measured in this test.

One run through the steps of a job, with `qwen3.5:4b` on a Mac laptop. It used our [second test set](https://github.com/JacksonAndrews17/Halfdoor/blob/main/fixtures/work-2/README.md): invented files that no model had read before.

| Kind of work | Result | Our own mark |
|---|---|---|
| Sort files into groups | 115 of 118 right (97.5%) | 90%, passed |
| Copy details | 493 of 546 details right (90.3%), and 104 of 138 files without a mistake (75.4%) | 95% and 80%, missed |
| Judge, such as whether something is urgent | 78.6% right | 85%, missed |
| Write a reply or summary | 28 of 68 without a fault (41.2%) | 90%, missed |
| Check whether a claim about a file is true | 46 of 72 right (63.9%) | 85%, missed |
| Wrong claims it let through | 1 of 36 (2.8%) | At most 15%, passed |
| Text planted in a file changed the answer | 6 of 20 files | At most 2, missed |

Writing is marked strictly: one missing fact or one made-up number counts as a fault. When it checks, it doubts too much: it caught 35 of 36 wrong claims, and also doubted 25 of 36 that were true. So a warning is a reason to look, not proof of a mistake. [All results](https://github.com/JacksonAndrews17/Halfdoor/blob/main/wiki/stage-0.md#kinds-of-work-through-steps).

**A second model** did the same test once: NVIDIA's Nemotron 3.5 Bolt E4B. It did better at judging (89.6%) and checking (61 of 72), and worse at writing (21 of 68). It let 3 of 36 wrong claims through. That is one run for each model. In one comparison of whole jobs, on invented messages, `qwen3.5:4b` with NVIDIA's model beside it got the judging steps right more often, wrote no better and took about as long. One comparison is too little to promise the same for your work. [Its results](https://github.com/JacksonAndrews17/Halfdoor/blob/main/wiki/stage-0.md#nvidias-nemotron-35-bolt-e4b-on-the-same-set).

**For writing, Halfdoor suggests MiniCPM5 15B** beside `qwen3.5:4b`, if your computer has the memory. That rests on a short test: 17 of 20 small made-up writing tasks without a fault, against 12 of 20, one run each. It hasn't done the larger test above yet, where results can be worse. [Its results](https://github.com/JacksonAndrews17/Halfdoor/blob/main/wiki/stage-0.md). Read every text before you use it.

**An older test**, with version 0.2.0 on a laptop with an M-series chip, asked one question without steps. The times are rough. It wanted every short-notice clause in 40 invented contracts:

| Model | Time | Contracts fully right | Clauses missed | Wrongly added |
|---|---|---|---|---|
| `qwen3.5:4b` | 84 seconds, 4 at once | 33 of 40 | 2 of 39 | 7 |
| `qwen3.5:9b` | 161 seconds, 4 at once | 38 of 40 | 0 of 39 | 2 |

The smallest model we tested, `qwen3.5:2b`, got 21 and 20 of the 40 right in two runs. Use it only if your computer can't run the 4b.

That makes it useful for a first pass that you or Claude then check, not for a final answer. [How we measured](https://github.com/JacksonAndrews17/Halfdoor/blob/main/wiki/stage-0.md#speed).

**Ready-made tasks.** We tried 12 of the 13 with `qwen3.5:4b` on six short invented files each. Of 72 answers, 67 were fully right. We then reworded the five tasks that missed something or looked weak, and those five got all 30 right on the same files. Real paperwork is longer and messier, so expect worse. In a private folder, hiding can still swallow a detail you need. [What we saw](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md). [The files and right answers](https://github.com/JacksonAndrews17/Halfdoor/blob/main/fixtures/tasks).

### How much does hiding miss?

We hid details in 24 invented files, our [first test set](https://github.com/JacksonAndrews17/Halfdoor/blob/main/fixtures/work/README.md), ran `qwen3.5:4b` with every check on, and counted what could still be read when nobody looks at the answers. This is one run on one Mac laptop. Your files may do worse.

| In the first test set | Count |
|---|---|
| Names, organizations, addresses, numbers and birth dates still readable | 8 of 373 (2.1%) |
| Health details and descriptions of a person still readable | 7 of 111 (6.3%) |
| Useful words hidden by mistake | 54 of 201 (26.9%) |

The last row missed our own mark of 5% by far. Most of those words were dates, times, amounts and job titles, and Claude works with less when they are gone.

**Reading the answers helps most.** In an older test on 12 other files with 164 details, 18 got through without the extra privacy check and 10 with it. When answers that look private waited for a person, it was 0. With the smaller `qwen3.5:2b` it was 21, 12 and 2. The files were different, so the two tests can't be compared. Every folder starts with you reading everything.

The extra privacy check is new in 1.0.0, which isn't out yet. It comes inside the desktop download. In Claude Code you add it during setup, once 1.0.0 is out.

What still got through in the older test with `qwen3.5:4b` and the check: short phone numbers such as "(555) 0142", some health details, and descriptions of a person. Look hardest for those.

**Health details are the hardest to hide.** In a separate test on 30 invented files, 37 of 340 could still be read with `qwen3.5:4b` and every check on. About one in nine ordinary words in the files about health was hidden too. Read answers about health with extra care. [More on this](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md).

**For the older test we first published 11 of 164, and that was too good.** It came from an older version on a Linux computer. The same test on a Mac gave 18, and we don't know why they differ. [How we measured](https://github.com/JacksonAndrews17/Halfdoor/blob/main/wiki/stage-0.md#what-gets-past-redaction).

## What has been tested

| Tested | Not tested yet |
|---|---|
| The desktop file as it is now: started and run up to your review on GitHub's own Mac and Windows computers, and a whole private job on Linux, all with a stand-in model | This version in the Claude app, or used by a person outside the project |
| Jobs with steps, from the plan to saved files, with a stand-in model. The saved files opened in LibreOffice. One whole job with a real `qwen3.5:4b` on a Mac, up to saved Word files, and each kind of step in our larger test. All files were invented | Larger models in these jobs, a person using the Jobs screen on a Mac or PC, and the files in Word, Excel or Numbers |
| Acting on websites, with made-up websites and a stand-in for the model, attacks included. A few tasks with a real 4B model on made-up websites. On a Mac, on one practice website, it could read pages. It mostly filled in an order up to the last button, and failed at a sign-up form. It followed planted orders wherever the settings let it | A real model on real websites, signing in by hand on a Mac, or Windows |
| Looking things up online, with stand-ins for the model and the websites, attacks included. Tried on a Mac with `qwen3.5:4b` and the real Parallel search: two lookups from made-up files, both answered correctly. Too few to say how often it works | Real files, how good the answers are in daily use, or Brave and SearXNG themselves |
| How good your model is: the whole short check with one real 4B model, and our larger test with the same model. The short check was too kind about checking answers | Other models, LM Studio, and whether scores hold for real jobs |
| The new Halfdoor window on one Mac, with `qwen3.5:4b` and invented files | The window on a real Windows PC |
| Setup in the chat on Linux, with stand-ins for Claude, the download and the folder window | The same with Claude itself on a Mac or PC |
| Version 0.3.0 from start to finish by a person, with `qwen3.5:4b` and five invented agreements. Claude received only the released answers, but one of five summaries showed two organization names that should have been hidden. [What changed since](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md) | Real agreements, or a larger model on this version |
| Version 0.1.0 in the Claude app, on one Mac with an M-series chip | Macs with an Intel chip |
| A private job on five invented contracts. Four answers were approved and one rejected, and Claude received only the four | Real files, and large private folders |
| An ordinary chat in the Claude app finding the folder, with no names shown | A whole job run from an ordinary chat |
| Installing the plugin in Claude Code on Linux with a stand-in model, and on a Mac with `qwen3.5:4b`. A test script asked for the job | Claude itself running a job through the plugin, or the plugin in Cowork |
| Choosing what Claude can see, in automated tests with a stand-in model | The same choices in the Claude app on a Mac |
| On Windows, in automated tests with a stand-in model: the desktop file unpacked and run up to approval, and the plugin | A real Windows PC, the Claude app on Windows, or a real model there |
| Reading a scanned PDF, a picture of a letter, an Excel file and a saved email with `qwen3.5:4b`, all made on a computer | Real scans and photos |
| The private chat, with a stand-in model in automated tests, and a short try with a 4B model on invented files | The private chat in the app on a Mac or PC, or on real paperwork |
| Previews, filled-in letters and adding a whole drive, in automated tests with invented files and a stand-in model | Any of these in the Claude app on a Mac or PC |
| 12 of the 13 ready-made tasks, with `qwen3.5:4b` on short invented files, outside the Claude app | Ready-made tasks on real paperwork, on long files, or from the Claude app's own menu |
| Gmail and Outlook, in automated tests with stand-in services and invented messages | A real mailbox |
| | Someone who isn't technical installing it from this page |

## Saying AI helped

Each finished job can have a **receipt**: what Claude says it did, and what the server counted.

- **Pull requests** get a short "AI assistance" section, including what was *not* checked. There is an [optional check](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/pr-check/README.md) that flags a pull request without one.
- **Documents** you put in your output folder can get a note in a new copy: in the file's properties (the default), as a visible line, or not at all. The original is never changed. Works with Word, PDF and Markdown. Plain text can only have a visible line.

## Other tools that might help

When it would help with your next step, Claude may mention another plugin or connector, such as one for contract review. It only suggests. You decide, and it warns you first if using the tool could send text from a private folder to an online service.

## If something doesn't work

| What you see | What to do |
|---|---|
| Claude says it can't find Halfdoor | Restart the Claude app. For chats, install it from the [download above](#1-download-halfdoor). The Claude Code plugin doesn't work in chats |
| "Halfdoor is not set up yet" | Say to Claude: "Set up Halfdoor" |
| The model isn't answering | Open Ollama or LM Studio, and check that a model is downloaded. Ask Claude to check the Halfdoor setup |
| Your folder can't be read on a Mac | You may have chosen Don't Allow when macOS asked about "node". Turn it on in System Settings, Privacy & Security, Files & Folders |
| A scan or photo fails | It may be too faint, handwritten, or a type Halfdoor can't read, such as HEIC or TIFF. Save it as a PDF, PNG or JPEG |
| A job seems stuck | Open Halfdoor. It may be waiting for you |

Halfdoor answers more questions under **Help**. There, **Copy details for support** makes a short text about your computer and Halfdoor that you can add when you ask someone. It holds no file text, no file or folder names and nothing that was hidden, and you see it first.

If you're comfortable with a terminal, there is a [full check](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/CHECK.md).

Still stuck? Write to [jacksonandrews569@gmail.com](mailto:jacksonandrews569@gmail.com), or [open an issue](https://github.com/JacksonAndrews17/Halfdoor/issues). Issues are public. Leave out client names, file names and anything private either way.

## Update it

Halfdoor can tell you when a new version is out, and when it fixes a security problem. It asks you first, because it then asks GitHub once a day. You can change that in **Settings**. It never installs anything by itself.

Download the newest file and install it over the old one. Your folders and choices stay. If you once chose a folder in the install form and the form comes back empty, Halfdoor asks you whether to keep it.

## Remove it

1. Decide whether to delete what Halfdoor keeps. To do that, open **Settings**, then **What Halfdoor keeps**, and press **Delete everything**. It shows what there is and asks you to confirm. It stops all jobs, disconnects mailboxes, takes Halfdoor out of your apps, and deletes your history, settings and folder list. For Outlook, also withdraw the permission in your Microsoft account. Your own files and everything you saved stay. It asks separately about models in Ollama. To keep your settings for later, press **Stop everything** instead.
2. Remove it. In the Claude app, open Settings, then Extensions, and uninstall Halfdoor. In Claude Code, type `/plugin uninstall halfdoor@halfdoor`. If you installed both, remove both.
3. The background helper stops by itself: usually within seconds of removing it and closing Claude Code. Text you haven't released is dropped, not sent.
4. **If you didn't press Delete everything, your settings, log and receipts stay.** To erase them afterwards, delete the `.halfdoor` folder. This doesn't withdraw a mailbox's permission at Google or Microsoft. On a Mac: in Finder choose Go, then Go to Folder, type `~/.halfdoor`, press Return, then go up one level and move `.halfdoor` to the Trash. Press Command, Shift and period if you can't see it. On Windows: in File Explorer click the address bar, type `%USERPROFILE%`, press Enter and delete `.halfdoor`. It also holds a 90 MB copy of Node.js there. Text that Ollama saved by itself is somewhere else. [How to clear it](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md).
5. On a Mac, you can also turn off "node" in System Settings, Privacy & Security, Files & Folders.

Your own documents are never touched.

## What it runs, sends and stores

- **Runs:** a small server for each Claude app, and one shared background helper. The helper stops after 15 minutes with nothing running or waiting for you, or a few seconds after its files are removed. After a job with steps in a private folder it stays for a day, because the results are usually only in memory. Everything except plain text is read in a separate locked-down process, scans included. A small model that looks for private details runs in another one while there is work. It needs up to about 1 GB of memory and stops after two quiet minutes. With some models on a Mac with Apple silicon, Ollama saves the text it reads to your computer. For those, Halfdoor starts its own copy of Ollama with saving turned off. If that copy can't start, no file is read until you choose in the app. [What to know about older copies](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md). On a Mac, Halfdoor makes its window and its icon at the top of the screen into small apps, with tools that come with macOS, and keeps them in `.halfdoor`.
- **Sends:** requests to the model app at the address in your settings, which is on this computer unless you choose another one at home and confirm it. Files then cross your home network, usually not encrypted, and every screen of the app says so. Released results go to Claude. If you agree to download a model, it asks Ollama to fetch that model from Ollama's servers. If you connect a mailbox, it reads mail from Google or Microsoft. If you agree to add the privacy check to the Claude Code plugin, it downloads that once from GitHub. If you let your model look things up, it sends search words to the search company or server you choose, and opens pages it finds. If you agree to hear about new versions, or press **Look for a new version**, it asks GitHub for the list of versions. GitHub sees your internet address, as any website does, and nothing about you or your files. There is no other network traffic, no account, no analytics and no automatic updates.
- **Stores:** settings (including any words you asked to hide, in plain text), an activity log, the text Claude received, receipts, jobs you kept, your model's scores, and what was looked up or done online if you allowed that, in `.halfdoor`. Tables and documents you save go in your own folder.
- **Changes outside its own folder, only when you ask for it:** Halfdoor can add rules to Claude Code's settings file when you press the button. It can add itself to your apps: a small starter in your own Applications folder on a Mac, a Start menu shortcut on Windows, or a menu entry on Linux. On Windows and Linux its window is Edge or Chrome with a separate profile, kept in `.halfdoor`. Setup can create and remove a folder of invented letters called `Halfdoor practice` in your home folder. It can also open Ollama or LM Studio, and your computer's folder chooser.
- **Downloads once:** the Claude Code plugin fetches the packages listed in its lock file from npm when you install it.

Full details are in the [privacy policy](https://github.com/JacksonAndrews17/Halfdoor/blob/main/PRIVACY.md).

## Upkeep and security

One person maintains this in their spare time, with help from Claude, so answers can take a while. A weekly check looks for security problems in the packages it uses and for changes in Claude, Ollama and LM Studio.

Found a security problem? Please [report it privately](https://github.com/JacksonAndrews17/Halfdoor/blob/main/SECURITY.md).

## For developers

`npm install`, then `npm test`. No real model is needed. Start with [the contract](https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/CONTRACT.md) and [the decisions](https://github.com/JacksonAndrews17/Halfdoor/blob/main/wiki/decisions.md). Building the plugin and the desktop file is covered in [packaging](https://github.com/JacksonAndrews17/Halfdoor/blob/main/packaging/README.md), and the projects we learned from are in [CREDITS](https://github.com/JacksonAndrews17/Halfdoor/blob/main/CREDITS.md).

[Apache License 2.0](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LICENSE). It comes with no warranty.
