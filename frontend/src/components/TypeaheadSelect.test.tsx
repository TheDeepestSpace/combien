import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TypeaheadSelect } from './TypeaheadSelect';

describe('TypeaheadSelect', () => {
  it('filters options as user types and selects top match on Tab', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <TypeaheadSelect
        ariaLabel="Category"
        options={[
          { id: 1, label: 'Books' },
          { id: 8, label: 'Groceries' },
          { id: 24, label: 'Restaurants' },
        ]}
        value={1}
        onChange={onChange}
      />,
    );

    const input = screen.getByRole('combobox', { name: 'Category' });
    await user.click(input);
    await user.clear(input);
    await user.type(input, 'groc');
    await user.tab();

    expect(onChange).toHaveBeenCalledWith(8);
  });
});
