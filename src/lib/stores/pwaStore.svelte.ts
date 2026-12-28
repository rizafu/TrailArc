interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

const IOS_DISMISS_STORAGE_KEY = 'ios-install-dismissed';

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function detectIos(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const platform = window.navigator.platform || '';
  const maxTouch = window.navigator.maxTouchPoints ?? 0;
  return /iPad|iPhone|iPod/.test(ua) || (platform === 'MacIntel' && maxTouch > 1);
}

function readIosDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(IOS_DISMISS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function createPwaStore() {
  let deferredPrompt = $state<BeforeInstallPromptEvent | null>(null);
  let isInstalled = $state(detectStandalone());
  let isIos = $state(detectIos());
  let iosDismissed = $state(readIosDismissed());
  let initialized = false;
  let persistRequested = false;

  const canInstall = $derived(!isInstalled && deferredPrompt !== null);
  const showIosInstallBanner = $derived(!isInstalled && isIos && !iosDismissed && deferredPrompt === null);

  function init(): () => void {
    if (typeof window === 'undefined' || initialized) {
      return () => {};
    }
    initialized = true;
    isInstalled = detectStandalone();
    isIos = detectIos();
    iosDismissed = readIosDismissed();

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

    // Register Service Worker at root scope in production/preview builds (skip Vite dev HMR)
    if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
      const registerSw = () => {
        navigator.serviceWorker
          .register('/sw.js', { scope: '/' })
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

  function dismissIosInstallBanner() {
    iosDismissed = true;
    try {
      window.localStorage.setItem(IOS_DISMISS_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }

  function requestPersistentStorage() {
    if (persistRequested || typeof navigator === 'undefined') return;
    persistRequested = true;
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().catch(() => {
        // Non-fatal: browser may decline or not support persistent storage
      });
    }
  }

  return {
    get canInstall() {
      return canInstall;
    },
    get isInstalled() {
      return isInstalled;
    },
    get isIos() {
      return isIos;
    },
    get showIosInstallBanner() {
      return showIosInstallBanner;
    },
    init,
    promptInstall,
    dismissIosInstallBanner,
    requestPersistentStorage,
  };
}

export const pwaStore = createPwaStore();
