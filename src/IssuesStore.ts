import * as fs from "node:fs";
import * as path from "node:path";
import matter from "gray-matter";

const TEMPLATE_FILE = ".template";
const CONFIG_FILE = ".config.json";
const DEFAULT_COMMIT_MESSAGE = "backlog";
const DEFAULT_CONFIG = `${JSON.stringify({ "commit-message": DEFAULT_COMMIT_MESSAGE }, null, 2)}\n`;
const DEFAULT_TEMPLATE = `---
title:
priority: 10
status: planning
---

## Goal

## Acceptance Criteria

## Constraints
`;

type IssueHeader = {
  title: string;
  priority: number;
  status?: string;
};

function hasFileErrorCode(error: unknown, code: string) {
  return error instanceof Error && "code" in error && error.code === code;
}

function createDefaultFile(filePath: string, content: string) {
  try {
    fs.writeFileSync(filePath, content, { flag: "wx" });
  } catch (error) {
    if (!hasFileErrorCode(error, "EEXIST")) {
      throw error;
    }
  }
}

function readOrCreateFile(filePath: string, defaultContent: string) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (!hasFileErrorCode(error, "ENOENT")) {
      throw error;
    }
  }

  createDefaultFile(filePath, defaultContent);
  return fs.readFileSync(filePath, "utf8");
}

export class IssuesStore {
  constructor(workspaceRoot: string) {
    this.location = this.resolveLocation(workspaceRoot);
  }

  public readonly location: string;

  private canonicalizeExistingPath(fullPath: string) {
    return fs.realpathSync.native(fullPath);
  }

  private resolveDirectoryCaseInsensitive(rootPath: string, relativePath: string) {
    let currentPath = rootPath;

    for (const segment of relativePath.split(path.sep)) {
      const match = fs.readdirSync(currentPath, { withFileTypes: true }).find((entry) =>
        entry.name.toLowerCase() === segment.toLowerCase() &&
        fs.statSync(path.join(currentPath, entry.name), { throwIfNoEntry: false })?.isDirectory()
      );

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
      const fullPath = this.resolveDirectoryCaseInsensitive(workspaceRoot, candidatePath);

      if (fullPath) {
        return this.canonicalizeExistingPath(fullPath);
      }
    }

    return path.join(workspaceRoot, "issues");
  }

  public initializeDefaults() {
    if (fs.statSync(this.location, { throwIfNoEntry: false })) {
      createDefaultFile(path.join(this.location, TEMPLATE_FILE), DEFAULT_TEMPLATE);
      createDefaultFile(path.join(this.location, CONFIG_FILE), DEFAULT_CONFIG);
    }
  }

  public getCommitMessage() {
    if (!fs.statSync(this.location, { throwIfNoEntry: false })) {
      return DEFAULT_COMMIT_MESSAGE;
    }

    const configPath = path.join(this.location, CONFIG_FILE);
    const content = readOrCreateFile(configPath, DEFAULT_CONFIG);
    let config: unknown;
    try {
      config = JSON.parse(content);
    } catch (error) {
      throw new Error(`Invalid JSON in ${configPath}.`, { cause: error });
    }

    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      throw new Error(`Expected a JSON object in ${configPath}.`);
    }

    if (!("commit-message" in config)) {
      return DEFAULT_COMMIT_MESSAGE;
    }

    const message = config["commit-message"];
    if (typeof message !== "string" || message.trim().length === 0 || message.includes("\0")) {
      throw new Error(`"commit-message" in ${configPath} must be a non-blank string without null characters.`);
    }

    return message;
  }

  public create(folder: string | undefined, name: string) {
    const templateContent = readOrCreateFile(path.join(this.location, TEMPLATE_FILE), DEFAULT_TEMPLATE);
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
