# Branch protection for main

`protect-main.json` protects the default branch: no deletion, no force push, changes only through a pull request with
resolved threads and the three CI checks green (0 approvals required: a single maintainer cannot approve their own PR).

GitHub only enforces rulesets on a private repository with GitHub Pro (or once the repository is public). Until then the
`pre-push` hook refuses direct pushes to main. To apply it:

```bash
gh api -X POST repos/{owner}/{repo}/rulesets --input .github/rulesets/protect-main.json
```
