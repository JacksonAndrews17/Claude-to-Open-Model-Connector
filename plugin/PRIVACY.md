# Privacy policy

Halfdoor, in effect from 31 December 2026.

**The short version:** Halfdoor runs on your computer. The people who make it receive nothing: no files, no usage data, no error reports. Text you release goes to Claude, and from then on Anthropic's terms apply to it.

## What it handles

| What | Where it goes |
|---|---|
| Files in the folders you choose | Read on your computer and sent to the model app at the address in your settings. By default that is on the same computer |
| Results from an open folder, with file names | To the Claude app you are using |
| Results from a private folder | Held in memory until released under the approval level you chose, then sent to the Claude app |
| Names of private folders and files | Stand-ins go to the Claude app. Real names go only if you choose to show them |
| Activity: job names, counts, sizes, times | To the Claude app when it asks, and to the dashboard on your computer |
| What you type to Claude | To Anthropic, as with any chat. Halfdoor receives only the instructions Claude passes on |

Automatic redaction misses things. It helps you review. It does not make text anonymous. See [LIMITATIONS.md](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md).

## What it stores

All of it is on your computer, in the `.halfdoor` folder in your home folder, readable only by your account:

- your settings, including folder paths and any words you asked to have hidden, in plain text
- a log of activity, without file names or contents
- a copy of the text Claude received, including any folder and file names you chose to show
- results from open folders
- receipts
- a technical log

If you use the setup page to block Claude Code, it adds the paths of your private folders to Claude Code's own settings file and keeps a copy of the old file beside it. Claude Code may be able to read those paths.

Letters you choose to save, with the real details filled in, go in your own private folder and stay there until you delete them.

Apart from those, it does not store private text that was never released. Your model app may keep its own logs, so check its settings.

## How long it is kept

Until you delete it. On the approval page you can have Halfdoor delete old copies of what Claude received, results from open folders and receipts: when you press the button, after asking you, or automatically after a number of days you choose. Automatic deletion is off unless you turn it on, and runs only while Halfdoor is running. The activity log and your settings stay. Deleting here does not delete anything from Claude or from backups of your computer.

To erase everything, stop your jobs, close the Claude app and delete the `.halfdoor` folder. Uninstalling the plugin or extension does not delete it. The steps are under [Remove it](https://github.com/JacksonAndrews17/Halfdoor/blob/main/README.md#remove-it).

## Who else gets it

- **Anthropic** receives what the Claude app receives, under [its privacy policy](https://www.anthropic.com/legal/privacy).
- **Your model app** receives the files' text. Halfdoor refuses models it can recognize as cloud models. It cannot tell if another app quietly sends requests elsewhere.
- **A model on another computer** is used only if you turn that on, and never for private folders.
- **Nobody else.** There are no analytics, no advertising and no sale of data. Nothing is used to train a model.

If you press Download on the setup page, Halfdoor asks Ollama on your computer to fetch a model, and Ollama contacts its own servers. Your files are not part of that.

Installing from GitHub or npm shares the usual connection details with those services.

## Children

Halfdoor is not intended for people under 18.

## Changes and contact

Changes to this policy appear in [this file's history](https://github.com/JacksonAndrews17/Halfdoor/commits/main/PRIVACY.md). For questions, [open an issue](https://github.com/JacksonAndrews17/Halfdoor/issues), without private details because issues are public. For something sensitive, use the [private report form](https://github.com/JacksonAndrews17/Halfdoor/security/advisories/new).
