import { useEffect, useSyncExternalStore } from 'react';
import { CircleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { vi } from '@/lib/i18n/vi';
import { toast } from '@/lib/toast';

export function ToastRegion() {
  const current = useSyncExternalStore(toast.subscribe, toast.getSnapshot, () => null);
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => toast.dismiss(current.id), 6000);
    return () => clearTimeout(timer);
  }, [current]);
  return (
    <div className="toast-region" aria-live="polite" aria-atomic="true">
      {current && (
        <div className="toast-message" role="alert">
          <CircleAlert aria-hidden="true" size={20} />
          <p>{current.message}</p>
          <Button
            variant="ghost"
            size="icon"
            aria-label={vi.close}
            onClick={() => toast.dismiss(current.id)}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}
