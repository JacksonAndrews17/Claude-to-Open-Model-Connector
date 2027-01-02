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
3. If step 1 of the install steps in the main `README.md` says "Coming soon", remove the note there and put the links back, then run `npm run build:plugin` again. They never change:
   - `[Halfdoor for Mac](https://github.com/JacksonAndrews17/Halfdoor/releases/latest/download/Halfdoor-Mac.mcpb)`
   - `[Halfdoor for Windows](https://github.com/JacksonAndrews17/Halfdoor/releases/latest/download/Halfdoor-Windows.mcpb)`

   Also take out "isn't out yet" and "once 1.0.0 is out" under "How much does hiding miss?".
4. Run `claude plugin validate ./plugin --profile directory --strict`.
5. Merge to `main`. People with the plugin get the new version from there.
6. Make the small model for finding private details: `pip install onnx==1.24.0 numpy`, then `python scripts/specialist-model.py`. The next step stops if its files aren't exactly the expected ones.
7. Run `npm run build:mcpb`. It downloads Node.js and refuses a copy that doesn't match its published checksum.
8. If the address in `src/private/specialist-files.ts` names a model release that isn't public yet, publish that one first, as described below.
9. Check the Mac file of this last build once more on a Mac: its checksum, and that it starts. A new build has new checksums, so an earlier check doesn't count for it.
10. Create a GitHub release named after the version and attach `Halfdoor-Mac.mcpb` and `Halfdoor-Windows.mcpb`. Keep those names, because the README and website link to the newest release by file name. Mark the release as the latest. Paste the checksums the build printed. Halfdoor tells people about it, so if it fixes a security problem, give the notes a heading that starts with "Security", such as `## Security fixes`. The notice is then marked. Don't use such a heading otherwise. The tag has to be `v` and the version, such as `v1.0.0`.

### The model release

The Claude Code plugin can't carry the small model, because its files have to be small. It downloads the model from a release of its own, `private-details-1`, after the person says yes. Until that release is public, the download button in setup fails.

1. Attach four files: `build/specialist/details.onnx`, `build/specialist/tokenizer.json`, the repository's `LICENSE` and `packaging/private-details/CREDITS.txt`.
2. Publish it as a pre-release and **not** as the latest. The README and website links follow the latest release, and would break.

   ```
   gh release create private-details-1 --prerelease --latest=false --title "Model for finding private details, 1" --notes-file packaging/private-details/CREDITS.txt build/specialist/details.onnx build/specialist/tokenizer.json LICENSE packaging/private-details/CREDITS.txt
   ```
3. Download both model files from the public page and compare their SHA-256 with `src/private/specialist-files.ts`.
4. Check that `releases/latest` still opens the newest version of Halfdoor.
5. Add the model in a real copy of the plugin, before submitting to the directory.

**The online page** has a release of its own, `finding-models-1`, with the two models that find private details in the browser. The desktop file and the plugin don't use it. `service/models.ts` downloads from it when the page is built, so publish it before the page goes online. The files are `finder-light.onnx` and `finder-standard.onnx`, and their checksums are in `service/src/files.ts`. Publish it the same way, with the repository's `LICENSE` and `CREDITS.md`:

   ```
   gh release create finding-models-1 --prerelease --latest=false --title "Models for the online page, 1" --notes "Two small models that find private details in the browser. Where they come from is in CREDITS.md." finder-light.onnx finder-standard.onnx LICENSE CREDITS.md
   ```

Check both files against `service/src/files.ts` before uploading and again after downloading them from the public page.

**The whole order**, after the last build has been checked and the owner has said yes:

1. `private-details-1`, a pre-release.
2. `finding-models-1`, a pre-release.
3. The version itself, such as `v1.0.0`, as the latest. Then check that the README's download links work.
4. The website. Its workflow downloads the page's models from `finding-models-1`, so it can't run earlier.
5. The online service: "Put it online" in [service/README.md](../service/README.md). The owner signs in to Vercel and adds one DNS record.
6. The two directory forms, by the owner: the plugin with [SUBMIT.md](SUBMIT.md), then the connector with [service/LISTING.md](../service/LISTING.md).

Never change the files in a published model release. A new model gets a new name, such as `private-details-2`.

The directory listing is covered in [SUBMIT.md](SUBMIT.md).
