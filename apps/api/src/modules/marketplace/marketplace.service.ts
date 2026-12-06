import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import type { Readable } from 'node:stream';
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

interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

interface PinnedHttpResponse {
  statusCode: number;
  location: string | null;
  body: string;
}

const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 450_000;
const MAX_RAW_BYTES = MAX_BODY_BYTES * 2;
const SSRF_ERROR_CODES = new Set(['INVALID_URL', 'INVALID_PROTOCOL', 'FORBIDDEN_HOST']);

const PRIVATE_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[::1\]|\[(?:fc|fd|fe80:|::ffff:)|172\.(1[6-9]|2\d|3[0-1])\.)|\.(localhost|local|internal)\.?$/i;

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24 & 192.0.2.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmark)
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved)
  return false;
}

function expandIpv6(addr: string): number[] | null {
  let normalized = addr;
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes('.')) {
    const ipv4Tail = normalized.slice(lastColon + 1);
    if (!net.isIPv4(ipv4Tail)) return null;
    const octets = ipv4Tail.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const parseGroups = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const values: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/i.test(token)) return null;
      values.push(Number.parseInt(token, 16));
    }
    return values;
  };

  const left = parseGroups(halves[0]);
  if (!left) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseGroups(halves[1]);
  if (!right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isPrivateIp(rawAddress: string): boolean {
  const addr = rawAddress.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (net.isIPv4(addr)) {
    return isPrivateIpv4(addr);
  }
  if (!net.isIPv6(addr)) {
    return true;
  }

  const words = expandIpv6(addr);
  if (!words) return true;

  const [w0, w1, w2, w3, w4, w5, w6, w7] = words;

  // Unspecified (::) and loopback (::1) and deprecated IPv4-compatible (::/96)
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) {
    return true;
  }
  // IPv4-mapped (::ffff:0:0/96)
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0xffff) {
    return true;
  }
  // IPv4-translated (::ffff:0:0:0/96)
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0xffff && w5 === 0) {
    return true;
  }
  // NAT64 well-known prefix (64:ff9b::/96) and local-use (64:ff9b:1::/48)
  if (
    w0 === 0x0064 &&
    w1 === 0xff9b &&
    ((w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) || w2 === 0x0001)
  ) {
    return true;
  }
  // Discard-only (100::/64)
  if (w0 === 0x0100 && w1 === 0 && w2 === 0 && w3 === 0) {
    return true;
  }
  // Documentation (2001:db8::/32)
  if (w0 === 0x2001 && w1 === 0x0db8) {
    return true;
  }
  // 6to4 (2002::/16)
  if (w0 === 0x2002) {
    return true;
  }
  // Unique local (fc00::/7)
  if ((w0 & 0xfe00) === 0xfc00) {
    return true;
  }
  // Link-local (fe80::/10)
  if ((w0 & 0xffc0) === 0xfe80) {
    return true;
  }
  // Multicast (ff00::/8)
  if ((w0 & 0xff00) === 0xff00) {
    return true;
  }

  // Silence unused-var warnings on w6/w7 while keeping full tuple explicit
  void w6;
  void w7;
  return false;
}

async function assertSafePublicUrl(urlObj: URL): Promise<PinnedAddress> {
  if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
    throw new Error('INVALID_PROTOCOL');
  }

  if (PRIVATE_HOST_REGEX.test(urlObj.hostname)) {
    throw new Error('FORBIDDEN_HOST');
  }

  const host = urlObj.hostname.replace(/^\[|\]$/g, '');
  const ipFamily = net.isIP(host);
  if (ipFamily === 4 || ipFamily === 6) {
    if (isPrivateIp(host)) {
      throw new Error('FORBIDDEN_HOST');
    }
    return { address: host, family: ipFamily };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('DNS_LOOKUP_FAILED');
  }

  if (records.length === 0 || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('FORBIDDEN_HOST');
  }

  const preferred = records.find((r) => r.family === 4) ?? records[0];
  return {
    address: preferred.address,
    family: preferred.family === 6 ? 6 : 4,
  };
}

function fetchWithPinnedDns(
  urlObj: URL,
  pinned: PinnedAddress,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<PinnedHttpResponse> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('ABORTED'));
      return;
    }

    const transport = urlObj.protocol === 'https:' ? https : http;
    const lookup: NonNullable<http.RequestOptions['lookup']> = (_hostname, options, callback) => {
      if (typeof options === 'object' && options !== null && 'all' in options && options.all) {
        callback(null, [{ address: pinned.address, family: pinned.family }]);
        return;
      }
      callback(null, pinned.address, pinned.family);
    };

    let settled = false;
    const finishResolve = (res: PinnedHttpResponse) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve(res);
    };
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      reject(err);
    };

    const req = transport.request(
      urlObj,
      {
        method: 'GET',
        headers,
        lookup,
        servername: urlObj.protocol === 'https:' ? urlObj.hostname : undefined,
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;
        const locationHeader = res.headers.location;
        const location = Array.isArray(locationHeader)
          ? locationHeader[0] ?? null
          : locationHeader ?? null;

        if (statusCode >= 300 && statusCode < 400) {
          res.resume();
          finishResolve({ statusCode, location, body: '' });
          return;
        }

        const encoding = String(res.headers['content-encoding'] || '').toLowerCase();
        let stream: Readable = res;
        let rawBytes = 0;

        res.on('data', (chunk: Buffer) => {
          rawBytes += chunk.byteLength;
          if (rawBytes > MAX_RAW_BYTES) {
            res.destroy();
            if (stream !== res) stream.destroy();
          }
        });

        if (encoding === 'gzip') {
          stream = res.pipe(zlib.createGunzip());
        } else if (encoding === 'deflate') {
          stream = res.pipe(zlib.createInflate());
        } else if (encoding === 'br') {
          stream = res.pipe(zlib.createBrotliDecompress());
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;

        const finalizeBody = () => {
          const merged = Buffer.concat(chunks, totalBytes);
          finishResolve({
            statusCode,
            location,
            body: new TextDecoder('utf-8', { fatal: false }).decode(merged),
          });
        };

        const handleStreamError = () => {
          if (stream !== res) {
            stream.destroy();
          }
          if (totalBytes > 0) {
            finalizeBody();
          } else {
            finishReject(new Error('STREAM_READ_FAILED'));
          }
        };

        if (stream !== res) {
          res.on('error', handleStreamError);
        }

        stream.on('data', (chunk: Buffer) => {
          if (settled) return;
          const remaining = MAX_BODY_BYTES - totalBytes;
          if (remaining <= 0) {
            res.destroy();
            if (stream !== res) stream.destroy();
            finalizeBody();
            return;
          }

          if (chunk.byteLength >= remaining) {
            chunks.push(chunk.subarray(0, remaining));
            totalBytes += remaining;
            res.destroy();
            if (stream !== res) stream.destroy();
            finalizeBody();
            return;
          }

          chunks.push(chunk);
          totalBytes += chunk.byteLength;
        });

        stream.on('end', finalizeBody);
        stream.on('close', finalizeBody);
        stream.on('error', handleStreamError);
      },
    );

    const onAbort = () => {
      req.destroy(new Error('ABORTED'));
      finishReject(new Error('ABORTED'));
    };
    signal.addEventListener('abort', onAbort, { once: true });

    req.on('error', (err) => {
      finishReject(err instanceof Error ? err : new Error('REQUEST_FAILED'));
    });

    req.end();
  });
}

function matchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function detectMarketplace(hostname: string): 'kaspi' | 'wildberries' | 'ozon' | 'other' {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (matchesDomain(h, 'kaspi.kz')) return 'kaspi';
  if (matchesDomain(h, 'wb.ru') || /(?:^|\.)wildberries\.[a-z]{2,10}$/.test(h)) {
    return 'wildberries';
  }
  if (/(?:^|\.)ozon\.[a-z]{2,10}$/.test(h)) return 'ozon';
  return 'other';
}

export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>()]+/gi);
  if (!matches) return [];
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;!?]+$/, '')))).slice(0, 3);
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function titleFromUrlSlug(parsedUrl: URL, marketplace: string): string {
  const segments = parsedUrl.pathname.split('/').filter(Boolean);
  const candidate =
    segments.find((s) => s.includes('-') && s.length > 5 && !/^\d+$/.test(s)) ||
    segments[segments.length - 1] ||
    '';

  if (candidate && candidate !== 'detail.aspx') {
    const cleaned = safeDecodeURIComponent(candidate)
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

function extractImageUrlFromJsonLd(imageField: unknown): string | undefined {
  if (typeof imageField === 'string') {
    return imageField;
  }
  if (Array.isArray(imageField)) {
    for (const entry of imageField) {
      const candidate = extractImageUrlFromJsonLd(entry);
      if (candidate) return candidate;
    }
    return undefined;
  }
  if (imageField && typeof imageField === 'object') {
    const obj = imageField as { url?: unknown; contentUrl?: unknown };
    if (typeof obj.url === 'string') return obj.url;
    if (typeof obj.contentUrl === 'string') return obj.contentUrl;
  }
  return undefined;
}

function collectJsonLdNodes(value: unknown, out: Array<Record<string, unknown>>): void {
  if (!value) return;
  if (Array.isArray(value)) {
    for (const item of value) {
      collectJsonLdNodes(item, out);
    }
    return;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    out.push(record);
    if (Array.isArray(record['@graph'])) {
      collectJsonLdNodes(record['@graph'], out);
    }
  }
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
      const parsed: unknown = JSON.parse(inner);
      const nodes: Array<Record<string, unknown>> = [];
      collectJsonLdNodes(parsed, nodes);

      for (const item of nodes) {
        const rawType = item['@type'];
        const typeStr = Array.isArray(rawType)
          ? rawType.map(String).join(' ').toLowerCase()
          : String(rawType || '').toLowerCase();

        if (typeStr.includes('product')) {
          const title = typeof item.name === 'string' ? decodeHtmlEntities(item.name) : undefined;
          const imageUrl = extractImageUrlFromJsonLd(item.image);
          const offersField = item.offers;
          const offer = (Array.isArray(offersField) ? offersField[0] : offersField) as
            | { price?: unknown; lowPrice?: unknown; priceCurrency?: unknown }
            | undefined;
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

function parseKaspiEmbeddedProduct(html: string): {
  title?: string;
  price?: number;
  imageUrl?: string;
} {
  // Kaspi embeds product metadata in inline script blocks (BACKEND.components.item)
  const pricePatterns = [
    /"unitSalePrice"\s*:\s*(\d+(?:\.\d+)?)/,
    /"unitPrice"\s*:\s*(\d+(?:\.\d+)?)/,
    /"promoPrice"\s*:\s*(\d+(?:\.\d+)?)/,
  ];
  let price: number | undefined;
  for (const re of pricePatterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > 0) {
        price = Math.round(n);
        break;
      }
    }
  }

  const titleMatch = html.match(/"card"\s*:\s*\{[\s\S]{0,600}?"title"\s*:\s*"([^"\\]{2,200})"/);
  const title = titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]) : undefined;

  const imgMatch = html.match(
    /"large"\s*:\s*"(https:\/\/resources\.cdn-kaspi\.kz\/[^"\\]+)"/,
  );
  const imageUrl = imgMatch?.[1];

  return { title, price, imageUrl };
}

function resolveSafeImageUrl(raw: string | null | undefined, baseUrl: URL): string | null {
  if (!raw) return null;
  try {
    const resolved = new URL(raw.trim(), baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

async function tryParseWildberriesApi(
  urlObj: URL,
  preferredCurrency: Currency,
): Promise<ParsedMarketplaceProduct | null> {
  const match = urlObj.pathname.match(/\/catalog\/(\d+)/);
  if (!match?.[1]) return null;
  const nmId = match[1];
  const curr = preferredCurrency === 'RUB' ? 'rub' : 'kzt';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://card.wb.ru/cards/v2/detail?appType=1&curr=${curr}&dest=-1257786&nm=${nmId}`,
      {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MysteryClausBot/1.0)' },
      },
    );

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
  } finally {
    clearTimeout(timer);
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

  let initialPinned: PinnedAddress;
  try {
    initialPinned = await assertSafePublicUrl(urlObj);
  } catch (err) {
    if (err instanceof Error && SSRF_ERROR_CODES.has(err.message)) {
      throw err;
    }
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

  // Wildberries public card endpoint is fast and reliable
  if (marketplace === 'wildberries') {
    const wbParsed = await tryParseWildberriesApi(urlObj, defaultCurrency);
    if (wbParsed) return wbParsed;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    let currentUrl = urlObj;
    let currentPinned = initialPinned;
    let response: PinnedHttpResponse | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (hop > 0) {
        currentPinned = await assertSafePublicUrl(currentUrl);
      }

      const res = await fetchWithPinnedDns(
        currentUrl,
        currentPinned,
        {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
          'Accept-Encoding': 'identity',
        },
        controller.signal,
      );

      if (res.statusCode >= 300 && res.statusCode < 400) {
        if (!res.location || hop === MAX_REDIRECTS) {
          response = null;
          break;
        }
        try {
          currentUrl = new URL(res.location, currentUrl);
        } catch {
          throw new Error('INVALID_URL');
        }
        continue;
      }

      response = res;
      break;
    }

    if (!response || response.statusCode < 200 || response.statusCode >= 300) {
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

    const html = response.body;
    const ld = parseJsonLdProduct(html);
    const kaspiEmbedded = marketplace === 'kaspi' ? parseKaspiEmbeddedProduct(html) : {};
    const ogTitle = parseMetaTag(html, 'og:title');
    const ogImage = parseMetaTag(html, 'og:image');
    const metaPrice = parseMetaTag(html, 'product:price:amount');
    const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const pageTitle = titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]) : null;

    const rawTitle = ld.title || kaspiEmbedded.title || ogTitle || pageTitle;
    const isBlockedPage =
      !rawTitle ||
      /just a moment|cloudflare|access denied|captcha|бот|проверка/i.test(rawTitle);

    const price =
      ld.price ??
      kaspiEmbedded.price ??
      (metaPrice && Number.isFinite(Number(metaPrice)) ? Math.round(Number(metaPrice)) : null);

    const currency: Currency =
      ld.currency ?? (marketplace === 'kaspi' ? 'KZT' : defaultCurrency);

    const safeImageUrl = isBlockedPage
      ? null
      : resolveSafeImageUrl(ld.imageUrl || kaspiEmbedded.imageUrl || ogImage, currentUrl);

    return {
      title: isBlockedPage ? fallbackTitle : rawTitle.slice(0, 180),
      price,
      currency,
      imageUrl: safeImageUrl,
      marketplace,
      url: urlObj.toString(),
      partial: isBlockedPage || price === null,
    };
  } catch (err) {
    if (err instanceof Error && SSRF_ERROR_CODES.has(err.message)) {
      throw err;
    }
    return {
      title: fallbackTitle,
      price: null,
      currency: marketplace === 'kaspi' ? 'KZT' : defaultCurrency,
      imageUrl: null,
      marketplace,
      url: urlObj.toString(),
      partial: true,
    };
  } finally {
    clearTimeout(timer);
  }
}
