import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CodeViewTabs } from '@/client/diff/CodeViewTabs';

describe('CodeViewTabs', () => {
  it('switches to File', () => {
    const onChange = vi.fn();
    render(<CodeViewTabs view="diff" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'File' }));
    expect(onChange).toHaveBeenCalledWith('file');
  });
});
