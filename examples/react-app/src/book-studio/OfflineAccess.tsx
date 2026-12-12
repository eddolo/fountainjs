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

async function verifyCopy(registration: ServiceWorkerRegistration, repair = false) {
  await waitForInstall(registration);
  const worker = registration.active;
  if (!worker) throw Error('No active offline copy.');
  return new Promise<boolean>((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      channel.port1.close();
      reject(Error('Offline verification timed out.'));
    }, repair ? 120_000 : 10_000);
    channel.port1.onmessage = event => {
      window.clearTimeout(timer);
      channel.port1.close();
      resolve(event.data === true);
    };
    worker.postMessage({ type: 'studio-offline-check', repair }, [channel.port2]);
  });
}

export function OfflineAccess() {
  const [status, setStatus] = useState<'checking' | 'available' | 'saving' | 'ready' | 'failed' | 'incomplete' | 'repairing' | 'retry'>('checking');
  useEffect(() => {
    if (!supported) return;
    let mounted = true;
    async function check() {
      const existing = await navigator.serviceWorker.getRegistration(page.href);
      if (existing?.scope === page.href) {
        const ready = await verifyCopy(existing);
        if (mounted) setStatus(ready ? 'ready' : 'incomplete');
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
    const repair = status === 'incomplete' || status === 'retry';
    setStatus(repair ? 'repairing' : 'saving');
    try {
      const registration = repair
        ? await navigator.serviceWorker.getRegistration(page.href)
        : await navigator.serviceWorker.register(workerURL, { scope: page.href, updateViaCache: 'none' });
      if (registration?.scope !== page.href) return setStatus('available');
      const ready = await verifyCopy(registration, repair);
      setStatus(ready ? 'ready' : repair ? 'retry' : 'incomplete');
    } catch {
      setStatus(repair ? 'retry' : 'failed');
    }
  }
  if (!supported || status === 'checking') return null;
  return (
    <div className="offline-access">
      {status === 'available' || status === 'failed' ? (
        <button onClick={prepare}>Make Studio available offline</button>
      ) : null}
      {(status === 'incomplete' || status === 'retry') && (
        <button onClick={prepare}>Repair offline copy</button>
      )}
      <span role="status">
        {status === 'ready'
          ? 'Book Studio is ready to reopen offline on this device.'
          : status === 'incomplete'
          ? 'Some Studio files are missing. Repair the offline copy before disconnecting.'
          : status === 'repairing'
          ? 'Restoring missing Studio files…'
          : status === 'retry'
          ? 'Offline repair could not finish. Reconnect and try repairing again.'
          : status === 'saving'
          ? 'Downloading the editor and publishing tools…'
          : status === 'failed'
          ? 'Offline setup could not finish. Check your connection and available browser storage, then retry.'
          : ''}
      </span>
    </div>
  );
}
