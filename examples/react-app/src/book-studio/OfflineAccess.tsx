import { useEffect, useState } from 'react';

const page = new URL('book-studio.html', document.baseURI);
const workerURL = new URL('book-studio-worker.js', page);
const supported =
  'serviceWorker' in navigator && !!document.querySelector('meta[name="studio-offline-build"]');

function waitForInstall(registration: ServiceWorkerRegistration): Promise<void> {
  if (registration.active?.state === 'activated') return Promise.resolve();
  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) return Promise.reject(Error('Offline download did not start.'));
  return new Promise((resolve, reject) => {
    const check = () => {
      if (worker.state !== 'activated' && worker.state !== 'redundant') return;
      worker.removeEventListener('statechange', check);
      if (worker.state === 'activated') resolve();
      else reject(Error('Offline download failed.'));
    };
    worker.addEventListener('statechange', check);
    check();
  });
}

export function OfflineAccess() {
  const [status, setStatus] = useState<'checking' | 'available' | 'saving' | 'ready' | 'failed'>('checking');
  useEffect(() => {
    if (!supported) return;
    let mounted = true;
    async function check() {
      const existing = await navigator.serviceWorker.getRegistration(page.href);
      if (existing?.scope === page.href) {
        await waitForInstall(existing);
        if (mounted) setStatus('ready');
      } else if (mounted) setStatus('available');
    }
    void check().catch(() => {
      if (mounted) setStatus('failed');
    });
    return () => {
      mounted = false;
    };
  }, []);

  async function prepare() {
    setStatus('saving');
    try {
      const registration = await navigator.serviceWorker.register(workerURL, {
        scope: page.href,
        updateViaCache: 'none',
      });
      await waitForInstall(registration);
      setStatus('ready');
    } catch {
      setStatus('failed');
    }
  }
  if (!supported || status === 'checking') return null;
  return (
    <div className="offline-access">
      {status === 'available' || status === 'failed' ? (
        <button onClick={prepare}>Make Studio available offline</button>
      ) : null}
      <span role="status">
        {status === 'ready'
          ? 'Book Studio is ready to reopen offline on this device.'
          : status === 'saving'
          ? 'Downloading the editor and publishing tools…'
          : status === 'failed'
          ? 'Offline setup could not finish. Check your connection and available browser storage, then retry.'
          : ''}
      </span>
    </div>
  );
}
