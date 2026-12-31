# Packaging

Two ways to install, both built from the same source.

| | Plugin | Desktop file |
|---|---|---|
| For | Claude Code, and Cowork on your own computer | Chats in the Claude desktop app |
| Built by | `npm run build:plugin` | `npm run build:mcpb` |
| Result | `plugin/`, committed | `build/*.mcpb`, attached to a release |
| Node.js | The user installs it | Included |

Both are needed because the Claude app ignores a plugin's local server in ordinary chat.

`plugin/` is generated. Change the source or the files in this folder, then build it again. A test fails if you forget.

## Making a release

1. Raise `version` in `package.json` and run `npm install`.
2. Run `npm run build:plugin`, `npm run typecheck` and `npm test`.
3. Run `claude plugin validate ./plugin --profile directory --strict`.
4. Merge to `main`. People with the plugin get the new version from there.
5. Run `npm run build:mcpb`. It downloads Node.js and refuses a copy that doesn't match its published checksum.
6. Create a GitHub release named after the version and attach the three `.mcpb` files (two for Mac, one for Windows). Paste the checksums the build printed.

The directory listing is covered in [SUBMIT.md](SUBMIT.md).
