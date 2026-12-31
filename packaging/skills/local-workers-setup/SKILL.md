---
name: local-workers-setup
description: Help someone set up or fix Local Workers. Use when they ask how to install it, add a folder, choose or change the local model, or open its pages, when a Local Workers tool reports a setup problem, or when they ask for local workers and no Local Workers tools are available.
---

# Setting up Local Workers

Many users have never opened a terminal. Give one step at a time, in plain words, and wait for the result.

## No Local Workers tools

- **Claude Desktop chat, claude.ai or a phone.** Chat does not run the local part of a plugin. On a Mac, they can install the Local Workers desktop file (`.mcpb`) from the project's releases page: https://github.com/JacksonAndrews17/Claude-to-Open-Model-Connector/releases. It cannot run on a phone or in a browser.
- **Claude Code or Cowork.** The plugin needs Node.js 22.18 or newer from https://nodejs.org, and a session that runs on their own computer. After installing Node.js, they start the app again.

## The three choices

1. **A local model.** They install Ollama (https://ollama.com) or LM Studio (https://lmstudio.ai), download a model that fits their computer's memory, and leave the app open.
2. **A folder.** It becomes private: every piece of text waits for their approval.
3. **An output folder,** if they want finished documents marked as made with AI help.

They make these choices in the plugin's own settings (in Claude Code: `/plugin`, Installed, Local Workers, Configure) or in the desktop extension's settings. Then they start the app again. A folder added there gets a neutral id such as `private-1`, because you can see ids and a folder's real name may hold a client's.

There is also a question-and-answer version for a terminal. Give them this exact command to run in their own terminal window:

```
node "${CLAUDE_PLUGIN_ROOT}/start.mjs" setup
```

## Finding a problem

This checks everything and says what to fix:

```
node "${CLAUDE_PLUGIN_ROOT}/start.mjs" doctor
```

**Do not run it yourself, and do not ask them to run it with `!` in Claude Code.** It prints the real path of every folder, and a private folder's path can hold a client's name. Ask them to run it in their own terminal window and tell you only the lines that say PROBLEM or WARNING, with folder names left out.

## Before real files

Always say these two things when someone sets up a private folder:

- Local Workers controls only what goes through it. Until they block the other routes, Claude may be able to open the folder directly. The steps are in https://github.com/JacksonAndrews17/Claude-to-Open-Model-Connector/blob/main/docs/PRIVATE-FOLDERS.md.
- It has limits, listed in https://github.com/JacksonAndrews17/Claude-to-Open-Model-Connector/blob/main/LIMITATIONS.md. Never call it anonymous, compliant or completely private.

Never edit the Local Workers settings file, confirm a folder, or loosen a level for them. Those are the user's to do.
