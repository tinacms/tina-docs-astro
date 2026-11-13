export interface FileEntry {
  id?: string;
  name?: string;
  type?: string;
  parentId?: string;
}

export interface FileNode {
  name: string;
  isFolder: boolean;
  level: number;
  children: FileNode[];
}

/** Builds the tree from flat entries in their saved order. Each entry appears once, so parent cycles terminate. */
export function fileTree(entries: FileEntry[]): FileNode[] {
  const seen = new Set<FileEntry>();
  const walk = (parentId: string | undefined, level: number): FileNode[] => {
    const nodes: FileNode[] = [];
    for (const entry of entries) {
      if ((entry.parentId || undefined) !== parentId || seen.has(entry)) {
        continue;
      }
      seen.add(entry);
      const isFolder = entry.type === 'folder';
      const children = isFolder && entry.id ? walk(entry.id, level + 1) : [];
      nodes.push({ name: entry.name ?? '', isFolder, level, children });
    }
    return nodes;
  };
  return walk(undefined, 0);
}
