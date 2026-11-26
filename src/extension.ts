import * as vscode from "vscode";
import { IssuesProvider } from "./IssuesProvider";
import * as path from "path";
import * as fs from "node:fs";
import { execFile } from "node:child_process";
import { IssueItem } from "./IssueItem";
import { IssuesStore } from "./IssuesStore";

const ISSUE_POLL_INTERVAL_MS = 2000;
const SETUP_HINT = "No issues folder found. Create docs/issues at the workspace root, then run Developer: Reload Window from the Command Palette.";

function runGit(rootPath: string, args: string[]) {
  return new Promise<string>((resolve, reject) => {
    execFile("git", ["-C", rootPath, ...args], (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr.trim() || error.message));
        return;
      }

      resolve(stdout.trim());
    });
  });
}

export async function hasIssueChanges(rootPath: string, issuesPathspec: string) {
  const status = await runGit(rootPath, ["status", "--porcelain", "--untracked-files=all", "--", issuesPathspec]);

  return status.length > 0;
}

async function createNewIssue(store: IssuesStore, folder?: string | undefined) {
  const name = await vscode.window.showInputBox({ prompt: "Enter issue name" });
  if (!name) {
    return false;
  }

  const filePath = store.create(folder, name);

  const doc = await vscode.workspace.openTextDocument(filePath);
  await vscode.window.showTextDocument(doc);

  return true;
}

async function deleteIssue(store: IssuesStore, item: IssueItem) {
  const label = path.basename(item.targetUri.fsPath);
  const confirmed = await vscode.window.showWarningMessage(`Delete "${label}"? This cannot be undone.`, { modal: true }, "Yes");

  if (confirmed !== "Yes") {
    return;
  }

  store.delete(item.targetUri.fsPath);
}

function registerFileWatcher(store: IssuesStore, issuesProvider: IssuesProvider, context: vscode.ExtensionContext) {
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(store.location, "**"));

  watcher.onDidChange(() => issuesProvider.refresh());
  watcher.onDidCreate(() => issuesProvider.refresh());
  watcher.onDidDelete(() => issuesProvider.refresh());

  context.subscriptions.push(watcher);
}

export function buildIssueFingerprint(issuesLocation: string) {
  if (!fs.existsSync(issuesLocation)) {
    return "__missing__";
  }

  const entries: string[] = [];
  const stack = [issuesLocation];

  while (stack.length > 0) {
    const currentFolder = stack.pop();

    if (!currentFolder) {
      continue;
    }

    let children: fs.Dirent[];
    try {
      children = fs.readdirSync(currentFolder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      continue;
    }

    for (const child of children) {
      const fullPath = path.join(currentFolder, child.name);

      if (child.isDirectory()) {
        stack.push(fullPath);
        continue;
      }

      if (!child.isFile() || !child.name.endsWith(".md") || child.name === ".template") {
        continue;
      }

      try {
        const stat = fs.statSync(fullPath);
        const relativePath = path.relative(issuesLocation, fullPath).split(path.sep).join("/");
        entries.push(`${relativePath}:${stat.size}:${stat.mtimeMs}`);
      } catch {
        // Ignore transient file system races and evaluate on next interval.
      }
    }
  }

  return entries.join("|");
}

function registerPollingWatcher(store: IssuesStore, issuesProvider: IssuesProvider, context: vscode.ExtensionContext) {
  let lastFingerprint = buildIssueFingerprint(store.location);

  const timer = setInterval(() => {
    const currentFingerprint = buildIssueFingerprint(store.location);

    if (currentFingerprint !== lastFingerprint) {
      lastFingerprint = currentFingerprint;
      issuesProvider.refresh();
    }
  }, ISSUE_POLL_INTERVAL_MS);

  context.subscriptions.push(new vscode.Disposable(() => clearInterval(timer)));
}

export function toGitPathspec(rootPath: string, issuesLocation: string) {
  const relativePath = path.relative(rootPath, issuesLocation).split(path.sep).join("/");

  return relativePath || ".";
}

export async function commitIssues(rootPath: string, store: IssuesStore) {
  const gitRoot = await runGit(rootPath, ["rev-parse", "--show-toplevel"]);
  const issuesTarget = path.resolve(store.location);
  const message = store.getCommitMessage();

  if (!(await hasIssueChanges(gitRoot, issuesTarget))) {
    return false;
  }

  await runGit(gitRoot, ["add", "-A", "--", issuesTarget]);
  await runGit(gitRoot, ["commit", "-m", message, "--", issuesTarget]);
  return true;
}

export function activate(context: vscode.ExtensionContext) {
  const rootPath = vscode.workspace.workspaceFolders?.[0].uri.fsPath;
  if (!rootPath) {
    return;
  }

  const store = new IssuesStore(rootPath);
  const hasIssuesFolder = fs.statSync(store.location, { throwIfNoEntry: false })?.isDirectory() === true;
  const issuesProvider = new IssuesProvider(store);
  const view = vscode.window.createTreeView<IssueItem>("issueExplorer", {
    treeDataProvider: hasIssuesFolder ? issuesProvider : {
      getTreeItem: (item) => item,
      getChildren: () => [],
    },
  });

  function registerIssueCommand<Args extends unknown[]>(command: string, handler: (...args: Args) => unknown) {
    return vscode.commands.registerCommand(command, hasIssuesFolder ? handler : () => {
      void vscode.window.showInformationMessage(SETUP_HINT);
    });
  }

  context.subscriptions.push(
    view,
    registerIssueCommand("issueExplorer.refresh", () => issuesProvider.refresh()),

    registerIssueCommand("issueExplorer.newIssueInFolder", async (target: IssueItem) => {
      const created = await createNewIssue(store, target.targetUri.fsPath);

      if (created) {
        issuesProvider.refresh();
      }
    }),

    registerIssueCommand("issueExplorer.newIssue", async () => {
      const created = await createNewIssue(store);

      if (created) {
        issuesProvider.refresh();
      }
    }),

    registerIssueCommand("issueExplorer.deleteIssue", (target: IssueItem) => deleteIssue(store, target)),

    registerIssueCommand("issueExplorer.commitIssues", async () => {
      try {
        if (await commitIssues(rootPath, store)) {
          await vscode.commands.executeCommand("git.refresh");
        } else {
          void vscode.window.showInformationMessage(`No changes under ${store.location} to commit.`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Issue commit failed: ${message}`);
      }
    })
  );

  if (!hasIssuesFolder) {
    view.message = SETUP_HINT;
    return;
  }

  try {
    store.initializeDefaults();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Issue setup failed: ${message}`);
  }

  registerFileWatcher(store, issuesProvider, context);
  registerPollingWatcher(store, issuesProvider, context);
}

export function deactivate() {}
