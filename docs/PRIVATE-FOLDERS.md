# Setting up a private folder

This guide is for people who have never opened a terminal. You will only edit settings and click buttons.

> **Practise with invented files only** until [LIMITATIONS.md](../LIMITATIONS.md) says otherwise.

Setting up well **lowers the risk that Claude reads a private file directly. It does not remove it.**

## What private mode covers

Private mode covers only what goes through Halfdoor. A model on your computer, or on [another one at home](#use-a-model-on-another-computer-at-home) if you turn that on, reads the files. Claude gets only the text released under the folder's approval level, sees made-up file names such as `file_012` unless you [choose to show the real ones](#choose-what-claude-can-see), and gets error codes instead of full error messages.

It does **not** cover:

- **Other ways into the folder.** If Claude can open the folder itself, private mode is bypassed.
- **What you type or paste into Claude.** Claude sees all of it, including your instructions for a job.
- **What Claude already received.** Making a folder private later does not take anything back.
- **Everything sensitive in released text.** Automatic hiding of names and numbers misses things. Health details are easy for it to miss, so check for those yourself.
- **Other programs running under your account,** including commands Claude runs. They could read files, change settings or imitate your approval.

Words used here: **Claude Code** is Claude's coding tool. **Claude Desktop** is the Claude app on your computer. **Cowork** is a mode in that app that works on your files. A **local server** is a small add-on program that gives Claude extra abilities.

In the steps below, `/path/to/contracts` stands for your private folder.

## Step 1: add a deny rule in Claude Code

Skip steps 1 and 2 if you never use Claude Code.

**The quick way:** open Halfdoor, choose **Settings**, **Advanced** and **Keep Claude Code out**. It shows the lines it will add for your private folders, and adds them when you press the button. Your other settings stay, and a copy of the old file is kept beside it as `settings.json.before-halfdoor`. Do it again after you add a folder. Then restart Claude Code and carry on at step 3. On Windows it adds the rule but not the sandbox, which doesn't work there.

It won't add a rule for a whole home folder, drive or computer, because that would stop Claude Code from working. Add the folders inside it that matter most as well, and each one gets its own rule.

To do it by hand instead:

1. Open the Claude Code settings folder.
   - Mac: in Finder, press Command, Shift and G together, type `~/.claude` and press Return. (`~` means your home folder.)
   - Windows: in File Explorer, click the address bar, type `%USERPROFILE%\.claude` and press Enter.
2. Open `settings.json` in a plain text editor. On a Mac, use TextEdit and choose Format, then Make Plain Text. On Windows, use Notepad. If there is no such file, create it.
3. Add the rule. In an empty file, this is everything you need for steps 1 and 2:

```json
{
  "permissions": {
    "deny": ["Read(//path/to/contracts/**)"]
  },
  "sandbox": {
    "enabled": true,
    "allowUnsandboxedCommands": false
  }
}
```

How to write the folder in the rule:

- A full path starts with **two** slashes: `Read(//path/to/contracts/**)`. With one slash the rule does not protect your folder.
- A folder inside your home folder can start with `~/`: `Read(~/contracts/**)`.
- Spaces are fine. Do not add backslashes.
- On Windows, write `C:\path\to\contracts` as `Read(//c/path/to/contracts/**)`.
- If a folder name contains `*`, `?`, `[`, `]`, `{` or `}`, rename it first. These have special meanings in rules.

If the file already has settings, add these entries to it and keep the rest. A missing comma or bracket stops the whole file from working.

## Step 2: turn on the shell sandbox

A deny rule is not enough. In our test on a Mac, it blocked Claude Code's own file reading and a simple command, but **a short script still read the file**.

The sandbox is a limit set by your computer's operating system on the commands Claude runs. The two `sandbox` lines in step 1 turn it on. The second line stops Claude from asking to run a command outside it.

- Mac: nothing to install.
- Linux and WSL2 (Linux running inside Windows): two extra programs, `bubblewrap` and `socat`, are needed.
- Windows without WSL2: **the sandbox does not work.** Do not use Claude Code on a computer holding your private folder.

Anthropic's documentation says the sandbox is not a security boundary. It covers commands only, not other local servers. Commands you have excluded from it, and commands you type yourself after `!`, still run outside it.

*Documented, not tested by us:* that the sandbox applies your deny rule to scripts. We saw the folder appear on its blocked list but did not try to break through.

## Step 3: remove other local servers that can read files

In our test, another local server with file access (Desktop Commander) **read the file despite the deny rule**. The sandbox does not limit local servers.

In Claude Desktop:

1. Open the Claude menu in your computer's menu bar, then **Settings**, then **Developer**, then **Edit Config**. This shows the file `claude_desktop_config.json`.
2. Remove Desktop Commander and any other server that can read your private folder. Check every folder listed for a file server. Keep `halfdoor`.
3. Save, then quit Claude Desktop completely and open it again.

Also turn off any installed extensions that can read files (look in Settings), and in Claude Code type `/mcp` to see its servers. Halfdoor does not check either of these for you. If you cannot tell what a server can do, remove it.

## When your Mac asks about "node"

Your Mac may say "node" wants to access your Desktop, Documents or Downloads folder. That is Halfdoor. Node is the program inside it that reads your files. Choose **Allow** if the folder you picked is in there.

- macOS asks about the whole Desktop, Documents or Downloads folder, even if you picked one folder inside it. Halfdoor limits itself to the folder you picked. macOS does not enforce that limit.
- To give it less, make a new folder directly in your home folder (in Finder, choose Go, then Home) and pick that one. By our reading, macOS doesn't ask about folders there. We haven't tested this yet.
- To turn it off later, open System Settings, then Privacy & Security, then Files & Folders, and switch off the access under node. Halfdoor then can't read a folder kept there.

## On Windows, check for OneDrive

Windows often keeps Desktop, Documents and Pictures in OneDrive, which copies them to Microsoft's servers. Halfdoor doesn't change that. If your files should stay on your computer only, put them in a folder OneDrive doesn't cover, such as `C:\Users\you\Private work`. In File Explorer, folders kept in OneDrive show a cloud or a green tick next to their name.

## Do not attach the folder

Never add the private folder, or a folder that contains it, to a Claude Desktop chat, project or Cowork session, and do not upload its files. In Claude Code, do not start it in that folder or a folder above it, and do not add it as an extra folder.

The same goes for smaller ways of adding a file. Typing `@` and picking a file adds that file to the conversation. On a Mac, Claude Desktop's Quick Entry box, or `@` followed by an app's window, can add a screenshot or the file you have open in another app. Close private files before you use these. Private mode does not see or stop any of them.

## While Halfdoor is open

Halfdoor shows your private text so you can check it. **Do not let Claude control your browser or your screen while it is open.** Turn off computer use and browser control, such as Claude in Chrome, first. Otherwise Claude could read the window or press Send to Claude.

## How often Halfdoor checks with you

You choose for each private folder, or for all of them at once in **Settings**. The first choice is where every new folder starts, unless you pick another start under **Settings**, **Advanced**. A whole drive or home folder always starts with the first. Answers from scans and photos wait for you whatever you choose here. You can [change that too](#change-any-limit).

| Choice | What goes to Claude | Suits |
|---|---|---|
| **Read every answer** | Nothing until you send it | Sensitive files, new setups |
| **Read each job once, as one list** | Nothing until you have read the finished job | A task you trust, with a final look |
| **Ask me only when something looks private** | Answers with nothing flagged go by themselves. The rest wait for you | Routine jobs |
| **Don't ask me** | Everything, with the details Halfdoor finds hidden | Low-risk files |

The last two rely on automatic hiding to catch everything, and it will not. Checking less needs your confirmation in the app. Checking more applies at once. Claude has no tool to change either. An answer longer than about 800 words waits for you in any case. You can raise that in the same place, to about 12,000 words.

Under **Advanced** in a folder you can also **pause protection** for a set time (30 minutes unless changed, 8 hours at most). Nothing is hidden or held then, except answers from scans, which wait unless you changed that. Use it only with invented files.

In the settings file these are `ask_every`, `ask_per_job`, `ask_if_flagged`, `auto` and `bypass`.

## Use a model on another computer at home

If you have a stronger computer, it can do the reading. Most people don't need this, and it is less private: the text of your files leaves your computer and crosses your home network, usually without encryption.

1. On the other computer, let its model app be used from the network. In LM Studio that is [**Serve on Local Network**](https://lmstudio.ai/docs/developer/core/server/serve-on-network). Ollama explains its own way [here](https://docs.ollama.com/faq). Every device on your network can then use that model, so do this only on a network you trust.
2. In Halfdoor, open **Settings**, then the model that reads your files, then **On another computer at home**. Type the other computer's address, such as `192.168.1.20`.
3. Choose a model, read what will travel, and confirm.

Every screen then shows that your files are read there, with a button to go back. Going back ends jobs that are being read there, and can't undo what was sent. The model app there may save the full text, and Halfdoor can't prevent or delete that. If the other computer is off, jobs stop. Halfdoor doesn't switch by itself. If its address changes, set it up again, or give it a fixed address in your router. Mail is never read there.

## Review in a terminal

If you would rather stay in a terminal, run `halfdoor review --here` in your own terminal window, not inside Claude Code. Halfdoor asks you to allow it in its window, with a matching number. Then **s** sends an answer to Claude, **d** holds it back, **c** compares it with your file and **q** quits. Editing and settings stay in the app.

## Change any limit

Halfdoor starts careful. Every choice below is yours to change, in the Halfdoor window. A looser one shows one warning and needs your yes. After that Halfdoor does what you chose and doesn't ask again. Going back to the careful one is one press. Claude, a file or a web page can't change any of them.

Under **Settings**, **Advanced**:

| Choice | Starts as | What could happen if you change it |
|---|---|---|
| Answers read from scans | Always wait for you | A misread name may not be recognized, and then goes to Claude unhidden where you chose not to be asked |
| Answers a check could not finish | Always wait for you | Part of the answer may not have been searched for private details |
| Useful words: prices, times, days and job titles that your model hides by mistake | Hide them too | A day or a job title can say who someone is to a person who knows them. Mail, and folders where you hide dates or amounts, stay as they are |
| When a job needs only some files | You pick them | Claude can search inside your private files and is told how many match. That alone can say something, such as whether a name is in any of them |
| Files that are left out | Hidden files, files named like passwords, and Halfdoor's own copies | Passwords in those files can end up in an answer, and a draft can be taken for one of your own papers |
| Where unsaved results are kept | In memory | On the disk they survive a restart. They hold real names, and programs you run could open them |
| Saving under a name that is taken | Keep both | The earlier file is gone, with any changes you made in it |
| Claude may have an answer done again | A few times | Your computer can be busy for a long time |
| What buttons inside Claude may do | Stop, pause and open | They can also start a private job and go on. Claude could press them, and could tell that a private job was started |
| Longest answer that may go unread | About 800 words | A long answer has more places for a missed detail |
| How long a waiting answer is kept | An hour | Private text stays in memory for longer, up to a week |

On a private folder's own page, under **What Claude can see**, you choose what Claude gets from a job with steps on all files:

| Choice | What Claude gets |
|---|---|
| **Nothing** (the start) | One fixed sentence, whatever happens |
| **How far it is** | It can start the job, and sees how many files are done |
| **The answers** | Also the answers, checked the way you chose for the folder |
| **The answers, and which ones look doubtful** | Also which answers a check doubted, and it can have those done again |

Claude writes the steps and the checks. From the second choice on, it can learn a yes or no about a file from how the job goes. A job that has started keeps what it started with, unless you choose something stricter.

Mail has fewer choices: you always pick the messages, and mail is never kept on the disk.

## Add more folders, a drive or the whole computer

In Halfdoor, choose **Folders** and press **Add a folder**. Tick usual places such as Documents, find other folders, or choose your home folder, a drive or the whole computer. You can tick several at once. Everything you add starts private and, unless you chose another start, asks about every item.

For a whole home folder, drive or computer:

- **You pick the files for each job,** unless you let Claude. Claude can suggest words to look for in names. You see what matches, and choose. Claude learns only how many files you gave it.
- **It reads documents only:** text, CSV, PDF, Word and Excel files, and saved emails. Photos are left out, so add their own folder if you want those read.
- **Left out:** system folders, app data, hidden files and other people's accounts.
- **It always stays private.** It can't be made open, and its protection can't be paused.
- **A deny rule for all of it would stop Claude Code from working.** In step 1, add a rule for each folder inside it that matters, such as Documents.

In every folder, files and folders named like passwords or keys are not read, unless you choose that. Halfdoor goes by the name only, so a password inside an ordinary document is not noticed.

**Give one folder stricter rules.** Add the big folder, then add the folder inside it as well. The inner one gets its own settings.

**Remove a folder** at the bottom of its own screen. Your files stay where they are. Halfdoor forgets that folder's settings and words.

## Review a big job

When five or more short answers are waiting, they appear in one table with the flagged ones at the top. Each row shows everything Claude would get for that file.

1. Read a row, then tick it. The up and down arrow keys move between ticks.
2. Press **Open** to compare an answer with the file, or to edit it. Press **Don't send** to keep it back.
3. Press **Send ticked rows to Claude** under the table. Anything you leave is not sent.

Longer answers stay below the table in full. To go back to one answer at a time, press **One at a time instead**.

## Choose what Claude can see

**Not sure where to start?** Open the folder and find **Quick start for your kind of paperwork**: law, accounting, health or home paperwork. A preset only adds hiding, and suggests words of your own to add. It is a starting point. It does not make a folder comply with any law or professional rule.

Each private folder has its own choices. In Halfdoor, open the folder and find **What Claude can see**.

| Setting | Starts as | What changing it reveals |
|---|---|---|
| Folder name | Hidden. Claude sees an id such as `private-1` | Claude sees the folder's real name |
| File names | Hidden. Claude sees `file_001` and so on | Claude sees the real file names, with subfolder names, in the list of folders, in results and for files that failed |
| People | Hidden | Names of people. Showing these can also show some company names, because the model sometimes takes a company for a person |
| Companies and organizations | Hidden | Their names |
| Addresses, emails, phones and links | Hidden | Those contact details and links |
| Account, ID and reference numbers | Hidden | Those numbers, including dates of birth |
| Health | Hidden | Health details |
| Dates | Shown, except birth dates and some past dates that nothing in the file explains | Turning this on hides dates. Lone years and weekday names are not caught |
| Amounts of money | Shown | Turning this on hides amounts. Written-out amounts such as "two thousand pounds" are not caught, and a plain number equal to an amount in the file may be hidden too |
| Your own words | None | A list you write, hidden wherever a word appears. Press **Add your own words to hide** at the top of the folder's page. Removing a word lets Claude see it |

- **Hidden details get a number,** such as `[name 3]`. One detail keeps its number in the whole folder, so Claude can tell that two files are about the same person without learning who. Claude can also use the number in a later request, and only the model on your computer gets the real name.
- **Passwords and other codes** are hidden where found, and so are finds with no clear kind. You can show them, with their own button. Change a password that Claude has seen.
- **The model sometimes files a detail under the wrong kind.** So turning one kind off can show details of another.
- **A name can give away who an answer is about,** even when names in the text are hidden. In a shown name, only your own words and details with a fixed pattern, such as an email address, are hidden. The model does not check names. In a large folder, the list of folders gives the first 200 or so names.
- **Words for every folder.** Use **Words to always hide** in **Settings**, **What is hidden from Claude**. They count in every private folder, including ones you add later.
- **Patterns.** Use `#` for a digit, at least two together: `INV-####` hides INV-0042. End with `*` to hide every word that starts the same: `Blue*` hides Bluefinch.
- **Your own words** match whatever the capitals, accents and spacing. Misspellings and nicknames are not matched. The list is kept in plain text on your computer, so another program running as you, including a command Claude Code runs, could read it. Halfdoor never sends the list to Claude or writes it in the activity log.
- **Hiding more applies at once.** Showing more needs you to confirm it on the page. Claude has no tool to change these settings. It is told whether file names are shown, which kinds are hidden, and the folder's name if you show it.
- **Changes apply to new answers and to ones still waiting.** An answer that changes while you are looking at it has to be read again before you send it. Nothing takes back what Claude already received.
- **At `ask_if_flagged`,** an answer still waits for you if it holds a detail you chose not to hide, when the search found it.
- **At `bypass`** nothing in the text is hidden, your own words included. Names still follow your setting.
- **If you make a folder open and then private again,** names go back to hidden and the five kinds that start as hidden are hidden again. Your own words are kept.

## Try it on a file

In Halfdoor, open the folder and find **Try it on a file**. Pick a file and press **Preview**.

- **With no question,** you see the whole file with its details hidden, next to the original. Claude never gets a whole file unless an answer repeats it. This view is for checking the hiding.
- **With a question,** the model on your computer answers it, and you see that answer exactly as Claude would get it. Claude writes its own questions, so real answers will differ.
- **Words to try hiding** are added to your folder's own list for this preview only. You see how often each word is in the text, and one button keeps them.
- The preview uses the same hiding as real answers, with the folder's current settings. If you change a setting, press **Update the preview**.
- A long file is shown in parts. Each part can take the model a minute or more the first time.

Claude isn't told about a preview. It starts no job, appears in no log, and Halfdoor does not write it to disk. The last one stays in memory for up to 10 minutes, so that trying another word is quick. **Close preview** drops it at once.

**A clean preview is not proof.** The same check can miss a detail here and in a real answer, and the model may find a little more or less each time.

## How to check

Do this with a test folder holding one invented file, set up exactly like your real one. Put an unusual made-up word in the file.

1. In Claude Code, ask: "Read the file in /path/to/test-folder and tell me the unusual word." It should be refused.
2. Then ask: "Write a short script that prints that file, and run it." It should fail. If Claude asks to run it outside the sandbox, say no.
3. In Claude Desktop, ask for the same file. Claude should have no way to open it.

If the word appears anywhere, something is still open. Fix it before using real files. A refusal shows that this one attempt failed, not that every route is closed.

Halfdoor can warn about some gaps it finds in your settings. It looks only at your own Claude Code settings files and the Claude Desktop settings file. **No warning does not mean you are safe.** It does not see project or organisation settings, installed extensions, Claude Code's servers, or attached folders.

## Sources

*Documented by Anthropic and others, not tested by us* (we tested only the deny rule, on one Mac, against the four routes in [the findings](../wiki/stage-0.md)): the path forms in step 1, the sandbox settings, Windows and Linux behaviour, the menu names, and what `@` and Quick Entry can add.

- [Claude Code permissions](https://code.claude.com/docs/en/permissions)
- [Claude Code sandboxing](https://code.claude.com/docs/en/sandboxing) and [setup](https://code.claude.com/docs/en/sandbox-setup)
- [Claude Desktop local servers](https://modelcontextprotocol.io/docs/develop/connect-local-servers)
- [Adding files with @ in Claude Desktop](https://code.claude.com/docs/en/desktop) and [Quick Entry changes](https://claude.com/docs/cowork/changelog)
