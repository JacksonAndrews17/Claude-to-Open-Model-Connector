---
name: halfdoor-setup
description: Help someone set up or fix Halfdoor. Use when they ask how to install it, add a folder, choose or change the local model, or open its pages, when a Halfdoor tool reports a setup problem, or when they ask for local workers and no Halfdoor tools are available.
---

# Setting up Halfdoor

Many users have never opened a terminal. Give one step at a time, in plain words, and wait for the result.

## No Halfdoor tools

- **Claude Desktop chat, claude.ai or a phone.** Chat does not run the local part of a plugin. On a Mac, or on Windows as an experiment, they can install the Halfdoor desktop file (`.mcpb`) from the project's releases page: https://github.com/JacksonAndrews17/Halfdoor/releases. It cannot run on a phone or in a browser.
- **Claude Code or Cowork.** The plugin needs Node.js 22.18 or newer from https://nodejs.org, and a session that runs on their own computer. After installing Node.js, they start the app again.

## The setup page

Call `open_page` with `setup`. It opens a page on their screen that gets a model, runs a practice job on invented letters, adds folders, and adds the Claude Code rules that block private folders. Offer this first. They press the buttons, and you get no address. Do not look at the page or press anything on it. If the tools are missing, or the page doesn't open, use the steps below.

## The three choices

1. **A local model.** They install Ollama (https://ollama.com) or LM Studio (https://lmstudio.ai), download a model that fits their computer's memory, and leave the app open.
2. **A folder.** It becomes private: every piece of text waits for their approval.
3. **An output folder,** if they want finished documents marked as made with AI help.

They can also make these choices in the plugin's own settings (in Claude Code: `/plugin`, Installed, Halfdoor, Configure) or in the desktop extension's settings. Then they start the app again. A folder added there gets a neutral id such as `private-1`, because you can see ids and a folder's real name may hold a client's.

Names start hidden, and so do the main kinds of personal detail. The user alone can change this, on the approval page (Folders and mail tab, "What Claude can see"), not in these settings. You can open the page with `open_page`. Do not push them to show more.

There is also a question-and-answer version for a terminal, without the model download or the practice. Give them this exact command to run in their own terminal window:

```
node "${CLAUDE_PLUGIN_ROOT}/start.mjs" setup terminal
```

## Finding a problem

This checks everything and says what to fix:

```
node "${CLAUDE_PLUGIN_ROOT}/start.mjs" doctor
```

**Do not run it yourself, and do not ask them to run it with `!` in Claude Code.** It prints the real path of every folder, and a private folder's path can hold a client's name. Ask them to run it in their own terminal window and tell you only the lines that say PROBLEM or WARNING, with folder names left out.

## Before real files

Always say these two things when someone sets up a private folder:

- Halfdoor controls only what goes through it. Until they block the other routes, Claude may be able to open the folder directly. The setup page does this for Claude Code only. The rest is in https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md.
- It has limits, listed in https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md. Never call it anonymous, compliant or completely private.

Never edit the Halfdoor settings file, confirm a folder, or loosen a level for them. Those are the user's to do.
