export const SUPPORT_TOAST_SESSION_KEY = 'trailarc.supportToastDismissed.v1';

function readSessionDismissed(): boolean {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(SUPPORT_TOAST_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSessionDismissed(): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(SUPPORT_TOAST_SESSION_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

function createSupportPromptStore() {
  let modalOpen = $state(false);
  let toastVisible = $state(false);
  let lastExportLabel = $state<string | null>(null);
  let dismissedInSession = $state(readSessionDismissed());

  function notifyExport(exportLabel: string) {
    if (dismissedInSession) return;
    lastExportLabel = exportLabel;
    toastVisible = true;
    // Mark as shown/consumed for the rest of this session so TrailArc never nags repeatedly
    dismissedInSession = true;
    writeSessionDismissed();
  }

  function dismissToast() {
    toastVisible = false;
    dismissedInSession = true;
    writeSessionDismissed();
  }

  function openModal() {
    toastVisible = false;
    modalOpen = true;
    dismissedInSession = true;
    writeSessionDismissed();
  }

  function closeModal() {
    modalOpen = false;
  }

  return {
    get modalOpen() {
      return modalOpen;
    },
    get toastVisible() {
      return toastVisible;
    },
    get lastExportLabel() {
      return lastExportLabel;
    },
    notifyExport,
    dismissToast,
    openModal,
    closeModal,
  };
}

export const supportPromptStore = createSupportPromptStore();
