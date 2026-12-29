import type { DiffFile } from '@/types/diff';

export type TreeNode = { name: string; path: string; children: TreeNode[]; file?: DiffFile };

function joinOnlyChild(folder: TreeNode): TreeNode {
  const [only, ...others] = folder.children;
  if (!only || only.file || others.length > 0) return folder;
  return { ...only, name: `${folder.name}/${only.name}` };
}

const joinFolders = (nodes: TreeNode[]): TreeNode[] =>
  nodes.map((node) => joinOnlyChild({ ...node, children: joinFolders(node.children) }));

export function buildFileTree(files: DiffFile[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const file of files) {
    const folders = file.path.split('/');
    const name = folders.pop() ?? file.path;
    let siblings = root;
    for (const [i, folderName] of folders.entries()) {
      let folder = siblings.find((node) => !node.file && node.name === folderName);
      if (!folder) {
        folder = { name: folderName, path: folders.slice(0, i + 1).join('/'), children: [] };
        siblings.push(folder);
      }
      siblings = folder.children;
    }
    siblings.push({ name, path: file.path, children: [], file });
  }
  return joinFolders(root);
}

export const foldersIn = (nodes: TreeNode[]): string[] =>
  nodes.flatMap((node) => (node.file ? [] : [node.path, ...foldersIn(node.children)]));

export function filterFileTree(nodes: TreeNode[], filter: string): TreeNode[] {
  const wanted = filter.trim().toLowerCase();
  return nodes.flatMap((node) => {
    if (node.file) return node.path.toLowerCase().includes(wanted) ? [node] : [];
    const children = filterFileTree(node.children, wanted);
    return children.length > 0 ? [{ ...node, children }] : [];
  });
}
