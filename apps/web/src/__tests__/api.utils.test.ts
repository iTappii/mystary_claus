/// <reference path="../../../api/node_modules/vitest/globals.d.ts" />
import {
  ApiError,
  apiRequest,
  getLocalizedErrorMessage,
  isSafeHttpUrl,
  resolveAssetUrl,
  setStoredToken,
} from '../lib/api';
import i18n from '../lib/i18n';

interface MinimalStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function createMemoryStorage(): MinimalStorage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

describe('ApiError', () => {
  it('sets name, status, code, message, and details', () => {
    const details = { field: 'email' };
    const err = new ApiError(400, 'VALIDATION_ERROR', 'Invalid email', details);

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.name).toBe('ApiError');
    expect(err.status).toBe(400);
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.message).toBe('Invalid email');
    expect(err.details).toEqual(details);
  });
});

describe('resolveAssetUrl & isSafeHttpUrl', () => {
  it('handles nullish and empty URLs in resolveAssetUrl', () => {
    expect(resolveAssetUrl(null)).toBeNull();
    expect(resolveAssetUrl(undefined)).toBeNull();
    expect(resolveAssetUrl('')).toBeNull();
  });

  it('preserves /uploads/ paths and external/emoji URLs', () => {
    expect(resolveAssetUrl('/uploads/avatars/santa.png')).toBe('/uploads/avatars/santa.png');
    expect(resolveAssetUrl('https://cdn.example.com/pic.jpg')).toBe('https://cdn.example.com/pic.jpg');
    expect(resolveAssetUrl('🎅')).toBe('🎅');
  });

  it('validates http(s) URLs with isSafeHttpUrl', () => {
    expect(isSafeHttpUrl('https://kaspi.kz/shop/p/123')).toBe(true);
    expect(isSafeHttpUrl('http://localhost:4000/test')).toBe(true);

    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('ftp://example.com/file')).toBe(false);
    expect(isSafeHttpUrl('/uploads/avatars/a.png')).toBe(false);
    expect(isSafeHttpUrl('')).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
    expect(isSafeHttpUrl(undefined)).toBe(false);
  });
});

describe('getLocalizedErrorMessage', () => {
  afterEach(async () => {
    await i18n.changeLanguage('ru');
  });

  const passthroughT = (key: string, opts?: Record<string, unknown>): string => {
    if (typeof opts?.defaultValue === 'string') {
      return opts.defaultValue;
    }
    return key;
  };

  it('resolves known ApiError codes with localized default values', async () => {
    const err = new ApiError(401, 'INVALID_CREDENTIALS', 'Bad credentials');

    await i18n.changeLanguage('ru');
    expect(getLocalizedErrorMessage(err, passthroughT)).toBe('Неверный email или пароль.');

    await i18n.changeLanguage('kk');
    expect(getLocalizedErrorMessage(err, passthroughT)).toBe('Email немесе құпиясөз қате.');

    await i18n.changeLanguage('en');
    expect(getLocalizedErrorMessage(err, passthroughT)).toBe('Invalid email or password.');
  });

  it('delegates to i18n translator when key exists in translations', () => {
    const err = new ApiError(404, 'GROUP_NOT_FOUND', 'Raw server message');
    const customT = vi.fn((key: string) => `translated:${key}`);

    const result = getLocalizedErrorMessage(err, customT);
    expect(result).toBe('translated:errors.GROUP_NOT_FOUND');
    expect(customT).toHaveBeenCalledWith('errors.GROUP_NOT_FOUND', {
      defaultValue: expect.any(String),
    });
  });

  it('falls back to ApiError.message or fallbackKey for unknown error codes', () => {
    const errWithMsg = new ApiError(418, 'SOME_CUSTOM_CODE', 'Custom backend explanation');
    expect(getLocalizedErrorMessage(errWithMsg, passthroughT)).toBe('Custom backend explanation');

    const errEmptyMsg = new ApiError(500, 'SOME_CUSTOM_CODE', '');
    expect(getLocalizedErrorMessage(errEmptyMsg, passthroughT, 'home.createError')).toBe(
      'home.createError',
    );
  });

  it('handles network TypeError as NETWORK_ERROR', async () => {
    await i18n.changeLanguage('en');
    const err = new TypeError('Failed to fetch');
    expect(getLocalizedErrorMessage(err, passthroughT)).toBe(
      'Unable to reach the server. Please check your internet connection.',
    );
  });

  it('handles plain Error with and without fallbackKey', () => {
    const err = new Error('Unexpected local failure');
    expect(getLocalizedErrorMessage(err, passthroughT)).toBe('Unexpected local failure');
    expect(getLocalizedErrorMessage(err, (key) => `t:${key}`, 'home.joinError')).toBe(
      't:home.joinError',
    );
  });

  it('handles non-Error values gracefully', async () => {
    await i18n.changeLanguage('en');
    expect(getLocalizedErrorMessage(null, passthroughT)).toBe(
      'Something went wrong with your request. Please try again.',
    );
    expect(getLocalizedErrorMessage('weird string', passthroughT)).toBe(
      'Something went wrong with your request. Please try again.',
    );
    expect(getLocalizedErrorMessage({ bad: true }, (key) => `t:${key}`, 'auth.authFailed')).toBe(
      't:auth.authFailed',
    );
  });
});

describe('apiRequest', () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
    vi.restoreAllMocks();
  });

  it('returns parsed JSON on success and sends JSON headers + credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, id: 'grp_1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const data = await apiRequest<{ ok: boolean; id: string }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ title: 'Friends' }),
    });

    expect(data).toEqual({ ok: true, id: 'grp_1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/groups');
    expect(init.credentials).toBe('include');
    const headers = init.headers as Headers;
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('Authorization')).toBeNull();
  });

  it('returns undefined on 204 No Content response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await apiRequest<void>('/api/groups/1', { method: 'DELETE' });
    expect(result).toBeUndefined();
  });

  it('throws ApiError with status, code, message, and details on JSON error response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'GROUP_CLOSED',
            message: 'Group is closed',
            details: { status: 'DRAWN' },
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(apiRequest('/api/groups/join')).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      code: 'GROUP_CLOSED',
      message: 'Group is closed',
      details: { status: 'DRAWN' },
    });
  });

  it('falls back to REQUEST_FAILED when error body is not valid JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('Bad Gateway', { status: 502 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(apiRequest('/api/health')).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      code: 'REQUEST_FAILED',
      message: 'Request failed with status 502',
    });
  });

  it('attaches Authorization Bearer header when token is stored in localStorage', async () => {
    const localStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage },
      configurable: true,
      writable: true,
    });

    setStoredToken('jwt-secret-token-123');

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ user: { id: 'u1' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await apiRequest('/api/auth/me');

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer jwt-secret-token-123');

    setStoredToken(null);
    await apiRequest('/api/auth/me');
    const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    const secondHeaders = secondInit.headers as Headers;
    expect(secondHeaders.get('Authorization')).toBeNull();
  });

  it('only sets Content-Type: application/json when a non-FormData body is provided', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await apiRequest('/api/test', { method: 'DELETE' });
    const [, deleteInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((deleteInit.headers as Headers).get('Content-Type')).toBeNull();

    await apiRequest('/api/test');
    const [, getInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect((getInit.headers as Headers).get('Content-Type')).toBeNull();

    await apiRequest('/api/test', {
      method: 'POST',
      body: JSON.stringify({ a: 1 }),
    });
    const [, postInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    expect((postInit.headers as Headers).get('Content-Type')).toBe('application/json');
  });
});
