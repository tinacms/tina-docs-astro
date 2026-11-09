import { useState } from 'react';
import { wrapFieldsWithMeta } from 'tinacms';
import {
  DocumentIcon,
  DRAG_STATE_RESET,
  type DragState,
  type FileItem,
  FileTreeItem,
  FolderIcon,
  type TreeActions,
  type TreeNode,
} from './file-structure.item';

/**
 * Builds the display tree from the stored flat list. `parentId` of `''`, null or
 * undefined means root. An entry whose parent does not exist (or that sits in a
 * parent cycle) is shown at the root and marked `orphan`. First entry wins on
 * duplicate ids.
 */
function buildTree(items: FileItem[]): TreeNode[] {
  const indexById = new Map<string, number>();
  items.forEach((item, i) => {
    if (item.id && !indexById.has(item.id)) indexById.set(item.id, i);
  });

  const childIndexes = new Map<number, number[]>();
  const rootIndexes: number[] = [];
  const orphanIndexes = new Set<number>();
  items.forEach((item, i) => {
    const parentIndex = item.parentId
      ? indexById.get(item.parentId)
      : undefined;
    if (!item.parentId) rootIndexes.push(i);
    else if (parentIndex === undefined || parentIndex === i) {
      orphanIndexes.add(i);
      rootIndexes.push(i);
    } else
      childIndexes.set(parentIndex, [
        ...(childIndexes.get(parentIndex) ?? []),
        i,
      ]);
  });

  const visited = new Set<number>();
  const visit = (i: number, level: number): TreeNode => {
    visited.add(i);
    const item = items[i] as FileItem;
    const own = item.id && indexById.get(item.id) === i;
    const children = own
      ? (childIndexes.get(i) ?? [])
          .filter((c) => !visited.has(c))
          .map((c) => visit(c, level + 1))
      : [];
    return { item, index: i, children, level, orphan: orphanIndexes.has(i) };
  };

  const tree = rootIndexes.map((i) => visit(i, 0));
  // Entries only reachable through a parent cycle never got visited: show them as orphans.
  items.forEach((_, i) => {
    if (!visited.has(i)) {
      orphanIndexes.add(i);
      tree.push(visit(i, 0));
    }
  });
  return tree;
}

/** Index of the entry named by `parentId`, or undefined when it is root or missing. */
function parentIndexOf(items: FileItem[], item: FileItem): number | undefined {
  if (!item.parentId) return undefined;
  const i = items.findIndex((x) => x.id === item.parentId);
  return i === -1 ? undefined : i;
}

/** True when `ancestorIndex` is `index` itself or one of its parents (cycle-safe). */
function isSelfOrAncestor(
  items: FileItem[],
  ancestorIndex: number,
  index: number
): boolean {
  const seen = new Set<number>();
  let current: number | undefined = index;
  while (current !== undefined && !seen.has(current)) {
    if (current === ancestorIndex) return true;
    seen.add(current);
    current = parentIndexOf(items, items[current] as FileItem);
  }
  return false;
}

/** Indexes of `index` and everything below it (cycle-safe). */
function subtreeIndexes(items: FileItem[], index: number): Set<number> {
  const result = new Set<number>([index]);
  const queue = [index];
  while (queue.length > 0) {
    const id = items[queue.shift() as number]?.id;
    if (!id) continue;
    items.forEach((item, i) => {
      if (item.parentId === id && !result.has(i)) {
        result.add(i);
        queue.push(i);
      }
    });
  }
  return result;
}

/**
 * Tree editor for the `fileStructure` list. Stores the same flat
 * `{ id, name, type, parentId }` rows the site reads; the tree is derived.
 */
const FileStructureField = wrapFieldsWithMeta(({ input }) => {
  const items: FileItem[] = Array.isArray(input.value) ? input.value : [];
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [dragState, setDragState] = useState<DragState>(DRAG_STATE_RESET);

  const expand = (id: string) => setExpanded((prev) => new Set(prev).add(id));

  const toggleFolder = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const canDrop: TreeActions['canDrop'] = (
    draggedIndex,
    targetIndex,
    position
  ) => {
    const target = items[targetIndex];
    if (!target || draggedIndex === targetIndex) return false;
    if (position === 'inside' && (target.type !== 'folder' || !target.id)) {
      return false;
    }
    // Never drop an entry into itself or its own descendants.
    return !isSelfOrAncestor(items, draggedIndex, targetIndex);
  };

  const onMove: TreeActions['onMove'] = (
    draggedIndex,
    targetIndex,
    position
  ) => {
    if (!canDrop(draggedIndex, targetIndex, position)) return;
    const dragged = items[draggedIndex];
    const target = items[targetIndex];
    if (!dragged || !target) return;

    const rest = items.filter((_, i) => i !== draggedIndex);
    const targetPos = rest.indexOf(target);
    let parentId: string | null;
    let insertAt: number;
    if (position === 'inside' && target.id) {
      parentId = target.id;
      expand(target.id);
      let lastChild = -1;
      rest.forEach((x, i) => {
        if (x.parentId === target.id) lastChild = i;
      });
      insertAt = lastChild === -1 ? targetPos + 1 : lastChild + 1;
    } else {
      // Sit beside the target: share its (existing) parent, or the root.
      const parentIndex = parentIndexOf(items, target);
      parentId =
        parentIndex === undefined ? null : (items[parentIndex]?.id ?? null);
      insertAt = position === 'before' ? targetPos : targetPos + 1;
    }
    rest.splice(insertAt, 0, { ...dragged, parentId });
    input.onChange(rest);
  };

  const onAdd: TreeActions['onAdd'] = (parentId, type) =>
    addItem(parentId, type);

  const addItem = (parentId: string | null, type: 'file' | 'folder') => {
    const item: FileItem = {
      id: crypto.randomUUID(),
      name: type === 'folder' ? 'New Folder' : 'new-file.txt',
      type,
      parentId,
    };
    input.onChange([...items, item]);
    setEditingIndex(items.length);
    if (parentId) expand(parentId);
  };

  const onRename: TreeActions['onRename'] = (index, name) => {
    setEditingIndex(null);
    if (!name || items[index]?.name === name) return;
    input.onChange(
      items.map((item, i) => (i === index ? { ...item, name } : item))
    );
  };

  const onDelete: TreeActions['onDelete'] = (index) => {
    const doomed = subtreeIndexes(items, index);
    setEditingIndex(null);
    input.onChange(items.filter((_, i) => !doomed.has(i)));
  };

  const actions: TreeActions = {
    editingIndex,
    setEditingIndex,
    dragState,
    setDragState,
    expanded,
    toggleFolder,
    canDrop,
    onRename,
    onDelete,
    onAdd,
    onMove,
  };

  const tree = buildTree(items);

  return (
    <div className='w-full min-w-0 max-w-full'>
      <div className='overflow-hidden rounded-lg border border-gray-200 bg-white'>
        <div className='flex items-center gap-2 border-b border-gray-200 bg-slate-50 px-4 py-3'>
          <button
            type='button'
            aria-label='Add folder at root'
            onClick={() => addItem(null, 'folder')}
            className='flex items-center gap-1 rounded bg-blue-500 px-2 py-1 text-xs text-white hover:bg-blue-600'
          >
            <FolderIcon className='h-3 w-3' />
            Add Folder
          </button>
          <button
            type='button'
            aria-label='Add file at root'
            onClick={() => addItem(null, 'file')}
            className='flex items-center gap-1 rounded bg-green-500 px-2 py-1 text-xs text-white hover:bg-green-600'
          >
            <DocumentIcon className='h-3 w-3' />
            Add File
          </button>
        </div>

        <div
          className='min-h-[200px] min-w-0 overflow-x-auto p-4 font-mono text-sm'
          // Lets a name's cap follow the box (`cqw`), not the window
          style={{ containerType: 'inline-size' }}
        >
          {tree.length === 0 ? (
            <div className='whitespace-normal break-words py-8 text-center text-gray-500'>
              <div className='mb-2'>No files or folders yet</div>
              <div className='text-xs'>
                Click "Add Folder" or "Add File" to get started
              </div>
            </div>
          ) : (
            tree.map((node) => (
              <FileTreeItem key={node.index} node={node} actions={actions} />
            ))
          )}
        </div>
      </div>

      <div className='mt-2 text-xs text-gray-500'>
        {items.length} item{items.length === 1 ? '' : 's'} total
      </div>
    </div>
  );
});

export default FileStructureField;
