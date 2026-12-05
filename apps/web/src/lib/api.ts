import i18n, { type SupportedLocale } from './i18n';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export function resolveAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('/uploads/')) {
    return `${API_BASE}${url}`;
  }
  return url;
}

export function isSafeHttpUrl(url: string | null | undefined): url is string {
  return Boolean(url && (url.startsWith('http://') || url.startsWith('https://')));
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.name = 'ApiError';
  }
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem('mc_token');
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.localStorage.setItem('mc_token', token);
    } else {
      window.localStorage.removeItem('mc_token');
    }
  } catch {
    // Ignore storage write errors
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);

  if (
    options.body !== undefined &&
    options.body !== null &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error?.code || 'REQUEST_FAILED',
      data?.error?.message || `Request failed with status ${response.status}`,
      data?.error?.details,
    );
  }

  return data as T;
}

export async function apiUpload<T>(
  path: string,
  formData: FormData,
  method: 'POST' | 'PUT' | 'PATCH' = 'POST',
): Promise<T> {
  return apiRequest<T>(path, {
    method,
    body: formData,
  });
}

const DEFAULT_ERROR_MESSAGES: Record<string, Record<SupportedLocale, string>> = {
  INVALID_CREDENTIALS: {
    ru: 'Неверный email или пароль.',
    kk: 'Email немесе құпиясөз қате.',
    en: 'Invalid email or password.',
  },
  EMAIL_EXISTS: {
    ru: 'Пользователь с таким email уже зарегистрирован.',
    kk: 'Бұл email бұрыннан тіркелген.',
    en: 'An account with this email already exists.',
  },
  GROUP_NOT_FOUND: {
    ru: 'Группа не найдена. Проверьте код приглашения.',
    kk: 'Топ табылмады. Шақыру кодын тексеріңіз.',
    en: 'Group not found. Please check the invite code.',
  },
  GROUP_CLOSED: {
    ru: 'Приём участников в эту группу уже закрыт.',
    kk: 'Бұл топқа қатысушыларды қабылдау жабылған.',
    en: 'This group is no longer accepting new members.',
  },
  GROUP_NOT_OPEN: {
    ru: 'Это действие доступно только до проведения жеребьёвки.',
    kk: 'Бұл әрекет тек жеребе тартуға дейін қолжетімді.',
    en: 'This action is only available before the draw.',
  },
  JOIN_DEADLINE_PASSED: {
    ru: 'Срок вступления в группу уже истёк.',
    kk: 'Топқа қосылу мерзімі өтіп кетті.',
    en: 'The deadline to join this group has passed.',
  },
  INVALID_DATES: {
    ru: 'Проверьте даты: дата вручения должна быть позже даты жеребьёвки.',
    kk: 'Күндерді тексеріңіз: сыйлық табыстау күні жеребе күнінен кейін болуы керек.',
    en: 'Invalid dates: event date must be after the draw date.',
  },
  NOT_ENOUGH_MEMBERS: {
    ru: 'Для жеребьёвки нужно минимум 3 участника.',
    kk: 'Жеребе тарту үшін кемінде 3 қатысушы қажет.',
    en: 'At least 3 members are required to run the draw.',
  },
  IMPOSSIBLE_EXCLUSIONS: {
    ru: 'С текущими исключениями невозможно провести жеребьёвку. Удалите часть исключений.',
    kk: 'Қазіргі шектеулермен жеребе тарту мүмкін емес. Кейбір шектеулерді алып тастаңыз.',
    en: 'Cannot run the draw with current exclusions. Remove some exclusions and try again.',
  },
  NO_SOLUTION_WITHOUT_MUTUAL_PAIRS: {
    ru: 'Невозможно составить пары без взаимных подарков с текущими исключениями.',
    kk: 'Қазіргі шектеулермен өзара жұптарсыз жеребе жасау мүмкін емес.',
    en: 'No valid draw exists without mutual pairs under the current exclusions.',
  },
  ONLY_MUTUAL_PAIRS_POSSIBLE: {
    ru: 'С текущими исключениями получаются только взаимные пары. Уменьшите число исключений.',
    kk: 'Қазіргі шектеулермен тек өзара жұптар шығады. Шектеулерді азайтыңыз.',
    en: 'Only mutual pairs are possible with the current exclusions. Relax some exclusions.',
  },
  DELIVERY_DISABLED: {
    ru: 'Анонимная доставка отключена организатором в этой группе.',
    kk: 'Бұл топта анонимді жеткізу ұйымдастырушымен өшірілген.',
    en: 'Anonymous delivery is disabled by the organizer for this group.',
  },
  ALREADY_RECEIVED: {
    ru: 'Подарок уже отмечен как полученный.',
    kk: 'Сыйлық бұрыннан алынған деп белгіленген.',
    en: 'This gift has already been marked as received.',
  },
  INVALID_DELIVERY_TRANSITION: {
    ru: 'Невозможно перевести доставку в выбранный статус.',
    kk: 'Жеткізуді таңдалған күйге ауыстыру мүмкін емес.',
    en: 'Invalid delivery status transition.',
  },
  FILE_TOO_LARGE: {
    ru: 'Файл слишком большой. Выберите изображение меньшего размера.',
    kk: 'Файл тым үлкен. Кішірек сурет таңдаңыз.',
    en: 'File is too large. Please choose a smaller image.',
  },
  INVALID_FILE_TYPE: {
    ru: 'Неподдерживаемый формат файла. Используйте JPG, PNG или WebP.',
    kk: 'Қолдау көрсетілмейтін файл пішімі. JPG, PNG немесе WebP пайдаланыңыз.',
    en: 'Unsupported file type. Please use JPG, PNG, or WebP.',
  },
  BOT_NOT_CONFIGURED: {
    ru: 'Telegram-бот временно недоступен. Попробуйте войти по почте.',
    kk: 'Telegram-бот уақытша қолжетімсіз. Пошта арқылы кіріп көріңіз.',
    en: 'Telegram bot is temporarily unavailable. Try signing in with email.',
  },
  AI_UNAVAILABLE: {
    ru: 'ИИ-помощник временно недоступен. Попробуйте чуть позже.',
    kk: 'ЖИ-көмекші уақытша қолжетімсіз. Кейінірек қайталап көріңіз.',
    en: 'AI assistant is temporarily unavailable. Please try again shortly.',
  },
  RATE_LIMITED: {
    ru: 'Слишком много запросов. Подождите немного и попробуйте снова.',
    kk: 'Сұраныстар тым көп. Сәл күтіп, қайталап көріңіз.',
    en: 'Too many requests. Please wait a moment and try again.',
  },
  NOT_REVEALED: {
    ru: 'Раскрытие Тайных Сант ещё не открыто организатором.',
    kk: 'Құпия Аяз Аталарды ашу әлі ұйымдастырушымен басталмаған.',
    en: 'The Secret Santa reveal has not been opened yet.',
  },
  UNAUTHORIZED: {
    ru: 'Сессия истекла. Пожалуйста, войдите снова.',
    kk: 'Сессия аяқталды. Қайта кіріңіз.',
    en: 'Your session has expired. Please sign in again.',
  },
  FORBIDDEN: {
    ru: 'У вас нет прав для выполнения этого действия.',
    kk: 'Бұл әрекетті орындауға рұқсатыңыз жоқ.',
    en: 'You do not have permission to perform this action.',
  },
  VALIDATION_ERROR: {
    ru: 'Проверьте корректность заполненных полей.',
    kk: 'Толтырылған өрістердің дұрыстығын тексеріңіз.',
    en: 'Please check the entered fields and try again.',
  },
  NETWORK_ERROR: {
    ru: 'Не удалось связаться с сервером. Проверьте подключение к интернету.',
    kk: 'Сервермен байланыс орнату мүмкін болмады. Интернет байланысын тексеріңіз.',
    en: 'Unable to reach the server. Please check your internet connection.',
  },
  REQUEST_FAILED: {
    ru: 'Произошла ошибка при выполнении запроса. Попробуйте снова.',
    kk: 'Сұранысты орындау кезінде қате кетті. Қайталап көріңіз.',
    en: 'Something went wrong with your request. Please try again.',
  },
};

function getCurrentLocale(): SupportedLocale {
  const lang = i18n.language;
  if (lang === 'kk' || lang === 'en' || lang === 'ru') return lang;
  return 'ru';
}

export function getLocalizedErrorMessage(
  err: unknown,
  t: (key: string, opts?: Record<string, unknown>) => string,
  fallbackKey?: string,
): string {
  const locale = getCurrentLocale();

  if (err instanceof ApiError) {
    const code = err.code;
    const defaultEntry = DEFAULT_ERROR_MESSAGES[code];
    const fallbackText =
      defaultEntry?.[locale] ||
      err.message ||
      (fallbackKey ? t(fallbackKey) : DEFAULT_ERROR_MESSAGES.REQUEST_FAILED[locale]);

    return t(`errors.${code}`, { defaultValue: fallbackText });
  }

  if (err instanceof TypeError) {
    return t('errors.NETWORK_ERROR', {
      defaultValue: DEFAULT_ERROR_MESSAGES.NETWORK_ERROR[locale],
    });
  }

  if (fallbackKey) {
    return t(fallbackKey, {
      defaultValue: DEFAULT_ERROR_MESSAGES.REQUEST_FAILED[locale],
    });
  }

  if (err instanceof Error && err.message) {
    return err.message;
  }

  return t('errors.REQUEST_FAILED', {
    defaultValue: DEFAULT_ERROR_MESSAGES.REQUEST_FAILED[locale],
  });
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy execCommand fallback
  }

  try {
    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}
