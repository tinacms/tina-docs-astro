import { type DragEvent, useEffect, useRef, useState } from 'react';

/** One stored entry. Fields are optional because existing content may omit them. */
export type FileItem = {
  id?: string | null;
  name?: string | null;
  type?: string | null;
  parentId?: string | null;
};

export type DropPosition = 'before' | 'after' | 'inside';

/** `index` is the entry's position in the stored list; entries without an `id` are addressed by it. */
export type TreeNode = {
  item: FileItem;
  index: number;
  children: TreeNode[];
  level: number;
  /** Has a `parentId` that names no (reachable) entry, so it is shown at the root. */
  orphan: boolean;
};

export type DragState = {
  draggedIndex: number | null;
  overIndex: number | null;
  position: DropPosition | null;
};

export const DRAG_STATE_RESET: DragState = {
  draggedIndex: null,
  overIndex: null,
  position: null,
};

export type TreeActions = {
  editingIndex: number | null;
  setEditingIndex: (index: number | null) => void;
  dragState: DragState;
  setDragState: (state: DragState) => void;
  expanded: ReadonlySet<string>;
  toggleFolder: (id: string) => void;
  canDrop: (
    draggedIndex: number,
    targetIndex: number,
    position: DropPosition
  ) => boolean;
  onRename: (index: number, name: string) => void;
  onDelete: (index: number) => void;
  onAdd: (parentId: string, type: 'file' | 'folder') => void;
  onMove: (
    draggedIndex: number,
    targetIndex: number,
    position: DropPosition
  ) => void;
};

const INDENT_PX = 20;
const BASE_PADDING_PX = 8;

function Icon({ d, className }: { d: string; className: string }) {
  return (
    <svg
      xmlns='http://www.w3.org/2000/svg'
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth={1.5}
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden='true'
      className={className}
    >
      <path d={d} />
    </svg>
  );
}

const PATHS = {
  folder:
    'M2.25 12.75V12A2.25 2.25 0 0 1 4.5 9.75h15A2.25 2.25 0 0 1 21.75 12v.75m-8.69-6.44-2.12-2.12a1.5 1.5 0 0 0-1.061-.44H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9a2.25 2.25 0 0 0-2.25-2.25h-5.379a1.5 1.5 0 0 1-1.06-.44Z',
  document:
    'M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z',
  chevronRight: 'm8.25 4.5 7.5 7.5-7.5 7.5',
  chevronDown: 'm19.5 8.25-7.5 7.5-7.5-7.5',
  trash:
    'm14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0',
} as const;

export const FolderIcon = ({ className }: { className: string }) => (
  <Icon d={PATHS.folder} className={className} />
);
export const DocumentIcon = ({ className }: { className: string }) => (
  <Icon d={PATHS.document} className={className} />
);

/** Inline rename box. Enter saves, Escape cancels; the `done` ref stops the blur that follows either from saving twice. */
function RenameInput({
  initial,
  label,
  onSave,
  onCancel,
  onKeyDone,
}: {
  initial: string;
  label: string;
  onSave: (name: string) => void;
  onCancel: () => void;
  /** Enter or Escape ended the rename (not a blur), so focus should come back. */
  onKeyDone: () => void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save) onSave(value.trim());
    else onCancel();
  };

  return (
    <input
      ref={ref}
      type='text'
      value={value}
      aria-label={label}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          // Without this, Enter would also "click" the entry button that
          // takes focus when this input unmounts, and reopen the rename.
          e.preventDefault();
          onKeyDone();
        }
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      }}
      className='w-full min-w-[10rem] rounded border border-blue-300 px-1 py-0.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500'
    />
  );
}

function dropPositionFor(e: DragEvent, isFolder: boolean): DropPosition {
  const rect = e.currentTarget.getBoundingClientRect();
  const y = (e.clientY - rect.top) / rect.height;
  if (isFolder) {
    if (y < 0.25) return 'before';
    if (y > 0.75) return 'after';
    return 'inside';
  }
  return y < 0.5 ? 'before' : 'after';
}

const DROP_CLASS: Record<DropPosition, string> = {
  before: 'border-t-2 border-blue-500',
  after: 'border-b-2 border-blue-500',
  inside: 'border border-blue-300 bg-blue-50',
};

const ACTION_BUTTON =
  'rounded p-1 text-xs hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';

export function FileTreeItem({
  node,
  actions,
}: {
  node: TreeNode;
  actions: TreeActions;
}) {
  const { item, index } = node;
  const { dragState } = actions;
  const id = item.id || null;
  const name = item.name ?? '';
  const isFolder = item.type === 'folder';
  const isExpanded = id !== null && actions.expanded.has(id);
  const isEditing = actions.editingIndex === index;
  const isDragging = dragState.draggedIndex === index;
  const isDragOver = dragState.overIndex === index && dragState.position;
  const label = name || '(unnamed)';
  // After a keyboard rename the input unmounts; put focus on the entry again.
  const nameButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!isEditing && refocus.current) {
      refocus.current = false;
      nameButton.current?.focus();
    }
  }, [isEditing]);

  const handleDragOver = (e: DragEvent) => {
    if (dragState.draggedIndex === null) return;
    const position = dropPositionFor(e, isFolder && id !== null);
    // No preventDefault: the browser shows a "not allowed" cursor and skips the drop.
    if (!actions.canDrop(dragState.draggedIndex, index, position)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragState.overIndex !== index || dragState.position !== position) {
      actions.setDragState({ ...dragState, overIndex: index, position });
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    if (dragState.draggedIndex !== null && dragState.position) {
      actions.onMove(dragState.draggedIndex, index, dragState.position);
    }
    actions.setDragState(DRAG_STATE_RESET);
  };

  return (
    <div>
      <div
        className={[
          'group relative flex w-fit min-w-full items-center gap-2 rounded px-2 py-1 text-sm hover:bg-gray-50',
          !isEditing && 'cursor-grab active:cursor-grabbing',
          isDragging && 'opacity-50',
          isDragOver && dragState.position && DROP_CLASS[dragState.position],
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ paddingLeft: node.level * INDENT_PX + BASE_PADDING_PX }}
        draggable={!isEditing}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/plain', String(index));
          e.dataTransfer.effectAllowed = 'move';
          actions.setDragState({ ...DRAG_STATE_RESET, draggedIndex: index });
        }}
        onDragEnd={() => actions.setDragState(DRAG_STATE_RESET)}
        onDragOver={handleDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            actions.setDragState({
              ...dragState,
              overIndex: null,
              position: null,
            });
          }
        }}
        onDrop={handleDrop}
      >
        {isFolder && id !== null && node.children.length > 0 ? (
          <button
            type='button'
            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${label}`}
            aria-expanded={isExpanded}
            onClick={() => actions.toggleFolder(id)}
            className='flex-shrink-0 rounded p-0.5 hover:bg-gray-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500'
          >
            <Icon
              d={isExpanded ? PATHS.chevronDown : PATHS.chevronRight}
              className='h-3 w-3 text-gray-600'
            />
          </button>
        ) : (
          <div className='w-4 flex-shrink-0' />
        )}

        <div className='flex-shrink-0'>
          {isFolder ? (
            <FolderIcon className='h-4 w-4 text-blue-500' />
          ) : (
            <DocumentIcon className='h-4 w-4 text-gray-500' />
          )}
        </div>

        <div className='flex min-w-0 flex-1 items-center gap-2'>
          {isEditing ? (
            <RenameInput
              initial={name}
              label={`Rename ${label}`}
              onSave={(next) => actions.onRename(index, next)}
              onCancel={() => actions.setEditingIndex(null)}
              onKeyDone={() => {
                refocus.current = true;
              }}
            />
          ) : (
            <button
              ref={nameButton}
              type='button'
              aria-label={`Rename ${label}`}
              title={label}
              // At most 16rem, and no wider than the room left of the row's buttons
              style={{
                maxWidth: `clamp(4.5rem, calc(100cqw - ${node.level * INDENT_PX + BASE_PADDING_PX}px - 13rem), 16rem)`,
              }}
              onClick={() => actions.setEditingIndex(index)}
              className={`min-w-[4.5rem] cursor-pointer truncate rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isFolder ? 'font-medium' : ''}`}
            >
              {label}
            </button>
          )}
          {node.orphan && (
            <span className='flex-shrink-0 rounded bg-amber-100 px-1 text-xs text-amber-800'>
              missing parent
            </span>
          )}
        </div>

        <div className='flex flex-shrink-0 items-center gap-1'>
          {isFolder && id !== null && (
            <>
              <button
                type='button'
                aria-label={`Add file to ${label}`}
                onClick={() => actions.onAdd(id, 'file')}
                className={`${ACTION_BUTTON} text-green-700`}
              >
                + File
              </button>
              <button
                type='button'
                aria-label={`Add folder to ${label}`}
                onClick={() => actions.onAdd(id, 'folder')}
                className={`${ACTION_BUTTON} text-blue-700`}
              >
                + Folder
              </button>
            </>
          )}
          <button
            type='button'
            aria-label={`Delete ${label}`}
            onClick={() => actions.onDelete(index)}
            className='rounded p-1 hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500'
          >
            <Icon d={PATHS.trash} className='h-3 w-3 text-red-600' />
          </button>
        </div>
      </div>

      {isFolder &&
        isExpanded &&
        node.children.map((child) => (
          <FileTreeItem key={child.index} node={child} actions={actions} />
        ))}
    </div>
  );
}
