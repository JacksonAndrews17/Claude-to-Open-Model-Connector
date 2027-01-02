# Connecting Gmail or Outlook

Your local model can read mail for Claude's jobs. You choose which mail, and you review what Claude gets, the same way as with a private folder.

> **Not tried with a real mailbox yet.** It has been tested only with invented messages and stand-in versions of Google's and Microsoft's services. Halfdoor is registered with Microsoft, so you can connect Outlook. Gmail is coming soon. Google has to approve Halfdoor first, so the Halfdoor app has no Connect button for it yet.

You don't need this to use Halfdoor with folders, and nothing is connected unless you do it.

## Connect a mailbox

1. Open Halfdoor, or ask Claude to open it, and choose **Mail**.
2. Press **Connect Outlook** or **Connect Gmail**.
3. Choose what Halfdoor should be able to read: whole messages, or only sender, recipients, date and subject. The second asks the company for a smaller permission.
4. Sign in on Google's or Microsoft's own page. Halfdoor never sees your password.
5. Back in Halfdoor, choose what may be read and confirm. **Nothing is read until you do.**

If you also turned on Claude's own Gmail or Microsoft 365 connector, Claude can read that mail without Halfdoor.

## What you control

| Choice | Starts at |
|---|---|
| Folders or labels | The inbox is ticked for you, and you confirm. A folder inside another one has to be ticked too |
| How far back | 30 days |
| How many messages | The newest 100, up to 500 |
| Only these people or domains | Everyone |
| Never these people or domains | No one. This wins over every other choice |
| How much of each message | Whole messages, or only the details |
| Review level | You read every answer before Claude gets it |
| Subject lines | Hidden. Claude sees a number such as `file_012` |
| Kinds of detail to hide, and your own words | The same as for a private folder |

Reading more always asks you to confirm. Reading less takes effect at once, even during a job. Claude has no tool that changes any of this, and an edit to the settings file can only make a mailbox stop, never read more.

The names and addresses of a message's sender and recipients are always treated as private details, even if the model misses them. They are hidden unless you chose to show that kind of detail.

A mailbox is always private. It can't be made open, it has no bypass, and its address is never shown to Claude.

If Claude asks for messages with certain words, Halfdoor looks for them on your computer, within what you allowed. You see the matches and pick which ones the model reads.

## What Halfdoor can and can't do

- It can **read**. It asks for no permission to send, change, move or delete mail.
- **Attachments are never opened.**
- Messages are fetched when a job or preview needs them and held in memory. They aren't saved, and neither are results from them until you save those yourself.
- Mail comes from strangers. A message can hold text written to trick a model. That can spoil the answer about that message. The worker can only return text, so it can't make it do anything else. Jobs on a Gmail mailbox never look anything up online. For Outlook you can allow it, and it is off until you do. Then a message can also change what your model searches for, so "Ask me each time" is the safest choice.
- Letters with the real details filled in can't be saved to a mailbox. That works for folders only.

## Staying signed in

Normally you stay signed in until Halfdoor restarts, or until 8 hours without use.

You can choose to stay signed in. The sign-in is then encrypted on your computer, with the key in your Mac's keychain, Windows' own protection for your account, or the secret service on Linux. If none of those work, the choice isn't offered. This protects a copied disk or backup. It does not stop another program running under your account, including a command Claude Code runs, because it can ask for the same key.

## Disconnect

On the mailbox's card, choose **Disconnect**. Halfdoor signs out, deletes the kept sign-in and forgets your choices. Claude keeps what it already received.

Disconnect before you remove Halfdoor or delete the `.halfdoor` folder. Do it too before you connect the same Gmail account again with the smaller permission, or Google may keep listing the wider one.

To withdraw the permission at the company as well:

- Google: [connections to your Google Account](https://myaccount.google.com/connections). Halfdoor asks Google to cancel the permission when you disconnect, so it is usually gone already.
- Microsoft: [apps with access to your account](https://account.live.com/consent/Manage), or [your work account's apps](https://myapps.microsoft.com). Halfdoor can't do this part for you.

## If it doesn't work

| What you see | What to do |
|---|---|
| "Your organization needs an administrator to approve Halfdoor" | Many work accounts need an administrator to approve an app once. Ask whoever looks after your email |
| Google warns that it hasn't verified the app | Halfdoor is still waiting for Google's review |
| You have to sign in to Google again every week | The same. Google ends sign-ins after 7 days while an app is being tested |
| "You did not allow Halfdoor to read mail" | The permission was unticked on Google's page. Try again and leave it ticked |
| "You signed in to a different account" | Choose the same account as before, or connect the other one as a new mailbox |

## Using your own registration

If you registered an app yourself, add its ids to `config.json` in the `.halfdoor` folder and restart Halfdoor:

```json
"mail_apps": {
  "google": { "client_id": "...", "client_secret": "..." },
  "microsoft": { "client_id": "..." }
}
```

[How to register one](../packaging/MAIL-REGISTRATION.md).
