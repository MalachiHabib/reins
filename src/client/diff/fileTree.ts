import type { DiffFile } from '@/types/diff';

export type TreeNode = { name: string; path: string; children: TreeNode[]; file?: DiffFile };

export function buildFileTree(files: DiffFile[]): TreeNode[] {
  const root: TreeNode[] = [];
  files.forEach((file) => {
    const segments = file.path.split('/');
    const folderNames = segments.slice(0, -1);
    const name = segments.at(-1) || file.path;
    const siblings = folderNames.reduce(
      (nodes, folderName, index) =>
        findOrAddFolder(nodes, folderName, folderNames.slice(0, index + 1).join('/')).children,
      root,
    );
    siblings.push({ name, path: file.path, children: [], file });
  });
  return joinFolders(root);
}

export function foldersIn(nodes: TreeNode[]): string[] {
  return nodes
    .filter((node) => node.file === undefined)
    .flatMap((folder) => [folder.path, ...foldersIn(folder.children)]);
}

export function filterFileTree(nodes: TreeNode[], filter: string): TreeNode[] {
  const wanted = filter.trim().toLowerCase();
  return nodes
    .map((node) => ({ ...node, children: filterFileTree(node.children, wanted) }))
    .filter((node) => {
      if (node.file === undefined) {
        return node.children.length > 0;
      }
      return node.path.toLowerCase().includes(wanted);
    });
}

function findOrAddFolder(nodes: TreeNode[], name: string, path: string): TreeNode {
  const existing = nodes.find((node) => node.file === undefined && node.name === name);
  if (existing !== undefined) {
    return existing;
  }

  const folder: TreeNode = { name, path, children: [] };
  nodes.push(folder);
  return folder;
}

function joinFolders(nodes: TreeNode[]): TreeNode[] {
  return nodes.map((node) => joinOnlyChild({ ...node, children: joinFolders(node.children) }));
}

function joinOnlyChild(folder: TreeNode): TreeNode {
  const child = folder.children[0];
  if (child === undefined || child.file !== undefined || folder.children.length > 1) {
    return folder;
  }
  return { ...child, name: `${folder.name}/${child.name}` };
}
