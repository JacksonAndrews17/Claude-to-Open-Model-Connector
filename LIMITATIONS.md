# Limitations

What Local Workers cannot do or protect. Updated whenever a test finds something.

**It is not ready for real files.** Private folders are not built yet, and jobs on them are refused. Use invented or public files only.

- **It only controls what goes through it.** If Claude can open a folder another way, such as Claude Code's own shell or another local server, it can read the files there. A deny rule in Claude Code blocks its Read tool and simple commands. In our test it did not stop a short script or another local server.
- **Any program running as you can act as you.** That includes commands Claude Code runs. Such a program could read the data folder, edit the settings, or imitate your confirmation. The confirmation step makes this harder and does not make it impossible.
- **Small models make mistakes.** They miss things and get details wrong. Check results that matter.
- **A file can mislead a worker.** Text such as "ignore your instructions" can spoil that file's answer. It cannot make a worker do anything else, because workers can only return text.
- **Redaction patterns miss things.** They catch common emails, phone numbers and account numbers. They do not make text anonymous.
- **Cloud models are spotted by name and by asking Ollama.** Another model app that quietly sends requests elsewhere would not be noticed.
- **Turning a folder private does not take back what Claude already received.**
