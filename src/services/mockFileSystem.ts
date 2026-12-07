export type FileLanguage = "tsx" | "ts" | "css" | "md" | "json";

export interface FileNode {
  id: string;
  name: string;
  path: string;
  type: "folder" | "file";
  language?: FileLanguage;
  content?: string;
  children?: FileNode[];
}

export function detectFileLanguage(path: string): FileLanguage | undefined {
  const lower = path.toLowerCase();
  if (lower.endsWith(".tsx") || lower.endsWith(".jsx")) return "tsx";
  if (lower.endsWith(".ts") || lower.endsWith(".js")) return "ts";
  if (lower.endsWith(".css")) return "css";
  if (lower.endsWith(".md")) return "md";
  if (lower.endsWith(".json")) return "json";
  return undefined;
}

function sortNodes(nodes: FileNode[]): FileNode[] {
  return nodes
    .map((node) =>
      node.type === "folder" && node.children
        ? { ...node, children: sortNodes(node.children) }
        : node
    )
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

/** Construit l'arborescence hiérarchique à partir des chemins plats de GitHub. */
export function buildFileTreeFromPaths(paths: string[]): FileNode[] {
  const root: FileNode[] = [];
  const folders = new Map<string, FileNode>();

  for (const fullPath of paths) {
    const parts = fullPath.split("/").filter(Boolean);
    if (parts.length === 0) continue;

    let currentLevel = root;
    let currentPath = "";

    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      currentPath = currentPath ? `${currentPath}/${name}` : name;
      const isFile = i === parts.length - 1;

      if (isFile) {
        currentLevel.push({
          id: `file:${currentPath}`,
          name,
          path: currentPath,
          type: "file",
          language: detectFileLanguage(currentPath),
        });
      } else {
        let folder = folders.get(currentPath);
        if (!folder) {
          folder = {
            id: `folder:${currentPath}`,
            name,
            path: currentPath,
            type: "folder",
            children: [],
          };
          folders.set(currentPath, folder);
          currentLevel.push(folder);
        }
        currentLevel = folder.children!;
      }
    }
  }

  return sortNodes(root);
}

export function findFileById(nodes: FileNode[], id: string): FileNode | null {
  for (const node of nodes) {
    if (node.id === id && node.type === "file") {
      return node;
    }
    if (node.children) {
      const found = findFileById(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function updateFileContent(
  nodes: FileNode[],
  id: string,
  newContent: string
): FileNode[] {
  return nodes.map((node) => {
    if (node.id === id && node.type === "file") {
      return { ...node, content: newContent };
    }
    if (node.children) {
      return {
        ...node,
        children: updateFileContent(node.children, id, newContent),
      };
    }
    return node;
  });
}

/**
 * Sélection intelligente de bloc `{ ... }` autour du curseur.
 * Si un bloc est déjà sélectionné, étend la sélection au bloc parent englobant.
 */
export function findSmartBlockRange(
  text: string,
  cursorOffset: number,
  currentSelection?: { from: number; to: number }
): { from: number; to: number } {
  const pairs: Array<{ from: number; to: number }> = [];
  const stack: number[] = [];

  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") {
      stack.push(i);
    } else if (text[i] === "}" && stack.length > 0) {
      const openIndex = stack.pop()!;
      pairs.push({ from: openIndex, to: i + 1 });
    }
  }

  const enclosing = pairs
    .filter((p) => p.from <= cursorOffset && cursorOffset <= p.to)
    .sort((a, b) => a.to - a.from - (b.to - b.from));

  if (enclosing.length > 0) {
    if (currentSelection && currentSelection.from !== currentSelection.to) {
      const larger = enclosing.find(
        (p) => p.from < currentSelection.from || p.to > currentSelection.to
      );
      if (larger) return larger;
    }
    return enclosing[0];
  }

  if (pairs.length > 0) {
    return pairs.sort((a, b) => a.from - b.from)[0];
  }

  return { from: 0, to: text.length };
}

/** Liste à plat de tous les fichiers de l'arborescence. */
export function listFiles(nodes: FileNode[]): FileNode[] {
  return nodes.flatMap((node) =>
    node.type === "file" ? [node] : listFiles(node.children ?? [])
  );
}
