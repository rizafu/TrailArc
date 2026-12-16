interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function createPwaStore() {
  let deferredPrompt = $state<BeforeInstallPromptEvent | null>(null);
  let isInstalled = $state(detectStandalone());
  let initialized = false;

  const canInstall = $derived(!isInstalled && deferredPrompt !== null);

  function init(): () => void {
    if (typeof window === 'undefined' || initialized) {
      return () => {};
    }
    initialized = true;
    isInstalled = detectStandalone();

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredPrompt = event as BeforeInstallPromptEvent;
    };

    const onAppInstalled = () => {
      isInstalled = true;
      deferredPrompt = null;
    };

    const displayModeMedia = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        isInstalled = true;
        deferredPrompt = null;
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    displayModeMedia?.addEventListener?.('change', onDisplayModeChange);

    // Register Service Worker in production/preview builds (skip Vite dev HMR)
    if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
      const registerSw = () => {
        navigator.serviceWorker
          .register('./sw.js', { scope: './' })
          .catch(() => {
            // Non-fatal: app remains fully functional without Service Worker
          });
      };
      if (document.readyState === 'complete') {
        registerSw();
      } else {
        window.addEventListener('load', registerSw, { once: true });
      }
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      displayModeMedia?.removeEventListener?.('change', onDisplayModeChange);
      initialized = false;
    };
  }

  async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!deferredPrompt) return 'unavailable';
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (outcome === 'accepted') {
        isInstalled = true;
      }
      return outcome;
    } catch {
      deferredPrompt = null;
      return 'unavailable';
    }
  }

  return {
    get canInstall() {
      return canInstall;
    },
    get isInstalled() {
      return isInstalled;
    },
    init,
    promptInstall,
  };
}

export const pwaStore = createPwaStore();
