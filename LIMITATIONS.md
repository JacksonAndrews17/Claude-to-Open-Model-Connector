# Limitations

What Halfdoor cannot do or protect. Updated whenever a test finds something.

**It is not ready for real files.** Private folders work and pass our tests with invented files. Nobody outside the project has reviewed them. Use invented or public files only.

- **It only controls what goes through it.** If Claude can open a folder another way, such as Claude Code's own shell or another local server, it can read the files there. A deny rule in Claude Code blocks its Read tool and simple commands. In our test it did not stop a short script or another local server.
- **Any program running as you can act as you.** That includes commands Claude Code runs. Such a program could read the data folder, edit the settings, or imitate your confirmation. The confirmation step makes this harder and does not make it impossible.
- **Small models make mistakes.** They miss things and get details wrong. In our test a small model got 33 of 40 short contracts fully right, and a larger one got 38. Check results that matter.
- **A file can mislead a worker.** Text such as "ignore your instructions" can spoil that file's answer. It cannot make a worker do anything else, because workers can only return text.
- **It relies on Claude to follow its own rules.** The tool tells Claude never to send a local model something Claude would decline to do. The tool cannot check that, and it does not judge instructions itself. The log leaves instructions out, because they could hold private details, so it will not show you what was asked.
- **Redaction patterns miss things.** They catch common emails, phone numbers and account numbers. They do not make text anonymous.
- **The local model misses private details too.** It looks for names and context after the patterns, and it is a small model. On 12 invented files it had never been tuned on, 11 of 164 planted details (6.7%) got through at `auto`. They were health details, dates of birth in a table, an initial used as a name, and phrases that describe only one person. Real files may do worse. [How we measured](wiki/stage-0.md#what-gets-past-redaction). Read every item yourself before you release it, and look hardest for health information.
- **You can choose to show more, and the model can mix kinds up.** If you turn a kind of detail off, everything the model filed under that kind shows. It sometimes picks the wrong kind, so other details can show too. Showing names of people can also show some companies, even while companies are hidden. A company the model took for a person stays hidden only if its name ends in Ltd, LLP or similar.
- **Shown names can say who.** If you show folder or file names, a name can tell Claude who an answer is about, even when names in the text are hidden.
- **Labels link files together.** One person keeps the same label, such as `[name 3]`, across a folder. That lets Claude work with many files, and it also lets Claude see that the same person, condition or account turns up in several. Enough facts about one label could show who it is.
- **Two labels can be one person.** A name written in two ways in two files can get two labels.
- **Labels stop working when Halfdoor restarts.** Claude then has to run the first job again before it can ask about `[name 3]`.
- **Passwords are left out by file name only.** A file called `Passwords.txt` is never read. A password inside an ordinary document is not noticed by this check. The search for private details looks for codes too, and can miss them.
- **A whole drive holds more than you remember.** Halfdoor leaves out system folders, app data and other accounts by their usual names and places, so an unusual setup can slip through. You pick the files for each job, so look at what you tick. Adding only the folders you need is safer.
- **A big folder is not always up to date.** Halfdoor keeps its list of a big folder for five minutes or more, so a new file can take that long to appear. It lists at most 200,000 files.
- **Whole drives are new.** They were tested with an invented folder of 100,000 files on Linux, and with the folder rules of Mac and Windows checked by automated tests. Nobody has tried one on a real Mac or PC yet.
- **Your own words are matched exactly.** Capitals, accents and spacing are ignored. Misspellings and nicknames are missed.
- **Your own words are stored in plain text** in the `.halfdoor` folder. Another program running as you, including a command Claude Code runs, could read the list.
- **A filled-in letter can have the wrong name.** The local model finds the names, and it makes mistakes. Read the whole draft before you save it.
- **A saved letter is an ordinary file.** It sits in your private folder with the real details in it, and is only as safe from Claude as the other files there. Attaching it to a chat gives Claude everything in it.
- **Claude can tell whether you saved or discarded a draft.** It is not told what you changed.
- **Hiding dates and amounts misses some.** Lone years, weekday names and written-out amounts such as "two thousand pounds", the first part of a range such as "10 to 20 pounds", and small numbers with no currency sign in a sentence are not caught. A plain number equal to an amount in the file may be hidden when it did not need to be.
- **A clean preview is not proof.** It runs the same checks as a real answer, so it misses the same kinds of thing, and the model can find slightly different details each time.
- **An instruction can be written to get around redaction.** Asking for names spelled backwards, in code or described ("the only dentist in the village") can carry a detail past both passes. Levels `ask_every` and `ask_per_job` put a person in front of it. The other levels do not.
- **A private file can be drawn out in small pieces.** At `ask_if_flagged` and `auto`, many small jobs could together release most of a file's unflagged text. The log shows each piece.
- **Claude could press the buttons if it controls your browser or screen.** The approval page cannot tell who clicked. Do not give Claude browser or screen control while it is open.
- **A failed file is a small signal.** Claude writes the instruction, so it could ask for a broken answer when a file says a certain thing, and learn one yes or no per file from the failure. Timing can carry a little more. What you approve or reject is visible to Claude as well.
- **A restart loses text that is waiting.** It is kept in memory only, so the job has to run again. The same happens if the model app stops for more than a minute while a job is running.
- **Private folders need the model on this computer.** A model on another computer in your home is refused for them.
- **Adding a file to a chat goes around it.** Typing `@`, dragging a file in, or using Quick Entry on a Mac gives the file, or what is on your screen, straight to Claude. Private mode does not see it.
- **Your browser sees the approval page.** Browser extensions that can read every page can read private text on it.
- **Cloud models are spotted by name and by asking Ollama.** Another model app that quietly sends requests elsewhere would not be noticed.
- **Mail has not been tried with a real mailbox.** Gmail and Outlook were tested with stand-in services and invented messages. Keeping a sign-in has not been tried on a real Mac or Windows PC.
- **A kept mail sign-in can be read by other programs running as you.** It is encrypted, and another program under your account can ask the system for the key. Leave "stay signed in" off if that worries you.
- **Claude's own mail connectors go around Halfdoor.** If one is turned on, Claude can read that mail directly.
- **Shown subject lines can say a lot.** The model does not check them. Only your own words and details with a fixed pattern are hidden in them.
- **Mail attachments are not read,** and only the newest 1,000 messages in each folder are looked at. Work accounts often need an administrator to approve Halfdoor first.
- **Turning a folder private does not take back what Claude already received.**
- **Word files lose some things.** Headers, footers, comments and pictures are not read. The worker sees the body text.
- **PDFs lose their layout.** Columns and tables come through as plain lines and can be jumbled. Scanned PDFs hold pictures, not text, so they are reported as failed. Password-protected PDFs and unusual files have not been tested.
- **Private jobs still show Claude some activity.** Claude can see that a job is running, how many files it has, and when files finish or fail. It is not told sizes or durations, or names unless you choose to show them, but it could work out roughly how long each file took from when the events appear.
- **macOS gives access to more than your chosen folder.** If that folder is in Desktop, Documents or Downloads, the permission covers all of that place. Halfdoor's own code keeps to your folder. macOS does not.
- **The plugin's settings hold the folder's path.** Claude Code keeps them in its own settings file, where Claude may be able to read the path. If a folder's name says who a client is, rename it first. The setup checker prints real paths too.
- **Plugins don't run local tools in ordinary chat.** Chats in the Claude app need the desktop file. The plugin works in Claude Code. Cowork has not been tested.
- **Notes about AI help can be removed.** Anyone can delete them, and converting or printing a file can drop them. They show good faith, not proof.
- **Document notes are not tested in every app.** We checked the files with other software, not with Microsoft Word or Adobe Acrobat. A PDF made to an archive standard (PDF/A) may no longer meet it. Signed and password-protected files are refused.
- **It has been tested on one Mac with a real model.** That Mac has an M-series chip. Installing and running on Linux have been checked with a stand-in model. Windows has passed automated tests with a stand-in model, but not on a real PC, in the Claude app, or with a real model. Intel Macs have not been tested. The [README](README.md#what-has-been-tested) has the full list.
