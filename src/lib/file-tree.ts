export interface FileEntry {
  id?: string;
  name?: string;
  type?: string;
  parentId?: string;
}

export interface FileRow {
  name: string;
  isFolder: boolean;
  level: number;
}

export function fileTreeRows(entries: FileEntry[]): FileRow[] {
  const rows: FileRow[] = [];
  const seen = new Set<FileEntry>();
  const walk = (parentId: string | undefined, level: number) => {
    for (const entry of entries) {
      if ((entry.parentId || undefined) !== parentId || seen.has(entry)) {
        continue;
      }
      seen.add(entry);
      const isFolder = entry.type === 'folder';
      rows.push({ name: entry.name ?? '', isFolder, level });
      if (isFolder && entry.id) walk(entry.id, level + 1);
    }
  };
  walk(undefined, 0);
  return rows;
}
