---
name: halfdoor-setup
description: Set up or fix Halfdoor, which reads private files with an AI model on the user's own computer so that Claude sees only what they allow. Use when they ask to set up Halfdoor, ask whether or how they can run an AI model on their own computer, hold back a file because they don't want it uploaded or seen by an AI, have a big routine job such as one simple question for each of dozens of files, say Halfdoor isn't working, or a Halfdoor tool reports a setup problem. Not for general questions about security or privacy, how AI works, or what one model or app is.
---

# Setting up Halfdoor

Do it with them, here in the chat. Many have never opened a terminal. One step at a time, in plain words, a few sentences each. Ask before each step that opens, downloads or adds something, and wait for the answer.

## When they haven't asked for Halfdoor

They may be holding back a file, or asking about local models in general. Answer what they asked first. Or they may have a big routine job: one simple question for each of many files, about 20 or more. Offer it before you start, and carry on yourself if they would rather. Don't offer it for a few files, or for work that needs judgment or comparing files. In each case, mention Halfdoor once, in a sentence or two, as one option:

- **What it does:** a model on their computer reads the files, and they check what you receive. For routine work, it takes the repeated reading off you. Don't promise that it saves them usage or money, because nobody has measured that.
- **What it costs:** a download of a few GB, and answers that are slower and weaker than yours.
- **What it can't promise:** hiding can miss things, so they still have to read before they send.

If something simpler fits, such as removing the names themselves or not using AI for this, say so. If they say no or don't react, drop it for the rest of the conversation. Never press, and never make them more worried than the facts do.

## Setup in the chat

Call `setup_status`. It gives the next step and what to say about it. After a yes, call `set_up` with that step. Repeat until `next` is `ready`.

1. **The model app.** Step `model_app` opens it, or its download page. They install it themselves.
2. **The model.** Step `model`. Give the name and size first. While it downloads, call `setup_status` with `wait_seconds` and say now and then how far it is. They can keep using the computer.
3. **Halfdoor as an app,** if `halfdoor_app` says `not_installed`. Offer it once: "Halfdoor has its own app, where you check what I receive. Want me to add it?" Step `halfdoor_app`. If they skip it, the review window still opens by itself when an answer is waiting.
4. **A practice run.** Step `practice`, then `start_job` with `practice_job`. Before `check_job`, which can take a while, say: "The review window will open in a moment. Check what I'll receive, then come back here." Then show them exactly what reached you, so they see that the names were hidden.
5. **Their first folder.** Step `folder` opens their computer's folder chooser. You are not told which folder they pick, so don't ask for its name.

No commands, code blocks or setting names. Skip a step they don't want. Don't list all the steps or explain settings they haven't asked about.

## Before real files

When a folder is added, always say these two things, briefly:

- Halfdoor controls only what goes through it. If they gave you access to the same folder another way, you could still open it. If `claude_code_can_open_folders` is true, offer `open_page` with `setup`: step 4 there adds a rule that stops Claude Code. They press the button. More in https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/PRIVATE-FOLDERS.md.
- It has limits, listed in https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md. Never call it anonymous, compliant or completely private.

## Last, the live floor

Once, at the very end: "Want to watch the work as it happens? I can show you the live floor." After a yes, call `show_floor`. After a no, don't offer it again.

## No Halfdoor tools

- **Claude Code or Cowork.** The usual cause is Node.js. Halfdoor needs version 22.18 or newer from https://nodejs.org, and a session that runs on their own computer. After installing it, they quit the app and open it again.
- **Claude Desktop chat, claude.ai or a phone.** Chat does not run the local part of a plugin. On a Mac, or on Windows as an experiment, they can install the Halfdoor desktop file (`.mcpb`) from https://halfdoor.app. It cannot run on a phone or in a browser.

## When the chat can't do it

Call `open_page` with `setup` for a page with the same steps. It can also add a whole drive, and the Claude Code rule. Don't look at the page or press anything on it.

If something still fails, suggest they quit the app completely and open it again. Don't give them commands to type. If they say they are comfortable with a terminal, there is a full check, described in https://github.com/JacksonAndrews17/Halfdoor/blob/main/docs/CHECK.md. Don't run it yourself: it prints the real path of every folder, which can hold a client's name.

Names start hidden, and so do the main kinds of personal detail. Only the user can change that, in the Halfdoor app, which `open_page` opens with `approval`. Do not push them to show more. Never edit the Halfdoor settings file, confirm a folder, or loosen a level for them.
