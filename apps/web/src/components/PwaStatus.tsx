import { useEffect, useState } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { RefreshCw, WifiOff, Download } from 'lucide-react';
import { startPwa, usePwaState, useOnlineStatus, applyPwaUpdate, installPwa } from '@/platform/pwa';
import { Button } from './ui/button';
import { vi } from '@/lib/i18n/vi';

export function PwaStatus() {
  const online = useOnlineStatus(),
    state = usePwaState();
  const [reconnected, setReconnected] = useState(false),
    [wasOffline, setWasOffline] = useState(!online);
  useEffect(() => {
    void startPwa();
  }, []);
  useEffect(() => {
    onlineManager.setOnline(online);
    if (!online) setWasOffline(true);
    else if (wasOffline) {
      setReconnected(true);
      const timer = setTimeout(() => setReconnected(false), 5000);
      return () => clearTimeout(timer);
    }
  }, [online, wasOffline]);
  return (
    <div className="pwa-status-region" aria-live="polite">
      {!online && (
        <div className="pwa-notice" role="status">
          <WifiOff aria-hidden="true" size={18} />
          <span>{vi.offlineNotice}</span>
        </div>
      )}
      {online && reconnected && (
        <div className="pwa-notice" role="status">
          <span>{vi.reconnectedNotice}</span>
        </div>
      )}
      {online && state.updateAvailable && (
        <div className="pwa-notice pwa-update" role="status">
          <RefreshCw aria-hidden="true" size={18} />
          <span>{state.blocked ? vi.updateAfterDraft : vi.updateReady}</span>
          <Button
            type="button"
            disabled={state.blocked}
            onClick={() => {
              applyPwaUpdate();
            }}
          >
            {vi.updateNow}
          </Button>
        </div>
      )}
    </div>
  );
}
export function PwaSettings() {
  const state = usePwaState(),
    online = useOnlineStatus();
  return (
    <section className="settings-card pwa-settings">
      <h2>{vi.installApp}</h2>
      <p>{state.installed ? vi.appInstalled : vi.installDescription}</p>
      {state.installAvailable && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void installPwa();
          }}
        >
          <Download aria-hidden="true" size={17} />
          {vi.installApp}
        </Button>
      )}
      {state.installFailed && <p role="alert">{vi.installFailed}</p>}
      <details>
        <summary>{vi.installHelp}</summary>
        <p>{vi.installAndroid}</p>
        <p>{vi.installIos}</p>
      </details>
      <p>{state.offlineReady ? vi.offlineShellReady : vi.onlineRequired}</p>
      {state.failed && (
        <div role="alert">
          <p>{vi.pwaSetupFailed}</p>
          <Button
            type="button"
            variant="outline"
            disabled={!online}
            onClick={() => {
              void startPwa();
            }}
          >
            {vi.retry}
          </Button>
        </div>
      )}
    </section>
  );
}
