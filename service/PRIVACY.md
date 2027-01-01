# Privacy for Halfdoor online

This page is about the website you open from a link in your chat, and the connector that gives Claude the link. Halfdoor for your computer has [its own policy](https://halfdoor.app/privacy.html).

## What stays on your computer

Your document. Your browser opens it, and a model running in your browser reads it. Neither the document nor its name is sent to us, to Claude or to anyone else. The page is set up so that your browser refuses to send data anywhere except this site and the site the model is downloaded from.

## What passes through our server

| What | When | How long we keep it |
|---|---|---|
| The question Claude wants to ask | When Claude asks for a link | We don't keep it. It goes back to Claude inside the link |
| The answer you approved, with the details you hid already taken out | When you press Send to Claude | 10 minutes after you send it, or until you press Take it back |

Your browser locks the answer before it leaves. We store it locked, without the key. The key is in your link, and Claude shows it to our server when it collects the answer. So for that moment our server can read the answer. We don't record it.

## What we don't do

- We have no accounts and ask for no name or email.
- We keep no log of questions, answers or links, and use no cookies, ads or trackers.
- We don't use anything for training.
- We don't sell or share anything.

## Others involved

- **Claude** receives the answer you send, and your chat. [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy) covers both.
- **Hugging Face** is where your browser downloads the model from. Like any site, it sees your internet address and which file was asked for. It never sees your document.
- **Our host** runs the server and, like any host, handles internet addresses to deliver pages and stop abuse.

## On your own device

The model stays in your browser's storage so it doesn't have to be downloaded again, with a note that it is there. Clearing this site's data in your browser removes both. Your link stays in your browser's history. It stops working after an hour.

## Your choices

You can send nothing, change what is hidden, or press Take it back within 10 minutes. If Claude has already collected the answer, it stays in your chat until you delete it there.

## Questions

Open an issue on [GitHub](https://github.com/JacksonAndrews17/Halfdoor/issues), or report a security problem [privately](https://github.com/JacksonAndrews17/Halfdoor/security/advisories/new). Changes to this page are listed in its [history](https://github.com/JacksonAndrews17/Halfdoor/commits/main/service/PRIVACY.md).
