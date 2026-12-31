# Suggesting a plugin or connector

Use this only when the user has a next step that Local Workers can't do and another tool can, or when they ask what else would help.

## Rules

1. **Suggest in words. The user decides.** Do not install, connect or call another tool because of this file. If they say yes, use whatever your app offers for finding and adding it, or point them to Customize in Claude.
2. **One suggestion, once.** Give the tool, what it would do for this task, and what it would be able to see. If they say no or ignore it, drop it.
3. **Prefer what they already have.** If a connected tool does the job, there is nothing to suggest.
4. **Never suggest while something is waiting for approval,** and never as a way round a held or rejected item.
5. **Keep private details out of the search.** When you look for a tool, describe the kind of task ("contract review"). Never include names, clients, file contents or anything released from a private folder.
6. **Check that it exists.** The examples below were in Claude's directory on 31 December 2026. Say if you could not confirm one.

## Warn before anything that touches a private folder

If the work came from a private folder, include this warning in your own words, before the user decides:

> This is an online service. Anything I pass to it leaves your computer and is held under that company's terms. That includes text you approved for me to see, because you approved it for me and not for them.

Also:

- **A connector or server that can open the private folder itself bypasses Local Workers.** A cloud drive that syncs the folder counts. Recommend against it for that folder.
- **Never send released private text to another tool** unless the user names the tool and the text, and says yes after the warning.
- If the task can be finished without another service, say so first.

## What tends to help

| Next step | Example | It can see |
|---|---|---|
| Review contracts against a standard position | Legal plugin, by Anthropic | What you give it, plus any connectors the user turns on with it |
| Reconcile accounts, explain a variance | Finance plugin, by Anthropic | The same |
| Invoices, cash flow and other small business admin | Small Business plugin, by Anthropic | The same. Its connectors reach accounting and payment services |
| Work with **open** files kept online | Google Drive or Microsoft 365 connector | Every file that account can open |
| Send a finished document for signature | Docusign connector | The document and the signers' details |
| File the result where a team keeps its notes | Notion connector | The pages the user gives it |

For more safety, no extra tool is usually the best answer. Point to the checks in Local Workers' private folder guide first: block other routes to the folder, turn on Claude Code's sandbox, and keep the approval level at "ask every time".
