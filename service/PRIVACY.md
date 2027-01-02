# Privacy for Halfdoor online

This page is about the website you open from a link in your chat, and the connector that gives Claude the link. Halfdoor for your computer has [its own policy](https://halfdoor.app/privacy.html).

## What stays on your computer

Your document. Your browser opens it, and small models running in your browser read it. Neither the document nor its name is sent to us, to Claude or to anyone else. On the page about your computer, what your browser says about it stays there too, and only the lines shown to you can be sent. The page is set up so that your browser refuses to send data anywhere except to Halfdoor's own addresses and the one the larger model is downloaded from. If you answer on your own computer, the question and the answer stay in your browser too, and nothing is sent to Claude unless you press Send.

## What passes through our server

| What | When | How long we keep it |
|---|---|---|
| The question Claude wants to ask, and what to look for | When Claude asks for a link | We don't keep it. It goes back to Claude inside the link |
| The lines you approved, with the details you hid already taken out | When you press Send to Claude | 10 minutes after you send it, or until you press Take it back |
| A few facts about your computer, if you ask which models it can run: kind of computer, Apple chip, memory, graphics card memory and free space | When you press Send to Claude on that page | The same: 10 minutes, or until you take it back |
| The same facts, if you tell Claude in the chat instead | When Claude asks us for suggestions | We don't keep them |

Your browser locks the text before it leaves. We store it locked, without the key. The key is in your link, and Claude shows it to our server when it collects the text. The card in the chat only asks whether something was sent, and does that without the key. So for that moment our server can read it. We don't record it.

## What we don't do

- We have no accounts and ask for no name or email.
- We keep no log of questions, text or links, and use no cookies, ads or trackers.
- We don't use anything for training.
- We don't sell or share anything.

## Others involved

- **Claude** receives the text you send, and your chat. [Anthropic's privacy policy](https://www.anthropic.com/legal/privacy) covers both.
- **Hugging Face**, only if you choose to answer on your own computer. Your browser downloads that model from it, so it sees your internet address and which file you fetched, as with any download. It never gets your document, question or answer. [Hugging Face's privacy policy](https://huggingface.co/privacy) covers that.
- **Our hosts**: Vercel runs the server and the page, Upstash holds the locked text for its 10 minutes, and GitHub holds the models your browser downloads. Like any host, they handle internet addresses to deliver pages and stop abuse.

## On your own device

The models stay in your browser's storage so they don't have to be downloaded again, with a note that they are there. Your browser also keeps the level you chose, how quickly this computer reads a page, and whether you turned off the questions about doubtful words. It also counts your first few documents, to suggest the app when it would suit you better. To pick a level, the page looks at what your browser says about the computer: whether it is a phone, its memory and its processor cores. None of this is sent anywhere. Clearing this site's data in your browser removes all of it. Your link stays in your browser's history. It stops working after an hour.

## Your choices

You can send nothing, change what is hidden, or press Take it back within 10 minutes. If Claude has already collected the text, it stays in your chat until you delete it there.

## Questions

Open an issue on [GitHub](https://github.com/JacksonAndrews17/Halfdoor/issues), or report a security problem [privately](https://github.com/JacksonAndrews17/Halfdoor/security/advisories/new). Changes to this page are listed in its [history](https://github.com/JacksonAndrews17/Halfdoor/commits/main/service/PRIVACY.md).
