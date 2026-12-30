import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ExpandButton } from '@/client/diff/ExpandButton';

describe('ExpandButton', () => {
  it('expands the hidden lines from a button', () => {
    render(<ExpandButton direction="both" hiddenLines={3} onExpandAll={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Expand all 3 hidden lines' })).toBeInTheDocument();
  });
});
