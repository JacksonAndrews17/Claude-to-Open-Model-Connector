# Setting up a private folder

This guide is for people who have never opened a terminal. You will only edit settings and click buttons.

> **Practise with invented files only** until [LIMITATIONS.md](../LIMITATIONS.md) says otherwise.

Setting up well **lowers the risk that Claude reads a private file directly. It does not remove it.**

## What private mode covers

Private mode covers only what goes through Halfdoor. A model on your computer reads the files. Claude gets only the text released under the folder's approval level, sees made-up file names such as `file_012`, and gets error codes instead of full error messages.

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

## Do not attach the folder

Never add the private folder, or a folder that contains it, to a Claude Desktop chat, project or Cowork session, and do not upload its files. In Claude Code, do not start it in that folder or a folder above it, and do not add it as an extra folder.

The same goes for smaller ways of adding a file. Typing `@` and picking a file adds that file to the conversation. On a Mac, Claude Desktop's Quick Entry box, or `@` followed by an app's window, can add a screenshot or the file you have open in another app. Close private files before you use these. Private mode does not see or stop any of them.

## While the approval page is open

The approval page shows your private text so you can check it. **Do not let Claude control your browser or your screen while it is open.** Turn off computer use and browser control, such as Claude in Chrome, first. Otherwise Claude could read the page or press Approve.

## The five approval levels

You choose one for each private folder. Level 1 is the default.

| Level | Name | What happens | Suits |
|---|---|---|---|
| 1 | `ask_every` | Every item waits for you to approve it | Sensitive files, new setups |
| 2 | `ask_per_job` | You review the whole job once | A task you trust, with a final look |
| 3 | `ask_if_flagged` | Items with nothing flagged go through, the rest wait | Routine jobs |
| 4 | `auto` | Private details are hidden where found, then released without asking | Low-risk files |
| 5 | `bypass` | Nothing is hidden and nothing waits, for a set time (30 minutes unless changed, 8 hours at most) | Invented files only |

Levels 3 and 4 rely on automatic hiding to catch everything, and it will not. Level 5 has no protection. Moving to a looser level needs your confirmation on the local settings page. Claude has no tool to do it.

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
