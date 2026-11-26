
Pragmatic Issue Tracker based on Markdown, VsCode and your version control system.

## Development

Use Node.js 22.13 or later in the 22.x series, or Node.js 24 or later.
Install dependencies with `npm install`, then run `npm test`.
Keep `@types/vscode` pinned to the minimum version in `engines.vscode` so `vsce` can package the extension.

## Setup

If the Issues view shows a setup hint, create `docs/issues` under your workspace root, then run
**Developer: Reload Window** from the Command Palette to pick it up.
Supported locations are `issues`, `doc/issues`, and `docs/issues` from your workspace root.
Opening VS Code directly in an `issues` folder is also supported.

Sub folders are supported.

## Template

The extension creates a `.template` in the issues folder if one is missing. By default, new issues have
priority `10`, status `planning`, and sections for Goal, Acceptance Criteria, and Constraints.
Edit `.template` to customize new issues. If you delete it, the default is recreated when you create an issue.

## Commit message

The extension creates a `.config.json` next to `.template` with `backlog` as the default commit message.
To change it, edit the file:

```json
{
  "commit-message": "issue updated"
}
```

The **Commit** action reads this file each time. If the file is deleted, it is recreated with the default.
Omitting `commit-message` also uses `backlog`. Invalid JSON or an invalid message stops the commit before staging.

## No status in tree view?

This issue explorer is meant to be very, very simple. The idea is: existing issues are open issues,
solved issues are simply deleted.
