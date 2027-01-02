# How Halfdoor looks and reads

One style for the app, the card in the chat, the live view and the website. The colors come from the logo.

## Colors

| Use | Light | Dark |
|---|---|---|
| Window background | `#f4f7f8` | `#0b171e` |
| Card | `#ffffff` | `#13242e` |
| Hairline | `#e0e7ea` | `#253944` |
| Button and field border | `#8596a0` | `#71848f` |
| Text | `#12222c` (navy) | `#eef4f7` |
| Secondary text | `#566873` | `#a9bac4` |
| **Main button, links, selected** | `#1d6f94` (blue), white text | `#8fd0ee`, `#0b171e` text |
| Main button, pointer over it | `#165a79` | `#b0dff5` |
| Selected background | `#e6f1f6` | `#16303d` |
| Small accent | `#ffd23f` (yellow) | `#ffd23f` |
| Hidden detail label | navy, white text | `#eef4f7`, navy text |
| Caution box | `#fff1c9`, `#4a3700` text | `#3d310f`, `#ffeaa8` text |
| Error box | `#fde5dd`, `#7a1e06` text | `#4a1d10`, `#ffd9cc` text |
| Don't send, remove, stop (text only) | `#b93010` | `#ff9a7a` |

- Green is not used. "Done" is a navy circle with a yellow tick.
- Yellow is never text on white and never a button. One small touch of it on a screen is enough.
- Color never carries meaning alone. Send to Claude is the wide, filled button and comes last. Don't send is narrow, outlined and comes first. Each says what it does.
- A button that lets Claude see more uses the caution colors and a warning sign, never the blue of Send to Claude.

## Type, spacing and shape

- The computer's own font. Body text 16px with 1.5 line height. Screen title 1.5rem, card title 1.1rem, both weight 650. Nothing under 13px.
- Space in steps of 4px: 8 inside a group, 16 between parts, 20 inside a card, 24 to 32 between sections.
- Cards have 14px corners and a soft shadow, no border. Buttons and fields have 10px corners and are at least 44px tall.
- One filled button on a screen. Other buttons are white with a thin border, or plain text when they matter least.
- Movement is a short fade, and none when the person's computer asks for less.

## Words

- Say what happens, in plain sentences. No file paths, ids, code, JSON or model names on an ordinary screen. Anything technical that has to stay goes under **Advanced**.
- "The Halfdoor app" is all of it. "The review window" is the same app when it opens by itself because an answer is waiting.
- Screens: Home, Review, Jobs, Folders, Mail, History, Settings, and Help at the bottom of the list. The app opens on Home, which shows the live view. When an answer waits and Halfdoor or Claude opens the window, it is small and starts on Review.
- "Waiting for you", "Send this answer to Claude?", "Claude will receive exactly this", "Not sent".
- Buttons say what happens: **Don't send**, **Edit**, **Send to Claude**. Not "Approve" or "Reject".
- The app ends with "Done. Go back to Claude to see the answer."
