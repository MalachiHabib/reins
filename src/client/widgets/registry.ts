import { createElement, lazy, Suspense, type ComponentType } from 'react';

import type { DiffFile } from '@/types/diff';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';

import { MarkdownWidget } from '@/client/widgets/MarkdownWidget';
import { MermaidWidget } from '@/client/widgets/MermaidWidget';
import { TestRunWidget } from '@/client/widgets/TestRunWidget';

export type WidgetProps = {
  source: string;
  files: DiffFile[];
  onOpenFile: (path: string) => void;
  onComment?: (line: number, body: string) => Promise<void>;
  syntaxTheme?: AppearanceSettings['syntaxTheme'];
};

const LikeC4Widget = lazy(() => import('@/client/widgets/LikeC4Widget'));

function LazyLikeC4Widget(props: WidgetProps) {
  return createElement(
    Suspense,
    {
      fallback: createElement(
        'div',
        { className: 'p-4 text-sm text-github-text-secondary' },
        'Loading LikeC4…',
      ),
    },
    createElement(LikeC4Widget, props),
  );
}

const widgets: Record<string, ComponentType<WidgetProps>> = {
  mermaid: MermaidWidget,
  likec4: LazyLikeC4Widget,
  markdown: MarkdownWidget,
  junit: TestRunWidget,
};

export function getWidgetComponent(type: string): ComponentType<WidgetProps> | undefined {
  return widgets[type];
}
