# How Halfdoor online works

Ask Claude about a document without giving Claude the document.

1. Tell Claude what you want to know. Claude gives you a link to this site.
2. Open the link and choose your document. It is opened by your browser and is not uploaded.
3. Your browser finds the few lines that bear on your question and replaces names, contact details, reference numbers and many health words with labels such as [name 1]. Two small models do this, inside your browser.
4. You read those lines. If Halfdoor isn't sure whether a word is private, it asks you, and nothing can be sent until you have answered. You can show or hide any detail, add or take out lines, or send nothing. If your question is about health, the page asks whether to show the health details. The lines are always your document's own words.
5. Press **Send to Claude**, go back to your chat and say it's sent. Claude works out the answer from the lines you sent.

When Claude writes back with labels in its reply, paste the reply into the page to put the real details back. That happens in your browser too.

## Things to ask

- "I have a tenancy agreement I don't want to upload. Can I leave early, and how much notice do I give?"
- "My doctor sent me a letter. Help me understand it without seeing my name or details."
- "Here's a private contract. Which clauses let the supplier put up its prices?"

## What it can't do

- **It can miss private details.** Read everything before you send it. Health details, and descriptions that point to one person, are the most likely to be missed. In our last three tests on new invented documents, 39 of 1,135 names, addresses and numbers in the picked lines (about 1 in 29) were still readable before anyone checked. Most were first names that are also ordinary words, initials, and homes described in words, such as "the corner house". So the page asks you about words it isn't sure of. In the newest test that caught only 1 of the 9 it had missed, even with good answers. We have since made it ask about single letters too. Health details are much weaker: in a test with many worded indirectly, such as "can't manage buttons", 6 in 10 were still readable.
- **It can miss a line.** Everything needed was picked for 83 of 90 questions in that test, and Claude answered 77 of them fully and correctly. Claude can't know about a line it didn't get. Check anything important in the document itself.
- **The first visit is a 111 MB download.** Your browser keeps it. After that a one-page letter takes about 2 seconds on a recent laptop, and longer documents take longer.
- **It works best in English.** Other languages haven't been tested.
- It does not read scans, spreadsheets, mail or whole folders.

[Halfdoor for your computer](https://halfdoor.app) does all of those, can use stronger models, and never uses this site.

## Help

Ask a question or report a problem on [GitHub](https://github.com/JacksonAndrews17/Halfdoor/issues). Please don't put private details there.
