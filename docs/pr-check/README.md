# Optional pull request check

Flags a pull request whose description has no filled-in "AI assistance" section. It checks only that the section is there, not that it is true.

To use it, copy [`ai-assistance.yml`](ai-assistance.yml) to `.github/workflows/` in your own repository.

A pull request without AI help needs one line instead: `AI assistance: none`.
