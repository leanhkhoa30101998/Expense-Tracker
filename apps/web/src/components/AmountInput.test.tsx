// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { AmountInput, groupAmountInput } from './AmountInput';

afterEach(cleanup);
function Input() {
  const [value, setValue] = useState('');
  return <AmountInput aria-label="amount" value={value} onValueChange={setValue} />;
}
it('groups consecutive keystrokes without losing bigint precision and preserves caret in a middle edit', async () => {
  render(<Input />);
  const user = userEvent.setup();
  const input = screen.getByRole<HTMLInputElement>('textbox');
  await user.type(input, '9007199254740993');
  expect(input.value).toBe('9.007.199.254.740.993');
  await user.clear(input);
  await user.type(input, '123456');
  input.setSelectionRange(1, 1);
  await user.keyboard('9');
  expect(input.value).toBe('1.923.456');
  expect(input.selectionStart).toBe(3);
  await user.keyboard('{Backspace}');
  expect(input.value).toBe('123.456');
});
it('keeps invalid pasted decimal, foreign currency and negative text visible rather than changing its meaning', () => {
  render(<Input />);
  const input = screen.getByRole<HTMLInputElement>('textbox');
  for (const value of ['1,5', '1.5', '-500', '500 USD', '1.00.000']) {
    fireEvent.change(input, { target: { value } });
    expect(input.value).toBe(value);
    expect(groupAmountInput(value)).toBe(value);
  }
  fireEvent.change(input, { target: { value: '1000000' } });
  expect(input.value).toBe('1.000.000');
});
