import { BookOpen, CircleAlert, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { vi } from '@/lib/i18n/vi';

type Props = {
  kind: 'loading' | 'error' | 'empty';
  title?: string;
  description?: string;
  onRetry?: () => void;
};
export function AsyncState({ kind, title, description, onRetry }: Props) {
  const Icon = kind === 'loading' ? LoaderCircle : kind === 'error' ? CircleAlert : BookOpen;
  return (
    <div
      className={`async-state async-${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <span className="async-icon">
        <Icon
          aria-hidden="true"
          className={kind === 'loading' ? 'animate-spin' : undefined}
          size={25}
        />
      </span>
      <h2>
        {title ??
          (kind === 'loading' ? vi.loading : kind === 'error' ? vi.loadError : vi.emptyJournal)}
      </h2>
      {description && <p>{description}</p>}
      {kind === 'error' && onRetry && (
        <Button variant="outline" onClick={onRetry}>
          {vi.retry}
        </Button>
      )}
    </div>
  );
}
