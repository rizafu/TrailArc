export type Locale = 'en' | 'id';

const STORAGE_KEY = 'trailarc-locale';

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'id' || saved === 'en') return saved;
  } catch {
    // ignore storage access errors
  }
  return 'en';
}

function syncDocumentLang(loc: Locale) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc;
  }
}

function createLocaleStore() {
  let lang = $state<Locale>(readInitialLocale());
  syncDocumentLang(lang);

  function setLocale(next: Locale) {
    lang = next;
    syncDocumentLang(next);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
    }
  }

  function toggle() {
    setLocale(lang === 'en' ? 'id' : 'en');
  }

  function t(en: string, id: string): string {
    return lang === 'id' ? id : en;
  }

  return {
    get lang(): Locale {
      return lang;
    },
    get isId(): boolean {
      return lang === 'id';
    },
    setLocale,
    toggle,
    t,
  };
}

export const localeStore = createLocaleStore();
