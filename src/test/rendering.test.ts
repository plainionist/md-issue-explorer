import * as assert from 'assert';
import * as path from 'path';
import * as fs from 'fs';
import * as vscode from 'vscode';
import { IssuesProvider } from '../IssuesProvider';
import { IssuesStore } from '../IssuesStore';

suite('Issue Explorer - Tree Rendering', () => {
  const workspaceRoot = path.resolve(__dirname, './test-data');
  const issuesPath = path.join(workspaceRoot, 'issues');

  setup(() => {
    fs.rmSync(issuesPath, { recursive: true, force: true });
    fs.mkdirSync(issuesPath, { recursive: true });
  });

  test('Single MD file, frontmatter title used as label in tree', async () => {
    const fileContent = `---\ntitle: My Frontmatter Title\npriority: 1\n---\n\nSome content.`;
    const filePath = path.join(issuesPath, 'my-issue.md');
    fs.writeFileSync(filePath, fileContent);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].label, 'My Frontmatter Title');
  });

  test('Given a new issue file, when tree is refreshed, then it is listed', async () => {
    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));

    let items = await provider.getChildren();
    assert.strictEqual(items.length, 0);

    fs.writeFileSync(path.join(issuesPath, 'new.md'), `---\ntitle: New Issue\npriority: 1\n---`);

    provider.refresh();
    items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].label, 'New Issue');
  });

  test('Given an existing issue, when status is modified and tree is refreshed, then updated status appears', async () => {
    const filePath = path.join(issuesPath, 'existing.md');
    fs.writeFileSync(filePath, `---\ntitle: Task\npriority: 1\nstatus: open\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));

    let items = await provider.getChildren();
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].label, 'Task');

    fs.writeFileSync(filePath, `---\ntitle: Task\npriority: 1\nstatus: blocked\n---`);

    provider.refresh();
    items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].status, 'blocked');
  });

  test('Given a file in a subfolder, when its status is modified and tree is refreshed, then updated status appears', async () => {
    const subfolder = path.join(issuesPath, 'Sprint 1');
    fs.mkdirSync(subfolder, { recursive: true });
    const filePath = path.join(subfolder, 'nested.md');
    fs.writeFileSync(filePath, `---\ntitle: Nested Task\npriority: 2\nstatus: open\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));

    let items = await provider.getChildren();
    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].label, 'Sprint 1');

    const children = await provider.getChildren(items[0]);
    assert.strictEqual(children.length, 1);
    assert.strictEqual(children[0].label, 'Nested Task');
    assert.strictEqual(children[0].status, 'open');

    fs.writeFileSync(filePath, `---\ntitle: Nested Task\npriority: 2\nstatus: blocked\n---`);

    provider.refresh();
    items = await provider.getChildren();
    const updatedChildren = await provider.getChildren(items[0]);

    assert.strictEqual(updatedChildren[0].status, 'blocked');
  });

  test('Two MD files are sorted by priority', async () => {
    fs.writeFileSync(path.join(issuesPath, 'a.md'), `---\ntitle: A\npriority: 5\n---`);
    fs.writeFileSync(path.join(issuesPath, 'b.md'), `---\ntitle: B\npriority: 1\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 2);
    assert.strictEqual(items[0].label, 'B');
    assert.strictEqual(items[1].label, 'A');
  });

  test('Folder is included and its priority reflects the highest child priority', async () => {
    const folder = path.join(issuesPath, 'Release 1');
    fs.writeFileSync(path.join(issuesPath, 'a.md'), `---\ntitle: A\npriority: 5\n---`);
    fs.writeFileSync(path.join(issuesPath, 'b.md'), `---\ntitle: B\npriority: 1\n---`);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'x.md'), `---\ntitle: X\npriority: 3\n---`);
    fs.writeFileSync(path.join(folder, 'y.md'), `---\ntitle: Y\npriority: 2\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 3);
    assert.strictEqual(items[1].label, 'Release 1');
    assert.strictEqual(items[1].priority, 2);

    const children = await provider.getChildren(items[1]);
    assert.strictEqual(children.length, 2);
    assert.strictEqual(children[0].label, 'Y');
    assert.strictEqual(children[1].label, 'X');
  });

  test('.template file is not shown in the tree', async () => {
    fs.writeFileSync(path.join(issuesPath, '.template'), `---\ntitle: Template\npriority: 0\n---`);
    fs.writeFileSync(path.join(issuesPath, 'real.md'), `---\ntitle: Real\npriority: 1\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].label, 'Real');
  });

  test('Non-markdown files are ignored', async () => {
    fs.writeFileSync(path.join(issuesPath, 'real.md'), `---\ntitle: Real\npriority: 1\n---`);
    fs.writeFileSync(path.join(issuesPath, 'notes.txt'), `This should be ignored`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.strictEqual(items[0].label, 'Real');
  });

  test('Finds mixed-case issues folder when rendering tree', async () => {
    fs.rmSync(issuesPath, { recursive: true, force: true });
    const mixedCaseIssuesPath = path.join(workspaceRoot, 'Issues');
    fs.mkdirSync(mixedCaseIssuesPath, { recursive: true });
    fs.writeFileSync(path.join(mixedCaseIssuesPath, 'real.md'), `---\ntitle: Real\npriority: 1\n---`);

    try {
      const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
      const items = await provider.getChildren();

      assert.strictEqual(items.length, 1);
      assert.strictEqual(items[0].label, 'Real');
    } finally {
      fs.rmSync(mixedCaseIssuesPath, { recursive: true, force: true });
      fs.mkdirSync(issuesPath, { recursive: true });
    }
  });

  test('Status green uses green circle icon', async () => {
    fs.writeFileSync(path.join(issuesPath, 'green.md'), `---\ntitle: Green\npriority: 1\nstatus: green\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.ok(items[0].iconPath instanceof vscode.ThemeIcon);
    const icon = items[0].iconPath as vscode.ThemeIcon;
    assert.strictEqual(icon.id, 'circle-filled');
    assert.strictEqual(icon.color?.id, 'charts.green');
  });

  test('Status open uses green circle icon', async () => {
    fs.writeFileSync(path.join(issuesPath, 'open.md'), `---\ntitle: Open\npriority: 1\nstatus: open\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.ok(items[0].iconPath instanceof vscode.ThemeIcon);
    const icon = items[0].iconPath as vscode.ThemeIcon;
    assert.strictEqual(icon.id, 'circle-filled');
    assert.strictEqual(icon.color?.id, 'charts.green');
  });

  test('Status ready uses green circle icon', async () => {
    fs.writeFileSync(path.join(issuesPath, 'ready.md'), `---\ntitle: Ready\npriority: 1\nstatus: ready\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.ok(items[0].iconPath instanceof vscode.ThemeIcon);
    const icon = items[0].iconPath as vscode.ThemeIcon;
    assert.strictEqual(icon.id, 'circle-filled');
    assert.strictEqual(icon.color?.id, 'charts.green');
  });

  test('Status review uses yellow circle icon', async () => {
    fs.writeFileSync(path.join(issuesPath, 'review.md'), `---\ntitle: Review\npriority: 1\nstatus: review\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.ok(items[0].iconPath instanceof vscode.ThemeIcon);
    const icon = items[0].iconPath as vscode.ThemeIcon;
    assert.strictEqual(icon.id, 'circle-filled');
    assert.strictEqual(icon.color?.id, 'charts.yellow');
  });

  test('Status in-review uses yellow circle icon', async () => {
    fs.writeFileSync(path.join(issuesPath, 'in-review.md'), `---\ntitle: In Review\npriority: 1\nstatus: in-review\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.ok(items[0].iconPath instanceof vscode.ThemeIcon);
    const icon = items[0].iconPath as vscode.ThemeIcon;
    assert.strictEqual(icon.id, 'circle-filled');
    assert.strictEqual(icon.color?.id, 'charts.yellow');
  });

  test('Status blocked uses red circle icon', async () => {
    fs.writeFileSync(path.join(issuesPath, 'blocked.md'), `---\ntitle: Blocked\npriority: 1\nstatus: blocked\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.ok(items[0].iconPath instanceof vscode.ThemeIcon);
    const icon = items[0].iconPath as vscode.ThemeIcon;
    assert.strictEqual(icon.id, 'circle-filled');
    assert.strictEqual(icon.color?.id, 'charts.red');
  });

  test('No status uses white outlined circle icon', async () => {
    fs.writeFileSync(path.join(issuesPath, 'default.md'), `---\ntitle: Default\npriority: 1\n---`);

    const provider = new IssuesProvider(new IssuesStore(workspaceRoot));
    const items = await provider.getChildren();

    assert.strictEqual(items.length, 1);
    assert.ok(items[0].iconPath instanceof vscode.ThemeIcon);
    const icon = items[0].iconPath as vscode.ThemeIcon;
    assert.strictEqual(icon.id, 'circle-outline');
    assert.strictEqual(icon.color?.id, 'foreground');
  });
});
