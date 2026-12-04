import type { Currency } from '@mystery-claus/shared';

export interface ParsedMarketplaceProduct {
  title: string;
  price: number | null;
  currency: Currency;
  imageUrl: string | null;
  marketplace: 'kaspi' | 'wildberries' | 'ozon' | 'other';
  url: string;
  partial: boolean;
}

const PRIVATE_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[::1\]|172\.(1[6-9]|2\d|3[0-1])\.)/i;

export function detectMarketplace(hostname: string): 'kaspi' | 'wildberries' | 'ozon' | 'other' {
  const h = hostname.toLowerCase();
  if (h.includes('kaspi.kz')) return 'kaspi';
  if (h.includes('wildberries.') || h.includes('wb.ru')) return 'wildberries';
  if (h.includes('ozon.')) return 'ozon';
  return 'other';
}

export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>()]+/gi);
  if (!matches) return [];
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;!?]+$/, '')))).slice(0, 3);
}

function titleFromUrlSlug(parsedUrl: URL, marketplace: string): string {
  const segments = parsedUrl.pathname.split('/').filter(Boolean);
  const candidate =
    segments.find((s) => s.includes('-') && s.length > 5 && !/^\d+$/.test(s)) ||
    segments[segments.length - 1] ||
    '';

  if (candidate && candidate !== 'detail.aspx') {
    const cleaned = decodeURIComponent(candidate)
      .replace(/-\d{5,}$/, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    if (cleaned.length >= 3) {
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    }
  }

  const label: Record<string, string> = {
    kaspi: 'Товар с Kaspi Магазина',
    wildberries: 'Товар с Wildberries',
    ozon: 'Товар с Ozon',
    other: `Товар (${parsedUrl.hostname})`,
  };
  return label[marketplace] || 'Товар по ссылке';
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseMetaTag(html: string, key: string): string | null {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`, 'i'),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeHtmlEntities(m[1]);
  }
  return null;
}

function parseJsonLdProduct(html: string): {
  title?: string;
  price?: number;
  currency?: Currency;
  imageUrl?: string;
} {
  const scripts = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  if (!scripts) return {};

  for (const scriptTag of scripts) {
    const inner = scriptTag.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '').trim();
    try {
      const parsed = JSON.parse(inner);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const type = String(item['@type'] || '').toLowerCase();
        if (type.includes('product')) {
          const title = typeof item.name === 'string' ? decodeHtmlEntities(item.name) : undefined;
          const imageRaw = Array.isArray(item.image) ? item.image[0] : item.image;
          const imageUrl = typeof imageRaw === 'string' ? imageRaw : undefined;
          const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
          const rawPrice = offer?.price ?? offer?.lowPrice;
          const price =
            rawPrice !== undefined && Number.isFinite(Number(rawPrice))
              ? Math.round(Number(rawPrice))
              : undefined;
          const rawCurr = String(offer?.priceCurrency || '').toUpperCase();
          const currency: Currency | undefined =
            rawCurr === 'KZT' || rawCurr === 'RUB' || rawCurr === 'USD' ? rawCurr : undefined;
          return { title, price, currency, imageUrl };
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return {};
}

async function tryParseWildberriesApi(
  urlObj: URL,
  preferredCurrency: Currency,
): Promise<ParsedMarketplaceProduct | null> {
  const match = urlObj.pathname.match(/\/catalog\/(\d+)/);
  if (!match?.[1]) return null;
  const nmId = match[1];
  const curr = preferredCurrency === 'RUB' ? 'rub' : 'kzt';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://card.wb.ru/cards/v2/detail?appType=1&curr=${curr}&dest=-1257786&nm=${nmId}`,
      {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MysteryClausBot/1.0)' },
      },
    );
    clearTimeout(timer);

    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: {
        products?: Array<{
          name?: string;
          brand?: string;
          sizes?: Array<{ price?: { product?: number; total?: number } }>;
        }>;
      };
    };

    const product = json.data?.products?.[0];
    if (!product?.name) return null;

    const rawKopecks =
      product.sizes?.[0]?.price?.product ?? product.sizes?.[0]?.price?.total ?? null;
    const price = rawKopecks ? Math.round(rawKopecks / 100) : null;
    const title = product.brand ? `${product.brand} — ${product.name}` : product.name;

    return {
      title,
      price,
      currency: curr === 'rub' ? 'RUB' : 'KZT',
      imageUrl: null,
      marketplace: 'wildberries',
      url: urlObj.toString(),
      partial: false,
    };
  } catch {
    return null;
  }
}

export async function parseMarketplaceUrl(
  rawUrl: string,
  defaultCurrency: Currency = 'KZT',
): Promise<ParsedMarketplaceProduct> {
  let urlObj: URL;
  try {
    urlObj = new URL(rawUrl);
  } catch {
    throw new Error('INVALID_URL');
  }

  if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
    throw new Error('INVALID_PROTOCOL');
  }

  if (PRIVATE_HOST_REGEX.test(urlObj.hostname)) {
    throw new Error('FORBIDDEN_HOST');
  }

  const marketplace = detectMarketplace(urlObj.hostname);
  const fallbackTitle = titleFromUrlSlug(urlObj, marketplace);

  // Wildberries public card endpoint is fast and reliable
  if (marketplace === 'wildberries') {
    const wbParsed = await tryParseWildberriesApi(urlObj, defaultCurrency);
    if (wbParsed) return wbParsed;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const response = await fetch(urlObj.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
      },
    });
    clearTimeout(timer);

    if (!response.ok) {
      return {
        title: fallbackTitle,
        price: null,
        currency: defaultCurrency,
        imageUrl: null,
        marketplace,
        url: urlObj.toString(),
        partial: true,
      };
    }

    const html = (await response.text()).slice(0, 220_000);
    const ld = parseJsonLdProduct(html);
    const ogTitle = parseMetaTag(html, 'og:title');
    const ogImage = parseMetaTag(html, 'og:image');
    const metaPrice = parseMetaTag(html, 'product:price:amount');
    const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const pageTitle = titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]) : null;

    const rawTitle = ld.title || ogTitle || pageTitle;
    const isBlockedPage =
      !rawTitle ||
      /just a moment|cloudflare|access denied|captcha|бот|проверка/i.test(rawTitle);

    const price =
      ld.price ??
      (metaPrice && Number.isFinite(Number(metaPrice)) ? Math.round(Number(metaPrice)) : null);

    const currency: Currency =
      ld.currency ?? (marketplace === 'kaspi' ? 'KZT' : defaultCurrency);

    return {
      title: isBlockedPage ? fallbackTitle : rawTitle.slice(0, 180),
      price,
      currency,
      imageUrl: isBlockedPage ? null : ld.imageUrl || ogImage || null,
      marketplace,
      url: urlObj.toString(),
      partial: isBlockedPage || price === null,
    };
  } catch {
    return {
      title: fallbackTitle,
      price: null,
      currency: marketplace === 'kaspi' ? 'KZT' : defaultCurrency,
      imageUrl: null,
      marketplace,
      url: urlObj.toString(),
      partial: true,
    };
  }
}
