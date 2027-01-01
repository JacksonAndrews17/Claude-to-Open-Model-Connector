# Full check

For people comfortable with a terminal. If you aren't, ask Claude: "Check my Halfdoor setup."

The `doctor` command tests the settings, the model and each folder, and says what to fix.

- **Plugin:** run `node start.mjs doctor` in the plugin's folder.
- **From the source code:** run `node src/cli.ts doctor`.

Run it in your own terminal window, not through Claude. It prints the real path of every folder, and a folder's name can hold a client's name. If you ask for help, leave those out.

For a computer without a browser, `setup terminal` in place of `doctor` asks the setup questions there.
