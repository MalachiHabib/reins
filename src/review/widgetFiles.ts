import { readFileSync, type Stats, unwatchFile, watchFile } from 'node:fs';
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

export class WidgetFiles {
  private readonly lastGood = new Map<string, ReviewWidget[]>();

  private readonly paths: string[];
  private readonly unwatch: (() => void)[] = [];
  private onChange: (() => void) | undefined;

  constructor(
    paths: string[],
    private readonly inline: ReviewWidget[] = [],
  ) {
    this.paths = [...new Set(paths.map((path) => resolve(path)))];
  }

  static forLaunch(
    { widgets = [], widgetFiles = [], clearComments }: ReviewOptions,
    previous?: WidgetFiles,
  ): WidgetFiles {
    const isKept = widgets.length === 0 && widgetFiles.length === 0 && !clearComments;
    return isKept && previous ? previous.copy() : new WidgetFiles(widgetFiles, widgets);
  }

  isAttached(path: string): boolean {
    return this.read().some(({ file }) => file?.path === path);
  }

  attach(paths: string[]): void {
    loadWidgetFiles(paths);
    for (const path of paths.map((relative) => resolve(relative))) {
      if (this.paths.includes(path)) {
        continue;
      }
      this.paths.push(path);
      if (this.onChange) {
        this.watchPath(path, this.onChange);
      }
    }
    this.onChange?.();
  }

  read(): ReviewWidget[] {
    const fromFiles = this.paths.flatMap((path) => {
      try {
        const widgets = loadWidgetFiles([path]);
        this.lastGood.set(path, widgets);
        return widgets;
      } catch (error) {
        console.warn(
          `Widget file not reloaded: ${error instanceof Error ? error.message : String(error)}`,
        );
        return this.lastGood.get(path) ?? [];
      }
    });
    return [...this.inline, ...fromFiles];
  }

  watch(onChange: () => void): () => void {
    this.onChange = onChange;
    for (const path of this.paths) {
      this.watchPath(path, onChange);
    }
    return () => {
      this.onChange = undefined;
      for (const stop of this.unwatch.splice(0)) {
        stop();
      }
    };
  }

  private copy(): WidgetFiles {
    const copy = new WidgetFiles(this.paths, this.inline);
    for (const [path, widgets] of this.lastGood) {
      copy.lastGood.set(path, widgets);
    }
    return copy;
  }

  private watchPath(path: string, onChange: () => void): void {
    const listener = (current: Stats, previous: Stats) => {
      if (current.mtimeMs !== previous.mtimeMs) {
        onChange();
      }
    };
    watchFile(path, { interval: 500 }, listener);
    this.unwatch.push(() => unwatchFile(path, listener));
  }
}
