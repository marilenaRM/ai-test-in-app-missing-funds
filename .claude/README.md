# Claude Code guards

`settings.json` denies reading or editing `.env` and editing the git hooks or these guards; two `PreToolUse(Bash)` hooks
deny commands that read `.env` (`hooks/env-guard.mjs`) or skip the git hooks (`hooks/git-guard.mjs`: `--no-verify`,
`git commit -n`, changing `core.hooksPath`, editing `.githooks/`). Their truth tables run with the unit tests
(`hooks/tests/`).
