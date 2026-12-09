import { forwardRef, useLayoutEffect, useRef, type InputHTMLAttributes } from 'react';

/** Only plain digits or correctly grouped VND are normalized. Invalid text stays visible for validation. */
export function groupAmountInput(value: string, signed = false) {
  if (!(signed ? /^-?(?:\d+|\d{1,3}(?:\.\d{3})*)$/ : /^(?:\d+|\d{1,3}(?:\.\d{3})*)$/).test(value))
    return value;
  const digits = value.replaceAll('.', '');
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
export const AmountInput = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
    signed?: boolean;
    value: string;
    onValueChange: (value: string) => void;
  }
>(function AmountInput({ value, onValueChange, signed = false, ...props }, ref) {
  const element = useRef<HTMLInputElement | null>(null),
    position = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (position.current !== null) {
      element.current?.setSelectionRange(position.current, position.current);
      position.current = null;
    }
  }, [value]);
  return (
    <div className="edit-amount-field">
      <input
        {...props}
        ref={(node) => {
          element.current = node;
          if (typeof ref === 'function') ref(node);
          else if (ref) ref.current = node;
        }}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(event) => {
          const input = event.nativeEvent as InputEvent;
          const editingDigits =
            (input.inputType === 'insertText' && /^\d+$/.test(input.data ?? '')) ||
            (input.inputType ?? '').startsWith('delete');
          const next =
            editingDigits &&
            (signed ? /^-?(?:\d+|\d{1,3}(?:\.\d{3})*)$/ : /^(?:\d+|\d{1,3}(?:\.\d{3})*)$/).test(
              value,
            ) &&
            (signed ? /^-?[\d.]*$/ : /^[\d.]*$/).test(event.target.value)
              ? event.target.value.replaceAll('.', '')
              : event.target.value;
          const grouped = groupAmountInput(next, signed);
          if (grouped !== event.target.value && /^-?[\d.]+$/.test(grouped)) {
            const digits = event.target.value
              .slice(0, event.target.selectionStart ?? 0)
              .replaceAll('.', '').length;
            let seen = 0,
              index = 0;
            while (index < grouped.length && seen < digits) {
              if (grouped[index] !== '.') seen++;
              index++;
            }
            position.current = index;
          }
          onValueChange(grouped);
        }}
      />
      <span aria-hidden="true">₫</span>
    </div>
  );
});
