import { useRef, useState } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { ArrowLeftRight, ChevronDown, Plus, Pencil, EyeOff } from 'lucide-react';
import { formatVnd, type Wallet } from '@expense-tracker/shared';
import { useArchivedWallets, useRestoreWallet, useWallets } from '@/features/wallets/api';
import { CategoryIcon } from '@/components/category-icons';
import { WalletSheet } from '@/components/WalletSheet';
import { TransferForm } from '@/components/TransferForm';
import { Button } from '@/components/ui/button';
import { AsyncState } from '@/components/AsyncState';
import { vi } from '@/lib/i18n/vi';

export function Wallets() {
  const [showArchived, setShowArchived] = useState(false);
  const archived = useArchivedWallets(showArchived);
  const restore = useRestoreWallet();
  const query = useWallets(),
    walletWrites = useIsMutating({ mutationKey: ['wallet-write'] }),
    transferWrites = useIsMutating({ mutationKey: ['transfer-write'] });
  const writes = walletWrites + transferWrites;
  const rows = (query.data?.wallets ?? []).filter((wallet) => !wallet.archivedAt);
  const [editor, setEditor] = useState<{
      id: number;
      kind: 'wallet' | 'transfer';
      wallet?: Wallet;
      hide: boolean;
    } | null>(null),
    [open, setOpen] = useState(false);
  const generation = useRef(0),
    returnFocus = useRef<HTMLElement | null>(null),
    heading = useRef<HTMLHeadingElement>(null);
  function edit(target: HTMLElement, wallet?: Wallet, hide = false) {
    generation.current++;
    returnFocus.current = target;
    setEditor({ id: generation.current, kind: 'wallet', ...(wallet ? { wallet } : {}), hide });
    setOpen(true);
  }
  function transfer(target: HTMLElement) {
    generation.current++;
    returnFocus.current = target;
    setEditor({ id: generation.current, kind: 'transfer', hide: false });
    setOpen(true);
  }
  function close(removed = false, completed = false) {
    generation.current++;
    if (
      removed ||
      !returnFocus.current?.isConnected ||
      (!completed && returnFocus.current.hasAttribute('disabled'))
    )
      returnFocus.current = heading.current;
    setOpen(false);
  }
  return (
    <div className="wallets-page">
      <section className="categories-intro wallets-intro">
        <div>
          <p className="section-eyebrow">{vi.wallets}</p>
          <h2 ref={heading} tabIndex={-1}>
            {vi.walletsIntroduction}
          </h2>
          <p>{vi.walletsDescription}</p>
        </div>
        <div className="wallet-toolbar">
          <Button
            variant="outline"
            className="wallet-transfer-button"
            disabled={!!writes || query.isPending || query.isError || rows.length < 2}
            aria-describedby="wallet-transfer-guidance"
            onClick={(event) => transfer(event.currentTarget)}
          >
            <ArrowLeftRight aria-hidden="true" size={18} />
            {vi.transferWallets}
          </Button>
          <Button
            className="category-add"
            disabled={!!writes}
            onClick={(event) => edit(event.currentTarget)}
          >
            <Plus aria-hidden="true" size={19} />
            {vi.addWallet}
          </Button>
        </div>
      </section>
      <p id="wallet-transfer-guidance" className="wallet-transfer-guidance">
        {query.isPending
          ? vi.transferLoadingGuidance
          : query.isError
            ? vi.transferErrorGuidance
            : rows.length < 2
              ? vi.transferNeedsWalletsDescription
              : vi.transferPreservesTotals}
      </p>
      {query.isPending ? (
        <AsyncState kind="loading" title={vi.loadingWallets} />
      ) : query.isError && !query.data ? (
        <AsyncState
          kind="error"
          title={vi.walletsFailed}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <>
          {query.data && (
            <section className="wallets-total" aria-label={vi.totalActiveBalance}>
              <p>{vi.totalActiveBalance}</p>
              <strong className={BigInt(query.data.total) < 0n ? 'negative-balance' : ''}>
                {formatVnd(BigInt(query.data.total))}
              </strong>
              <span>{vi.negativeBalanceHint}</span>
            </section>
          )}
          {query.isError && (
            <div className="wallets-load-error" role="alert">
              <p>{vi.walletsLastKnown}</p>
              <Button
                variant="outline"
                onClick={() => {
                  void query.refetch();
                }}
              >
                {vi.retry}
              </Button>
            </div>
          )}
          {rows.length === 0 ? (
            <AsyncState
              kind="empty"
              title={vi.walletsEmpty}
              description={vi.walletsEmptyDescription}
            />
          ) : (
            <ul className="wallet-list">
              {rows.map((wallet) => (
                <li key={wallet.id} className="wallet-card">
                  <div className="wallet-card-heading">
                    <span className="wallet-icon">
                      <CategoryIcon name={wallet.icon ?? 'wallet'} color={wallet.color} size={24} />
                    </span>
                    <h3>{wallet.name}</h3>
                    <div className="wallet-actions">
                      <button
                        type="button"
                        disabled={!!writes}
                        aria-label={vi.editWalletLabel(wallet.name)}
                        onClick={(event) => edit(event.currentTarget, wallet)}
                      >
                        <Pencil aria-hidden="true" size={17} />
                      </button>
                      <button
                        type="button"
                        disabled={!!writes}
                        aria-label={vi.hideWalletLabel(wallet.name)}
                        onClick={(event) => edit(event.currentTarget, wallet, true)}
                      >
                        <EyeOff aria-hidden="true" size={17} />
                      </button>
                    </div>
                  </div>
                  <p className="wallet-balance-label">{vi.currentBalance}</p>
                  <p
                    className={`wallet-balance${BigInt(wallet.balance) < 0n ? ' negative-balance' : ''}`}
                  >
                    {formatVnd(BigInt(wallet.balance))}
                  </p>
                  <p className="wallet-initial">
                    {vi.initialBalance}
                    <span>{formatVnd(BigInt(wallet.initialBalance))}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <section className="wallet-card archived-wallets" aria-labelledby="archived-wallets-title">
        <header className="archived-wallets-heading">
          <div className="wallet-card-heading">
            <span className="wallet-icon">
              <EyeOff aria-hidden="true" size={19} />
            </span>
            <h3 id="archived-wallets-title">Ví đã ẩn</h3>
          </div>
          <Button
            variant="ghost"
            aria-expanded={showArchived}
            onClick={() => {
              setShowArchived((visible) => !visible);
              restore.reset();
            }}
          >
            {showArchived ? 'Thu gọn' : 'Xem ví đã ẩn'}
            <ChevronDown aria-hidden="true" className={showArchived ? 'rotate-180' : undefined} />
          </Button>
        </header>
        {showArchived && (
          <div className="archived-wallets-body">
            {archived.isPending ? (
              <AsyncState kind="loading" title="Đang tải ví đã ẩn" />
            ) : archived.isError ? (
              <AsyncState
                kind="error"
                title="Không tải được ví đã ẩn"
                onRetry={() => void archived.refetch()}
              />
            ) : archived.data.wallets.length === 0 ? (
              <p className="text-sm text-muted-foreground">Chưa có ví đã ẩn.</p>
            ) : (
              <ul className="space-y-2">
                {archived.data.wallets.map((wallet) => (
                  <li key={wallet.id} className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 break-words">
                      <strong>{wallet.name}</strong>
                      <p>{formatVnd(BigInt(wallet.balance))}</p>
                    </div>
                    <Button
                      variant="outline"
                      disabled={!!writes}
                      aria-label={`Khôi phục ví ${wallet.name}`}
                      onClick={() => {
                        void restore
                          .mutateAsync(wallet.id)
                          .then(() => heading.current?.focus())
                          .catch(() => {});
                      }}
                    >
                      Khôi phục
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {restore.isError && <p role="alert">Không khôi phục được ví. Vui lòng thử lại.</p>}
          </div>
        )}
      </section>
      {editor?.kind === 'transfer' ? (
        <TransferForm
          key={editor.id}
          open={open}
          returnFocusRef={returnFocus}
          onClose={() => close()}
          onSaved={() => {
            if (generation.current === editor.id) close(false, true);
          }}
        />
      ) : (
        editor && (
          <WalletSheet
            key={editor.id}
            open={open}
            {...(editor.wallet ? { wallet: editor.wallet } : {})}
            hide={editor.hide}
            returnFocusRef={returnFocus}
            onClose={() => close()}
            onSaved={(removed) => {
              if (generation.current === editor.id) close(removed, true);
            }}
          />
        )
      )}
    </div>
  );
}
