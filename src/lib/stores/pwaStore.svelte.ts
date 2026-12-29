interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

const IOS_DISMISS_STORAGE_KEY = 'ios-install-dismissed';
const ANDROID_DISMISS_UNTIL_KEY = 'trailarc-install-popup-dismissed-until';
const DISMISS_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const POPUP_DELAY_MS = 4500;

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

function readAndroidPopupDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(ANDROID_DISMISS_UNTIL_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

function createPwaStore() {
  let deferredPrompt = $state<BeforeInstallPromptEvent | null>(null);
  let isInstalled = $state(detectStandalone());
  let isIos = $state(detectIos());
  let iosDismissed = $state(readIosDismissed());
  let androidPopupDismissed = $state(readAndroidPopupDismissed());
  let promptDelayElapsed = $state(false);
  let initialized = false;
  let persistRequested = false;

  const canInstall = $derived(!isInstalled && deferredPrompt !== null);
  const showAndroidInstallPopup = $derived(
    !isInstalled && canInstall && promptDelayElapsed && !androidPopupDismissed,
  );
  const showIosInstallBanner = $derived(
    !isInstalled && isIos && promptDelayElapsed && !iosDismissed && deferredPrompt === null,
  );

  function init(): () => void {
    if (typeof window === 'undefined' || initialized) {
      return () => {};
    }
    initialized = true;
    isInstalled = detectStandalone();
    isIos = detectIos();
    iosDismissed = readIosDismissed();
    androidPopupDismissed = readAndroidPopupDismissed();

    const delayTimer = window.setTimeout(() => {
      promptDelayElapsed = true;
    }, POPUP_DELAY_MS);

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
      window.clearTimeout(delayTimer);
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
      } else {
        dismissAndroidInstallPopup();
      }
      return outcome;
    } catch {
      deferredPrompt = null;
      return 'unavailable';
    }
  }

  function dismissAndroidInstallPopup() {
    androidPopupDismissed = true;
    try {
      window.localStorage.setItem(
        ANDROID_DISMISS_UNTIL_KEY,
        String(Date.now() + DISMISS_COOLDOWN_MS),
      );
    } catch {
      // ignore storage errors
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
    get showAndroidInstallPopup() {
      return showAndroidInstallPopup;
    },
    get showIosInstallBanner() {
      return showIosInstallBanner;
    },
    init,
    promptInstall,
    dismissAndroidInstallPopup,
    dismissIosInstallBanner,
    requestPersistentStorage,
  };
}

export const pwaStore = createPwaStore();
