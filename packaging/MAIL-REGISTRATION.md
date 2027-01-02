# Registering with Google and Microsoft

What the owner does once, and the prepared answers for Google's review. Rules were checked on 1 January 2027, some from copies of the pages saved up to three months earlier. The companies decide, and the screens may have changed.

Accepting terms, signing in and paying are for the owner to do.

## Microsoft

Done on 1 January 2027. The steps are here for anyone registering their own copy.

1. Sign in to [entra.microsoft.com](https://entra.microsoft.com). It needs a directory, which comes with a free Azure account.
2. Go to **App registrations**, then **New registration**.
3. Name: `Halfdoor`. Account types: **any organizational directory and personal Microsoft accounts**.
4. Redirect URI: platform **Mobile and desktop applications** (public client), address `http://localhost`. Nothing after it, not even `/`.
5. Under **Authentication**, set **Allow public client flows** to **Yes**. Don't create a client secret.
6. Under **API permissions**, add these Microsoft Graph **delegated** permissions: `Mail.Read`, `Mail.ReadBasic`, `offline_access`, `openid`, `profile`, `email`. Nothing that ends in `Write` or `Send`.
7. Copy the **Application (client) ID**.

Personal accounts can then connect. Many work accounts need their administrator to approve the app first. Becoming a verified publisher is free, but needs a Microsoft partner account and an app registered from a work or school account.

## Google, for testing

1. In [console.cloud.google.com](https://console.cloud.google.com), create a project called `Halfdoor`.
2. Turn on the **Gmail API**.
3. Open **Google Auth Platform** and set it up. App name `Halfdoor`, audience **External**, your support email.
4. Under **Data Access**, add `gmail.readonly` and `gmail.metadata`. No others.
5. Under **Audience**, leave it in **Testing** and add the accounts that will try it, up to 100.
6. Under **Clients**, create one of type **Desktop app**. Copy the client ID and client secret. Google doesn't treat this secret as confidential in an installed app.

Testing needs no website. Each sign-in ends after 7 days.

Try the id in your own settings file first ([how](../docs/MAIL.md#using-your-own-registration)). Put Google's id into `src/mail/apps.ts` only after the review, because until then Google turns away everyone who isn't on the list.

## Google, for everyone

Both permissions are in Google's most protected group, "restricted", so the app needs a review before strangers can use it freely. Without it, people see a warning and only 100 can ever connect.

### Before submitting

- [ ] `https://halfdoor.app` is live, with the privacy policy as a normal page on the same domain. Both are built: `site/index.html` and `site/privacy.html`
- [ ] You have proved you own `halfdoor.app` in [Google Search Console](https://search.google.com/search-console), with the same Google account that owns the project. Choose **Domain**, and add the text record it gives you where the domain's settings are kept
- [ ] The **Branding** page in Google Auth Platform holds the values below
- [ ] The home page says what Halfdoor does with mail and links to the privacy policy
- [ ] Name and logo match on the website, the sign-in page and the app
- [ ] The demo video is on YouTube, unlisted is fine
- [ ] `PRIVACY.md` still matches the app

| Branding field | Value |
| --- | --- |
| App name | `Halfdoor` |
| Application home page | `https://halfdoor.app` |
| Privacy policy | `https://halfdoor.app/privacy.html` |
| Terms of service | Leave empty. Halfdoor has none of its own beyond its license |
| Authorized domain | `halfdoor.app` |

Use this address and not the `github.io` one. Google asks for a home page "hosted on a verified domain you own", and one developer [reported in October 2026](https://discuss.google.dev/t/google-oauth-domain-not-found-for-verified-github-pages-domain/404025) that its console refused a `github.io` address.

### Cost and time

Google says restricted permissions take about six weeks. They may also need a yearly security assessment by an outside company, which costs money. Google's pages disagree on whether an app that keeps mail on the person's computer and has no server needs one. **Ask in the review before paying anyone.** Halfdoor has no server, and the developer never receives mail.

### Why each permission

`gmail.readonly`:

> Halfdoor is a desktop app. The user connects their own mailbox so that an AI model running on their own computer can answer questions about messages they choose, such as listing the deadlines in this month's client mail. To do that it has to read message bodies. The user chooses the labels, time range, number of messages and senders, and reviews each answer before it leaves the app. Halfdoor never sends, changes or deletes mail, so it does not ask for gmail.modify, gmail.send or full mail access. gmail.metadata is not enough because it gives no message text.

`gmail.metadata`:

> For users who want answers only about senders, recipients, dates and subjects. It is offered as an alternative to gmail.readonly so these users never grant access to message text. The app asks for one or the other, never both.

### Answers about AI and where data goes

> Messages are fetched from Google straight to the user's computer and read there by an AI model running on the same computer. For mail, Halfdoor only uses a model at an address on the user's own computer, and refuses models it can recognize as running elsewhere. The developer has no server and never receives messages.
>
> The user may release an answer to Claude, the AI assistant made by Anthropic that they are already using. By default, each answer is shown to the user first and nothing leaves without their approval. Before that, Halfdoor tries to hide names, addresses and other details. It can miss some, which is why the user reads each answer first. The user can choose a level that releases some answers without asking, after a confirmation that says so. Claude can suggest words to look for. Halfdoor looks for them on the user's computer, and the user sees the matches and picks the messages. Only if the user chose to show subject lines can a search of those alone run without asking. Claude cannot change these choices or call Google's API.
>
> Halfdoor does not use Google Workspace data to develop, improve or train any AI or machine learning model.
>
> Message text is treated as untrusted. For Gmail messages, the local model can only return text. It has no tools and can't look anything up online, so instructions hidden in a message cannot make it act.
>
> Sign-in tokens stay on the user's computer, in memory. If the user asks to stay signed in, they are encrypted with AES-256-GCM, with the key held by the operating system. Tokens never reach Claude or a log.

**A point Google may raise.** Its policy bars passing this data on to train general AI models. What Anthropic does with a chat depends on the person's own plan and Claude settings, which Halfdoor can't see or change. The privacy policy and the guide tell people so. If Google asks for more, that is a decision for the owner.

### Demo video

Record it after the app is registered, with an account that holds only invented mail. In English, one take, the whole window visible.

1. The website, then its privacy policy.
2. In the Claude app, ask to open Halfdoor. Open **Mail** and show that no mailbox is connected.
3. Choose **Connect Gmail** and whole messages, then go to Google's page. Show the address bar with the client ID, the app name and the permission. Allow it.
4. Back on the page, choose one label and 30 days, and confirm.
5. Ask Claude: "Use Halfdoor to list the deadlines in my mailbox." Show the answer waiting, with names hidden. Approve one and reject one.
6. Show Claude getting only the approved one.
7. Do steps 3 and 4 again with the smaller permission.
8. Choose **Disconnect**, then show the app gone from the Google account's connections.
