import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { execFileSync } from "node:child_process";
import { IssuesStore } from "../IssuesStore";
import { buildIssueFingerprint, commitIssues, hasIssueChanges, toGitPathspec } from "../extension";

suite("Store", () => {
  let tmpRoot: string;
  let store: IssuesStore;

  setup(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "issues-test-"));
    store = new IssuesStore(tmpRoot);
    fs.mkdirSync(store.location, { recursive: true });
  });

  teardown(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  test("Recreates a missing template and uses it for the new issue", () => {
    store.initializeDefaults();
    const templatePath = path.join(store.location, ".template");
    const template = fs.readFileSync(templatePath, "utf8");
    fs.unlinkSync(templatePath);

    const filePath = store.create(undefined, "New Issue 17");

    assert.ok(fs.existsSync(filePath));
    assert.ok(filePath.endsWith(".md"));
    assert.strictEqual(fs.readFileSync(templatePath, "utf8"), template);
    assert.deepStrictEqual(store.read(filePath), { title: "New Issue 17", priority: 10, status: "planning" });
    const content = fs.readFileSync(filePath, "utf8");
    assert.match(content, /## Goal\n\n## Acceptance Criteria\n\n## Constraints/);
  });

  test("Use existing template", () => {
    const template = "---\ntitle: \npriority: 42\n---\n\nFrom Template";
    fs.writeFileSync(path.join(store.location, ".template"), template);
    store.initializeDefaults();

    const filePath = store.create(undefined, "Templated");

    const content = fs.readFileSync(filePath, "utf8");
    assert.ok(content.includes("priority: 42"));
    assert.ok(content.includes("From Template"));
  });

  test("Uses the default commit message without overwriting an existing config", () => {
    const configPath = path.join(store.location, ".config.json");
    fs.writeFileSync(configPath, "{}");

    store.initializeDefaults();

    assert.strictEqual(store.getCommitMessage(), "backlog");
    assert.strictEqual(fs.readFileSync(configPath, "utf8"), "{}");
  });

  test("Create issue in subfolder", () => {
    const subfolder = path.join(store.location, "Sub");
    fs.mkdirSync(subfolder);

    const filePath = store.create(subfolder, "SubIssue");

    assert.ok(fs.existsSync(filePath));
    assert.ok(filePath.startsWith(subfolder));
  });

  test("Delete an issue", () => {
    const filePath = store.create(undefined, "ToDelete");
    assert.ok(fs.existsSync(filePath));

    store.delete(filePath);

    assert.ok(!fs.existsSync(filePath));
  });

  test("Delete folder recursively", () => {
    const subfolder = path.join(store.location, "ToDeleteFolder");
    fs.mkdirSync(subfolder);
    const filePath = store.create(subfolder, "Inside");
    assert.ok(fs.existsSync(filePath));

    store.delete(subfolder);
    
    assert.ok(!fs.existsSync(subfolder));
  });

  test("Read issue header", () => {
    const filePath = store.create(undefined, "MyReadTest");
    const header = store.read(filePath);

    assert.strictEqual(header.title, "MyReadTest");
    assert.strictEqual(header.priority, 10);
  });

  test("Contains returns true for valid issue", () => {
    const filePath = store.create(undefined, "Known");

    assert.ok(store.contains(filePath));
  });

  test("Contains returns false for .template", () => {
    const templatePath = path.join(store.location, ".template");
    fs.writeFileSync(templatePath, "---\ntitle: Template\npriority: 1\n---");

    assert.strictEqual(store.contains(templatePath), false);
  });

  test("Contains returns false for non-md files", () => {
    const other = path.join(store.location, "note.txt");
    fs.writeFileSync(other, "some content");

    assert.strictEqual(store.contains(other), false);
  });

  test("Contains returns false for file outside issues folder", () => {
    const outside = path.join(tmpRoot, "outside.md");
    fs.writeFileSync(outside, "---\ntitle: Outside\npriority: 1\n---");
    
    assert.strictEqual(store.contains(outside), false);
  });

  test("Resolves docs/issues over top-level issues", () => {
    const topLevelIssues = path.join(tmpRoot, "issues");
    const docsIssues = path.join(tmpRoot, "docs", "issues");
    fs.mkdirSync(topLevelIssues, { recursive: true });
    fs.mkdirSync(docsIssues, { recursive: true });

    const docsStore = new IssuesStore(tmpRoot);

    assert.strictEqual(docsStore.location, docsIssues);
  });

  test("Skips files that match supported issue folder paths", () => {
    fs.writeFileSync(path.join(tmpRoot, "docs"), "Not a directory");
    fs.mkdirSync(path.join(tmpRoot, "doc"));
    fs.writeFileSync(path.join(tmpRoot, "doc", "issues"), "Not a directory");

    assert.strictEqual(new IssuesStore(tmpRoot).location, fs.realpathSync.native(store.location));
  });

  test("Preserves actual casing for docs/Issues", () => {
    const docsIssues = path.join(tmpRoot, "docs", "Issues");
    fs.mkdirSync(docsIssues, { recursive: true });

    const docsStore = new IssuesStore(tmpRoot);

    assert.strictEqual(docsStore.location, fs.realpathSync.native(docsIssues));
  });

  test("Finds issues folder with case-insensitive search", () => {
    const docsIssues = path.join(tmpRoot, "Docs", "ISSUES");
    fs.mkdirSync(docsIssues, { recursive: true });

    const docsStore = new IssuesStore(tmpRoot);

    assert.strictEqual(docsStore.location, fs.realpathSync.native(docsIssues));
  });

  test("Uses workspace root when workspace itself is an issues folder", () => {
    const issuesRoot = path.join(tmpRoot, "docs", "issues");
    fs.mkdirSync(issuesRoot, { recursive: true });

    const issuesRootStore = new IssuesStore(issuesRoot);

    assert.strictEqual(issuesRootStore.location, issuesRoot);
  });

  test("Git pathspec is dot when issues folder equals workspace root", () => {
    const issuesRoot = path.join(tmpRoot, "docs", "issues");

    assert.strictEqual(toGitPathspec(issuesRoot, issuesRoot), ".");
  });

  test("Issue fingerprint changes when root markdown file changes", () => {
    const issuePath = path.join(store.location, "root.md");
    fs.writeFileSync(issuePath, "---\ntitle: Root\npriority: 1\n---\n");
    const before = buildIssueFingerprint(store.location);

    fs.writeFileSync(issuePath, "---\ntitle: Root\npriority: 2\n---\n");
    const after = buildIssueFingerprint(store.location);

    assert.notStrictEqual(after, before);
  });

  test("Issue fingerprint changes when nested markdown file changes", () => {
    const nestedFolder = path.join(store.location, "Sprint 3");
    fs.mkdirSync(nestedFolder, { recursive: true });
    const issuePath = path.join(nestedFolder, "nested.md");
    fs.writeFileSync(issuePath, "---\ntitle: Nested\npriority: 1\n---\n");
    const before = buildIssueFingerprint(store.location);

    fs.writeFileSync(issuePath, "---\ntitle: Nested\npriority: 10\n---\n");
    const after = buildIssueFingerprint(store.location);

    assert.notStrictEqual(after, before);
  });

  test("Issue fingerprint ignores non-markdown files and template file", () => {
    fs.writeFileSync(path.join(store.location, "note.txt"), "ignored");
    fs.writeFileSync(path.join(store.location, ".template"), "---\ntitle: template\npriority: 1\n---\n");

    const before = buildIssueFingerprint(store.location);

    fs.writeFileSync(path.join(store.location, "note.txt"), "changed");
    fs.writeFileSync(path.join(store.location, ".template"), "---\ntitle: template changed\npriority: 2\n---\n");

    const after = buildIssueFingerprint(store.location);

    assert.strictEqual(after, before);
  });
});

suite("Issue commits", () => {
  let tmpRoot: string;
  let issuesRoot: string;

  const git = (...args: string[]) => execFileSync("git", ["-C", tmpRoot, ...args], { encoding: "utf8" }).trim();

  setup(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "issues-git-test-"));
    issuesRoot = path.join(tmpRoot, "issues");
    fs.mkdirSync(issuesRoot, { recursive: true });

    git("init");
    git("config", "user.name", "Test User");
    git("config", "user.email", "test@example.com");
  });

  teardown(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    } catch {
      // Best-effort cleanup: Windows can briefly lock files in temp git repos during test shutdown.
    }
  });

  function commitIssue(name: string, content = "---\ntitle: Test\npriority: 1\n---\n") {
    const issuePath = path.join(issuesRoot, name);
    fs.writeFileSync(issuePath, content);
    git("add", "-A", "--", "issues");
    git("commit", "-m", "seed", "--", "issues");
    return issuePath;
  }

  test("Detects untracked files under issues", async () => {
    fs.writeFileSync(path.join(issuesRoot, "new.md"), "---\ntitle: New\npriority: 1\n---\n");

    assert.strictEqual(await hasIssueChanges(tmpRoot, issuesRoot), true);
  });

  test("Detects modified tracked files under issues", async () => {
    const issuePath = commitIssue("tracked.md");
    fs.writeFileSync(issuePath, "---\ntitle: Changed\npriority: 1\n---\n");

    assert.strictEqual(await hasIssueChanges(tmpRoot, issuesRoot), true);
  });

  test("Detects deleted tracked files under issues", async () => {
    const issuePath = commitIssue("gone.md");
    fs.unlinkSync(issuePath);

    assert.strictEqual(await hasIssueChanges(tmpRoot, issuesRoot), true);
  });

  test("Ignores changes outside issues", async () => {
    fs.writeFileSync(path.join(tmpRoot, "outside.md"), "outside");

    assert.strictEqual(await hasIssueChanges(tmpRoot, issuesRoot), false);
  });

  test("Commits only issue folder changes using the current configured message", async () => {
    const store = new IssuesStore(tmpRoot);
    store.initializeDefaults();
    fs.writeFileSync(path.join(issuesRoot, ".config.json"), '{"commit-message":"issue updated"}');
    fs.writeFileSync(path.join(issuesRoot, "new.md"), "---\ntitle: New\npriority: 1\n---\n");
    fs.writeFileSync(path.join(tmpRoot, "outside.md"), "outside");

    assert.strictEqual(await commitIssues(tmpRoot, store), true);

    assert.strictEqual(git("log", "-1", "--format=%s"), "issue updated");
    assert.strictEqual(git("status", "--porcelain"), "?? outside.md");
  });

  test("Commits with backlog by default and restores a deleted default config without a new commit", async () => {
    const store = new IssuesStore(tmpRoot);
    store.initializeDefaults();

    assert.strictEqual(await commitIssues(tmpRoot, store), true);
    assert.strictEqual(git("log", "-1", "--format=%s"), "backlog");

    const configPath = path.join(issuesRoot, ".config.json");
    fs.unlinkSync(configPath);

    assert.strictEqual(await commitIssues(tmpRoot, store), false);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(configPath, "utf8")), { "commit-message": "backlog" });
  });

  test("Rejects an invalid commit message before staging changes", async () => {
    const store = new IssuesStore(tmpRoot);
    fs.writeFileSync(path.join(issuesRoot, ".config.json"), '{"commit-message":" "}');
    fs.writeFileSync(path.join(issuesRoot, "new.md"), "---\ntitle: New\npriority: 1\n---\n");

    await assert.rejects(commitIssues(tmpRoot, store), /"commit-message".*must be a non-blank string/);

    assert.strictEqual(git("diff", "--cached", "--name-only"), "");
  });
});
