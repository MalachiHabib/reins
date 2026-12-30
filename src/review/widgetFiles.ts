import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import type { ReviewWidget } from '@/types/diff';
import type { ReviewOptions } from '@/types/reviews';
import { parseWidgetFile } from '@/utils/widgets';

function unreadableReason(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'unreadable';
  }
  return 'code' in error && error.code === 'ENOENT' ? 'file not found' : error.message;
}

export function loadWidgetFiles(paths: string[]): ReviewWidget[] {
  return paths.flatMap((path) => {
    try {
      return parseWidgetFile(resolve(path), readFileSync(path, 'utf8'));
    } catch (error) {
      throw new Error(`${path}: ${unreadableReason(error)}`, { cause: error });
    }
  });
}

type AttachedWidgets = Pick<ReviewOptions, 'widgets' | 'widgetFiles'>;

export class WidgetFiles {
  private readonly lastGood = new Map<string, ReviewWidget[]>();

  constructor(private readonly attached: () => AttachedWidgets) {}

  read(): ReviewWidget[] {
    const { widgets = [], widgetFiles = [] } = this.attached();
    return [...widgets, ...widgetFiles.flatMap((path) => this.readFile(path))];
  }

  isAttached(path: string): boolean {
    return this.read().some(({ file }) => file?.path === path);
  }

  diagrams(): { path: string; source: string }[] {
    return this.read()
      .filter((widget) => widget.type === 'likec4' && widget.file)
      .map((widget) => ({ path: widget.file?.path ?? '', source: widget.source }));
  }

  stamp(): string {
    const { widgetFiles = [] } = this.attached();
    return widgetFiles
      .map((path) => `${path}:${statSync(path, { throwIfNoEntry: false })?.mtimeMs}`)
      .join('\n');
  }

  private readFile(path: string): ReviewWidget[] {
    try {
      const widgets = loadWidgetFiles([path]);
      this.lastGood.set(path, widgets);
      return widgets;
    } catch {
      return this.lastGood.get(path) ?? [];
    }
  }
}
