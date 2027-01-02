# Security

## Report a problem

Please report it privately with GitHub's form: [Report a vulnerability](https://github.com/JacksonAndrews17/Halfdoor/security/advisories/new). Don't open a public issue.

Include what you did, what happened, and the version. Use invented files. Never send real client or personal data.

One person maintains this project in their spare time. Expect a first answer within about a week. You will be credited when a fix is released, unless you prefer not to be.

## What counts

Anything that breaks a promise the project makes, such as:

- private text, or a private file's real name, reaching Claude, the log or the dashboard without release (or, for names, without the person choosing to show them to Claude)
- Claude approving something or loosening a setting without the person
- a worker or a crafted file reaching other files or a command, or reaching the network beyond what the person allowed
- a web page starting another search, changing what is sent, or reaching the home network without that choice
- Claude learning that something was looked up for a job it can't see
- a web page making the model sign in, buy, agree, or use a site or an action the person didn't allow
- Halfdoor or a model getting a password or sign-in code
- another website using the approval page
- a stamp changing an original file

Known gaps are in [LIMITATIONS.md](https://github.com/JacksonAndrews17/Halfdoor/blob/main/LIMITATIONS.md). A new way to use one is still worth reporting.

Only the newest release gets fixes.
