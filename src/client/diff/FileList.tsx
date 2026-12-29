import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileDiff,
  FilePen,
  FilePlus,
  FileX,
  Folder,
  FolderOpen,
  MessageSquare,
  Search,
} from 'lucide-react';
import {
  type ChangeEvent,
  type CSSProperties,
  type JSX,
  memo,
  type MouseEvent,
  useMemo,
  useRef,
  useState,
} from 'react';

import { buildFileTree, filterFileTree, foldersIn, type TreeNode } from '@/client/diff/fileTree';
import { isSafariBrowser } from '@/client/shared/browser';
import { Checkbox } from '@/client/shared/Checkbox';
import type { CommentThread } from '@/client/types';
import type { DiffFile } from '@/types/diff';

type FileListProps = {
  files: DiffFile[];
  onScrollToFile: (path: string) => void;
  comments: CommentThread[];
  reviewedFiles: Set<string>;
  onToggleReviewed: (path: string) => void;
  onToggleFolderReviewed: (path: string, reviewed: boolean) => void;
  selectedFileIndex: number | null;
};

const ROW_PADDING_LEFT_PX = 16;
const INDENT_STEP_PX = 24;
const TOP_FOLDER_Z_INDEX = 1000;
const TREE_STYLE = { '--dir-row-height': 'calc(var(--spacing, 0.25rem) * 9)' } as CSSProperties;

const FILE_ICONS = {
  added: <FilePlus size={16} className="text-diff-addition-text" />,
  deleted: <FileX size={16} className="text-github-danger" />,
  renamed: <FilePen size={16} className="text-github-warning" />,
  modified: <FileDiff size={16} className="text-github-text-secondary" />,
};

export const FileList = memo(function FileList({
  files,
  onScrollToFile,
  comments,
  reviewedFiles,
  onToggleReviewed,
  onToggleFolderReviewed,
  selectedFileIndex,
}: FileListProps) {
  const fileTree = useMemo(() => buildFileTree(files), [files]);
  const folders = useMemo(() => foldersIn(fileTree), [fileTree]);
  const [hasStickyFolders] = useState(() => !isSafariBrowser(navigator.userAgent));
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [expandedDirs, setExpandedDirs] = useState(() => new Set(folders));
  const [filterText, setFilterText] = useState('');
  const visibleTree = useMemo(() => filterFileTree(fileTree, filterText), [fileTree, filterText]);

  const additions = sum(files.map((file) => file.additions));
  const deletions = sum(files.map((file) => file.deletions));
  const isAllExpanded = expandedDirs.size === folders.length && folders.length > 0;
  const ToggleAllIcon = isAllExpanded ? ChevronsDownUp : ChevronsUpDown;
  const toggleAllTitle = isAllExpanded ? 'Collapse all' : 'Expand all';

  function toggleDirectory(path: string): void {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  function handleToggleAll(): void {
    if (isAllExpanded) {
      setExpandedDirs(new Set());
    } else {
      setExpandedDirs(new Set(folders));
    }
  }

  function handleFilterChange(event: ChangeEvent<HTMLInputElement>): void {
    setFilterText(event.target.value);
  }

  function scrollBackToFolder(row: HTMLElement): boolean {
    const container = scrollContainerRef.current;
    if (!hasStickyFolders || !container) {
      return false;
    }

    const rowRect = row.getBoundingClientRect();
    const stuckAt = Number.parseFloat(getComputedStyle(row).top || '0');
    if (rowRect.top - container.getBoundingClientRect().top > stuckAt + 1) {
      return false;
    }

    const target = firstRowUnder(row);
    const depth = Number.parseInt(target.dataset.depth || '0', 10);
    const top = Math.max(0, target.offsetTop - rowRect.height * depth);
    if (Math.abs(container.scrollTop - top) <= 1) {
      return false;
    }
    container.scrollTo({ top });
    return true;
  }

  function handleDirectoryClick(event: MouseEvent<HTMLElement>, path: string): void {
    const hasScrolled = scrollBackToFolder(event.currentTarget);
    if (hasScrolled) {
      return;
    }
    toggleDirectory(path);
  }

  function renderFolder(folder: TreeNode, depth: number): JSX.Element {
    const { name, path } = folder;
    const isExpanded = expandedDirs.has(path);
    const isReviewed = files
      .filter((file) => file.path.startsWith(`${path}/`))
      .every((file) => reviewedFiles.has(file.path));

    const Chevron = isExpanded ? ChevronDown : ChevronRight;
    const FolderIcon = isExpanded ? FolderOpen : Folder;
    const checkboxTitle = isReviewed
      ? 'Mark all files as not reviewed'
      : 'Mark all files as reviewed';
    const stickyClass = hasStickyFolders ? 'sticky ' : '';
    const stickyStyle = hasStickyFolders && {
      top: `calc(${depth} * var(--dir-row-height))`,
      zIndex: TOP_FOLDER_Z_INDEX - depth,
    };

    return (
      <div key={path} data-dir-container={path}>
        <div
          className={`${stickyClass}group flex h-9 items-center gap-2 bg-github-bg-secondary px-4 hover:bg-github-bg-tertiary cursor-pointer ${fadedClass(isReviewed)}`}
          data-dir-header="true"
          data-tree-row="true"
          data-depth={depth}
          style={{ paddingLeft: indent(depth), ...stickyStyle }}
          onClick={(event) => handleDirectoryClick(event, path)}
        >
          <Chevron size={16} />
          <span className="flex items-center group-hover:hidden">
            <FolderIcon size={16} className="text-github-text-secondary" />
          </span>
          <span className="hidden items-center pl-[2px] group-hover:flex">
            <Checkbox
              checked={isReviewed}
              onChange={() => onToggleFolderReviewed(path, !isReviewed)}
              title={checkboxTitle}
              className="z-10"
            />
          </span>
          <span className={`${reviewedName(isReviewed)} font-medium`} title={name}>
            {name}
          </span>
        </div>
        {isExpanded && folder.children.map((child) => renderTreeNode(child, depth + 1))}
      </div>
    );
  }

  function renderFile(file: DiffFile, name: string, depth: number): JSX.Element {
    const commentCount = comments.filter((comment) => comment.file === file.path).length;
    const isReviewed = reviewedFiles.has(file.path);
    const isSelected = selectedFileIndex !== null && files[selectedFileIndex] === file;
    const selectedClass = isSelected ? 'bg-github-bg-tertiary' : '';
    const checkboxTitle = isReviewed ? 'Mark as not reviewed' : 'Mark as reviewed';

    return (
      <div
        key={`file:${file.path}`}
        className={`flex items-center gap-2 px-4 py-2 hover:bg-github-bg-tertiary cursor-pointer transition-colors ${fadedClass(isReviewed)} ${selectedClass}`}
        data-file-row="true"
        data-tree-row="true"
        data-depth={depth}
        style={{ paddingLeft: indent(depth) }}
        onClick={() => onScrollToFile(file.path)}
      >
        <Checkbox
          checked={isReviewed}
          onChange={() => onToggleReviewed(file.path)}
          title={checkboxTitle}
          className="z-10"
        />
        {FILE_ICONS[file.status]}
        <span className={reviewedName(isReviewed)} title={file.path}>
          {name}
        </span>
        {commentCount > 0 && (
          <span className="text-github-warning text-sm font-medium ml-auto flex items-center gap-1">
            <MessageSquare size={14} />
            {commentCount}
          </span>
        )}
      </div>
    );
  }

  function renderTreeNode(node: TreeNode, depth: number): JSX.Element {
    if (node.file === undefined) {
      return renderFolder(node, depth);
    }
    return renderFile(node.file, node.name, depth);
  }

  return (
    <div className="h-full flex flex-col">
      <div className="px-4 py-3 border-b border-github-border bg-github-bg-tertiary">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-github-text-primary m-0">
            Files changed ({files.length})
          </h3>
          <div className="ml-auto flex items-center gap-2">
            <span
              className="inline-flex gap-1 text-right text-xs font-medium whitespace-nowrap"
              title="Total additions and deletions"
              aria-label={`${additions} additions and ${deletions} deletions`}
            >
              <span className="text-diff-addition-text">+{additions}</span>
              <span className="text-github-danger">-{deletions}</span>
            </span>
            <button
              onClick={handleToggleAll}
              className="p-1 hover:bg-github-bg-primary rounded transition-colors"
              title={toggleAllTitle}
            >
              <ToggleAllIcon size={16} className="text-github-text-secondary" />
            </button>
          </div>
        </div>
        <div className="relative">
          <Search
            size={16}
            className="absolute left-3 top-1/2 transform -translate-y-1/2 text-github-text-muted"
          />
          <input
            type="text"
            placeholder="Filter files..."
            value={filterText}
            onChange={handleFilterChange}
            className="w-full pl-9 pr-3 py-2 text-sm bg-github-bg-primary border border-github-border rounded-md focus:outline-none focus:border-github-accent text-github-text-primary placeholder-github-text-muted"
          />
        </div>
      </div>

      <div
        className="flex-1 overflow-y-auto relative z-0"
        style={TREE_STYLE}
        ref={scrollContainerRef}
      >
        {visibleTree.map((node) => renderTreeNode(node, 0))}
      </div>
    </div>
  );
});

function firstRowUnder(folderRow: HTMLElement): HTMLElement {
  const container = folderRow.parentElement;
  if (container === null) {
    return folderRow;
  }
  const firstRow = container.querySelector<HTMLElement>(
    '[data-tree-row="true"]:not([data-dir-header="true"])',
  );
  if (firstRow === null) {
    return folderRow;
  }
  return firstRow;
}

function indent(depth: number): string {
  return `${depth * INDENT_STEP_PX + ROW_PADDING_LEFT_PX}px`;
}

function fadedClass(isReviewed: boolean): string {
  if (isReviewed) {
    return 'opacity-70';
  }
  return '';
}

function reviewedName(isReviewed: boolean): string {
  const nameClass =
    'text-sm text-github-text-primary flex-1 overflow-hidden text-ellipsis whitespace-nowrap';
  if (isReviewed) {
    return `${nameClass} line-through text-github-text-muted`;
  }
  return nameClass;
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}
