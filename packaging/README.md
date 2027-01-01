# Packaging

Two ways to install, both built from the same source.

| | Plugin | Desktop file |
|---|---|---|
| For | Claude Code, and Cowork on your own computer | Chats in the Claude desktop app |
| Built by | `npm run build:plugin` | `npm run build:mcpb` |
| Result | `plugin/`, committed | `build/*.mcpb`, attached to a release |
| Node.js | The user installs it | Included. The Mac file carries one for each kind of chip, and `start.sh` picks the right one |

Both are needed because the Claude app ignores a plugin's local server in ordinary chat.

`plugin/` is generated. Change the source or the files in this folder, then build it again. A test fails if you forget.

## Making a release

1. Raise `version` in `package.json` and run `npm install`.
2. Run `npm run build:plugin`, `npm run typecheck` and `npm test`.
3. Run `claude plugin validate ./plugin --profile directory --strict`.
4. Merge to `main`. People with the plugin get the new version from there.
5. Run `npm run build:mcpb`. It downloads Node.js and refuses a copy that doesn't match its published checksum.
6. Create a GitHub release named after the version and attach `Halfdoor-Mac.mcpb` and `Halfdoor-Windows.mcpb`. Keep those names, because the README and website link to the newest release by file name. Mark the release as the latest. Paste the checksums the build printed.

The directory listing is covered in [SUBMIT.md](SUBMIT.md).
