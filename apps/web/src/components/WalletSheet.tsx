import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import {
  createWalletSchema,
  updateWalletSchema,
  parseVnd,
  formatVnd,
  type Wallet,
  type CreateWalletInput,
} from '@expense-tracker/shared';
import { useIsMutating } from '@tanstack/react-query';
import { AmountInput } from './AmountInput';
import { CategoryIcon, walletIconNames } from './category-icons';
import { categoryPalette } from './CategorySheet';
import { ResponsiveSheet } from './layout/ResponsiveSheet';
import { Button } from './ui/button';
import { useSaveWallet, useHideWallet } from '@/features/wallets/api';
import { ApiError } from '@/lib/api-client';
import { vi } from '@/lib/i18n/vi';

function Confirmation({
  name,
  pending,
  error,
  onConfirm,
  onCancel,
}: {
  name: string;
  pending: boolean;
  error: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
  }, []);
  return (
    <div className="delete-confirmation">
      <p>{vi.hideWalletQuestion(name)}</p>
      <p className="delete-note">{vi.hideWalletDescription}</p>
      {error && (
        <p role="alert" className="mutation-error">
          {vi.hideWalletFailed}
        </p>
      )}
      <div className="confirm-actions">
        <Button type="button" variant="outline" ref={cancel} disabled={pending} onClick={onCancel}>
          {vi.cancel}
        </Button>
        <Button type="button" className="confirm-delete" disabled={pending} onClick={onConfirm}>
          {pending ? vi.hiding : vi.hideWallet}
        </Button>
      </div>
    </div>
  );
}
export function WalletSheet({
  open,
  wallet,
  hide = false,
  onClose,
  onSaved,
  returnFocusRef,
}: {
  open: boolean;
  wallet?: Wallet;
  hide?: boolean;
  onClose: () => void;
  onSaved: (removed: boolean) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
}) {
  const id = useId(),
    save = useSaveWallet(),
    deletion = useHideWallet(),
    writes = useIsMutating({ mutationKey: ['wallet-write'] });
  const [name, setName] = useState(wallet?.name ?? ''),
    [amount, setAmount] = useState(() =>
      formatVnd(BigInt(wallet?.initialBalance ?? '0')).replace(' ₫', ''),
    ),
    [icon, setIcon] = useState<string | null>(wallet ? wallet.icon : 'wallet'),
    [color, setColor] = useState<string | null>(wallet ? wallet.color : categoryPalette[0]);
  const [errors, setErrors] = useState<{ name?: string; initialBalance?: string }>({});
  const busy = useRef(false);
  async function submit() {
    if (busy.current || writes) return;
    let initialBalance: string;
    try {
      if (!/^-?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(amount)) throw new Error();
      initialBalance = parseVnd(amount).toString();
    } catch {
      setErrors({ initialBalance: vi.invalidInitialBalance });
      return;
    }
    const parsed = wallet
      ? updateWalletSchema.safeParse({ name, initialBalance, icon, color })
      : createWalletSchema.safeParse({
          name,
          initialBalance,
          icon,
          color,
          currency: 'VND',
        } satisfies CreateWalletInput);
    if (!parsed.success) {
      const next: { name?: string; initialBalance?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'initialBalance') next.initialBalance = vi.invalidInitialBalance;
        else next.name = vi.walletNameInvalid;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    busy.current = true;
    try {
      await save.mutateAsync({ ...(wallet ? { id: wallet.id } : {}), input: parsed.data });
      onSaved(false);
    } catch {
      /* Keep draft and retry. */
    } finally {
      busy.current = false;
    }
  }
  async function confirmHide() {
    if (!wallet || busy.current || writes) return;
    busy.current = true;
    try {
      await deletion.mutateAsync(wallet.id);
      onSaved(true);
    } catch {
      /* Keep confirmation for retry. */
    } finally {
      busy.current = false;
    }
  }
  const pending = save.isPending || deletion.isPending;
  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
      returnFocusRef={returnFocusRef}
      title={hide ? vi.hideWallet : wallet ? vi.editWallet : vi.addWallet}
      description={hide ? vi.hideWalletDescription : vi.walletFormDescription}
    >
      {hide && wallet ? (
        <Confirmation
          name={wallet.name}
          pending={pending}
          error={deletion.isError}
          onConfirm={() => {
            void confirmHide();
          }}
          onCancel={onClose}
        />
      ) : (
        <form
          className="transaction-edit-form wallet-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <fieldset disabled={pending}>
            <label htmlFor={`${id}-name`}>{vi.walletName}</label>
            <input
              id={`${id}-name`}
              value={name}
              maxLength={100}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? `${id}-name-error` : undefined}
            />
            {errors.name && (
              <p role="alert" id={`${id}-name-error`} className="field-error">
                {errors.name}
              </p>
            )}
            <label htmlFor={`${id}-amount`}>{vi.initialBalance}</label>
            <div className="signed-amount">
              <Button
                type="button"
                variant="outline"
                aria-label={vi.toggleNegative}
                aria-pressed={amount.startsWith('-')}
                onClick={() => setAmount(amount.startsWith('-') ? amount.slice(1) : `-${amount}`)}
              >
                ±
              </Button>
              <AmountInput
                signed
                id={`${id}-amount`}
                value={amount}
                onValueChange={setAmount}
                aria-invalid={!!errors.initialBalance}
                aria-describedby={`${id}-balance-hint${errors.initialBalance ? ` ${id}-balance-error` : ''}`}
              />
            </div>
            <p className="edit-reference-note" id={`${id}-balance-hint`}>
              {vi.initialBalanceHint}
            </p>
            {errors.initialBalance && (
              <p role="alert" id={`${id}-balance-error`} className="field-error">
                {errors.initialBalance}
              </p>
            )}
            <p className="create-category-label" id={`${id}-icons`}>
              {vi.walletIcon}
            </p>
            <div
              role="group"
              aria-labelledby={`${id}-icons`}
              className="category-icon-picker wallet-icon-picker"
            >
              <button
                type="button"
                aria-label={vi.noIcon}
                aria-pressed={icon === null}
                onClick={() => setIcon(null)}
              >
                ∅
              </button>
              {walletIconNames.map((value, index) => (
                <button
                  key={value}
                  type="button"
                  aria-label={vi.walletIconLabels[index]}
                  aria-pressed={icon === value}
                  onClick={() => setIcon(value)}
                >
                  <CategoryIcon name={value} color={color} />
                </button>
              ))}
              {wallet?.icon && !walletIconNames.some((value) => value === wallet.icon) && (
                <button
                  type="button"
                  aria-label={vi.currentIcon}
                  aria-pressed={icon === wallet.icon}
                  onClick={() => setIcon(wallet.icon)}
                >
                  <CategoryIcon name={wallet.icon} color={color} />
                </button>
              )}
            </div>
            <p className="create-category-label" id={`${id}-colors`}>
              {vi.categoryColor}
            </p>
            <div role="group" aria-labelledby={`${id}-colors`} className="category-color-picker">
              <button
                type="button"
                className="default-color"
                aria-label={vi.noColor}
                aria-pressed={color === null}
                onClick={() => setColor(null)}
              >
                ∅
              </button>
              {categoryPalette.map((value, index) => (
                <button
                  key={value}
                  type="button"
                  aria-label={vi.categoryColors[index]}
                  aria-pressed={color === value}
                  onClick={() => setColor(value)}
                >
                  <span style={{ backgroundColor: value }} />
                </button>
              ))}
            </div>
          </fieldset>
          {save.isError && (
            <p role="alert" className="mutation-error">
              {save.error instanceof ApiError && save.error.code === 'WALLET_NAME_CONFLICT'
                ? vi.walletNameConflict
                : vi.walletSaveFailed}
            </p>
          )}
          <div className="create-actions">
            <Button type="submit" disabled={pending}>
              {save.isPending ? vi.saving : vi.saveWallet}
            </Button>
          </div>
        </form>
      )}
    </ResponsiveSheet>
  );
}
