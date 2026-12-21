# chezmoi for VS Code

Bring the [chezmoi](https://www.chezmoi.io/) dotfiles workflow into the editor: live template preview, an apply reminder, and a pending-changes view — all wired to your local `chezmoi` CLI.

## Getting started

1. Install the [chezmoi CLI](https://www.chezmoi.io/install/) and use **Extensions: Install from VSIX…** to install a [release build](https://github.com/wujiu0/chezmoi-vsc/releases).
2. Already using chezmoi? Open the **chezmoi** activity bar and check **Changes**. Otherwise run **Chezmoi: Initialize…**. Leave the repository blank to start fresh, or enter a GitHub user, `user/repo`, or a Git URL. Only use a repository you trust: templates and scripts can execute commands.
3. Choose **Initialize and review** to inspect changes first. **Initialize and apply now** can overwrite files in your home directory.
4. Open a template in the source directory and run **Chezmoi: Open Preview to Side**. Save your changes, inspect the diff, then apply a single file or use **Chezmoi: Apply**.

## Features

- **Live template preview** — open a `*.tmpl` source file and run **Chezmoi: Open Preview to Side** to see the rendered output, refreshed as you type. Rendering pipes the file through `chezmoi execute-template`; errors render inside the preview, not as popups.
- **Apply reminder in the status bar** — a status bar item shows the number of pending changes (`$(sync) chezmoi: N`) and turns to `$(check) chezmoi` when everything is applied. Click it for a quick menu (Apply All, Show Diff, Show Status, Refresh, …).
- **Changes and Managed** — Changes lists pending entries; Managed shows all managed files as a tree or flat list. Per-item actions: apply this file, re-add from `$HOME`, open diff, open source/target, copy target path, encrypt/decrypt, and forget.
- **Command palette wrapper** — common `chezmoi` operations without leaving the editor: Apply, Add Current File, Re-add, Forget, Show Status, Show Diff, Encrypt…/Decrypt…, Edit Config, Open Source Directory, Refresh.

## Sync with Git

- **Update (Pull & Apply)** pulls remote changes and applies them to your home directory. Review upstream changes first.
- **Push** sends existing commits. **Commit All & Push…** stages **all** changes in the source repo, commits them, then pushes. For selective staging, use **Open in Source Control** instead.
- Click the status bar to see ahead/behind counts. These compare against the locally cached upstream; **Refresh** rechecks counts without fetching from the network.

Write commands run in the integrated terminal so you can respond to prompts. Wait for a command to finish before starting another. If shell integration is unavailable, run **Chezmoi: Refresh** afterwards.

## Troubleshooting

An incomplete refresh shows the CLI error with **Show Output** and **Retry**. Repeated refreshes with the same warning stay quiet until recovery. You can also open **Show Output** from the affected view.

If an encrypted file blocks status, Changes retries without encrypted files and labels the result as partial. Managed still lists encrypted files when available. **Apply All** still includes files omitted from the list.

## Requirements

- **chezmoi** installed and on your `PATH` (or point `chezmoi.executable` at the binary). See the [chezmoi install guide](https://www.chezmoi.io/install/).
- **VS Code 1.120 or newer.** The extension runs in the Node extension host (it spawns the `chezmoi` binary), so it does not work in web/`vscode.dev`.

## Extension Settings

| Setting | Default | Description |
| --- | --- | --- |
| `chezmoi.executable` | `"chezmoi"` | Path to the chezmoi binary. |
| `chezmoi.sourceDir` | `""` | Use an absolute path or `~/path` for reads and writes, including init and Git. Empty uses the CLI default. This does **not** change the destination home directory. |
| `chezmoi.preview.autoOpen` | `false` | Automatically open the preview when opening a `.tmpl` file. |
| `chezmoi.preview.debounce` | `300` | Milliseconds to wait before refreshing the preview on edit. |
| `chezmoi.preview.maxFileSize` | `1048576` | Skip preview for files larger than this (bytes). |
| `chezmoi.statusBar.enabled` | `true` | Show the chezmoi status bar item. |
| `chezmoi.tree.managedView` | `"tree"` | Show managed files as a nested `tree` or a flat `list`. |
| `chezmoi.tree.clickAction` | `"diff"` | Action when clicking a file node: `diff`, `source`, or `target`. |
| `chezmoi.notifications.applyReminder` | `"statusBarOnly"` | How to notify when source files change: `off`, `statusBarOnly`, or `toast`. |
| `chezmoi.git.aheadBehind` | `true` | Show local ahead/behind counts in the status-bar menu. |
| `chezmoi.advanced.executeTemplateArgs` | `[]` | Extra arguments to pass to `chezmoi execute-template`. |

## Known limitations

- Encrypted files are never auto-previewed (rendering them can block waiting for a passphrase); use the explicit Decrypt action instead.
- Web / `vscode.dev` is not supported — the extension needs a local `chezmoi` binary.

## Development

Install dependencies with `pnpm install --frozen-lockfile`. Run `pnpm test` for lint, type checking and extension host tests. On macOS or Linux with chezmoi and Git installed, run `CHEZMOI_INTEGRATION=1 pnpm test` to include real CLI and preview workflows. They use temporary dotfiles and a local Git remote. Set `VSCODE_TEST_VERSION` to select a specific VS Code version.

Run `pnpm run build` for the production bundle, or `vsce package --no-dependencies` to build a VSIX with the VS Code packaging CLI.

See the [changelog](./CHANGELOG.md) for release notes.
