import * as fs from "node:fs";
import * as path from "node:path";
import matter from "gray-matter";

type IssueHeader = {
  title: string;
  priority: number;
  status?: string;
};

export class IssuesStore {
  constructor(workspaceRoot: string) {
    this.location = this.resolveLocation(workspaceRoot);
  }

  public readonly location: string;

  private canonicalizeExistingPath(fullPath: string) {
    return fs.realpathSync.native(fullPath);
  }

  private resolvePathCaseInsensitive(rootPath: string, relativePath: string) {
    let currentPath = rootPath;

    for (const segment of relativePath.split(path.sep)) {
      const match = fs.readdirSync(currentPath, { withFileTypes: true }).find((entry) => entry.name.toLowerCase() === segment.toLowerCase());

      if (!match) {
        return undefined;
      }

      currentPath = path.join(currentPath, match.name);
    }

    return currentPath;
  }

  private resolveLocation(workspaceRoot: string) {
    // Support opening VS Code directly on an issues folder.
    if (path.basename(workspaceRoot).toLowerCase() === "issues") {
      return this.canonicalizeExistingPath(workspaceRoot);
    }

    const candidatePaths = [path.join("docs", "issues"), path.join("doc", "issues"), "issues"];

    for (const candidatePath of candidatePaths) {
      const fullPath = this.resolvePathCaseInsensitive(workspaceRoot, candidatePath);

      if (fullPath) {
        return this.canonicalizeExistingPath(fullPath);
      }
    }

    return path.join(workspaceRoot, "issues");
  }

  public create(folder: string | undefined, name: string) {
    const templatePath = path.join(this.location, ".template");
    const defaultTemplate = "---\ntitle: \npriority: 9999\n---\n\n";
    const templateContent = fs.existsSync(templatePath) ? fs.readFileSync(templatePath, "utf8") : defaultTemplate;

    const parsed = matter(templateContent);
    parsed.data.title = name;

    const filePath = path.join(folder ?? this.location, name.endsWith(".md") ? name : `${name}.md`);
    const issueContent = matter.stringify(parsed.content, parsed.data);
    fs.writeFileSync(filePath, issueContent);

    return filePath;
  }

  public delete(filePath: string) {
    const stats = fs.statSync(filePath);

    if (stats.isDirectory()) {
      fs.rmSync(filePath, { recursive: true, force: true });
    } else {
      fs.unlinkSync(filePath);
    }
  }

  public read(filePath: string): IssueHeader {
    const content = fs.readFileSync(filePath, "utf8");
    const doc = matter(content);
    const status = typeof doc.data.status === "string" ? doc.data.status.trim().toLowerCase() : undefined;
    
    return {
      title: doc.data.title,
      priority: doc.data.priority ?? 9999,
      status,
    };
  }

  public contains(fsPath: string) {
    const relativePath = path.relative(this.location, fsPath);

    return !relativePath.startsWith("..") && relativePath.endsWith(".md") && path.basename(fsPath) !== ".template";
  }
}
