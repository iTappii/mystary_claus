import { EventEmitter } from 'node:events';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectMarketplace,
  extractUrlsFromText,
  isPrivateIp,
  parseMarketplaceUrl,
} from '../modules/marketplace/marketplace.service.js';

interface MockHttpSpec {
  statusCode: number;
  headers?: Record<string, string>;
  body?: string;
}

function mockHttpsSequence(responses: MockHttpSpec[]) {
  let callIndex = 0;
  return vi.spyOn(https, 'request').mockImplementation(((
    _url: unknown,
    _options: unknown,
    callback?: (res: http.IncomingMessage) => void,
  ) => {
    const spec = responses[Math.min(callIndex++, responses.length - 1)];
    const req = Object.assign(new EventEmitter(), {
      end() {
        const res = new PassThrough() as PassThrough & {
          statusCode: number;
          headers: Record<string, string>;
        };
        res.statusCode = spec.statusCode;
        res.headers = spec.headers ?? {};
        queueMicrotask(() => {
          callback?.(res as unknown as http.IncomingMessage);
          if (spec.body) {
            res.write(Buffer.from(spec.body, 'utf-8'));
          }
          res.end();
        });
        return req;
      },
      destroy() {
        return req;
      },
    });
    return req as unknown as http.ClientRequest;
  }) as unknown as typeof https.request);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('detectMarketplace', () => {
  it('detects kaspi.kz domains and legitimate subdomains', () => {
    expect(detectMarketplace('kaspi.kz')).toBe('kaspi');
    expect(detectMarketplace('www.kaspi.kz')).toBe('kaspi');
    expect(detectMarketplace('m.kaspi.kz')).toBe('kaspi');
    expect(detectMarketplace('SHOP.KASPI.KZ')).toBe('kaspi');
    expect(detectMarketplace('kaspi.kz.')).toBe('kaspi');
  });

  it('detects wildberries.ru, wildberries.kz, and wb.ru domains and subdomains', () => {
    expect(detectMarketplace('wildberries.ru')).toBe('wildberries');
    expect(detectMarketplace('www.wildberries.ru')).toBe('wildberries');
    expect(detectMarketplace('wildberries.kz')).toBe('wildberries');
    expect(detectMarketplace('global.wildberries.ru')).toBe('wildberries');
    expect(detectMarketplace('wb.ru')).toBe('wildberries');
    expect(detectMarketplace('m.wb.ru')).toBe('wildberries');
  });

  it('detects ozon.ru, ozon.kz, and legitimate ozon subdomains', () => {
    expect(detectMarketplace('ozon.ru')).toBe('ozon');
    expect(detectMarketplace('www.ozon.ru')).toBe('ozon');
    expect(detectMarketplace('ozon.kz')).toBe('ozon');
    expect(detectMarketplace('kz.ozon.com')).toBe('ozon');
  });

  it('rejects spoofed hostnames attempting substring or suffix tricks', () => {
    expect(detectMarketplace(new URL('https://kaspi.kz.evil.com/p/1').hostname)).toBe('other');
    expect(detectMarketplace(new URL('https://evil-ozon.ru/p/1').hostname)).toBe('other');
    expect(
      detectMarketplace(new URL('https://wildberries.ru.attacker.test/catalog/1').hostname),
    ).toBe('other');
    expect(detectMarketplace('notkaspi.kz')).toBe('other');
    expect(detectMarketplace('fake-wb.ru')).toBe('other');
    expect(detectMarketplace('ozon.ru.evil.org')).toBe('other');
  });

  it('falls back to other for unknown stores', () => {
    expect(detectMarketplace('example.com')).toBe('other');
    expect(detectMarketplace('mechta.kz')).toBe('other');
    expect(detectMarketplace('amazon.com')).toBe('other');
  });
});

describe('extractUrlsFromText', () => {
  it('extracts http/https URLs and trims trailing punctuation', () => {
    const text =
      'Хочу вот это: https://kaspi.kz/shop/p/item-123/, или это https://www.wildberries.ru/catalog/999/detail.aspx!';
    expect(extractUrlsFromText(text)).toEqual([
      'https://kaspi.kz/shop/p/item-123/',
      'https://www.wildberries.ru/catalog/999/detail.aspx',
    ]);
  });

  it('deduplicates URLs and limits extraction to 3 URLs', () => {
    const text = [
      'https://kaspi.kz/shop/p/1',
      'https://kaspi.kz/shop/p/1.',
      'https://ozon.ru/product/2',
      'https://wildberries.ru/catalog/3/detail.aspx',
      'https://example.com/4',
    ].join(' ');

    expect(extractUrlsFromText(text)).toEqual([
      'https://kaspi.kz/shop/p/1',
      'https://ozon.ru/product/2',
      'https://wildberries.ru/catalog/3/detail.aspx',
    ]);
  });

  it('returns an empty array when text contains no URLs', () => {
    expect(extractUrlsFromText('Просто хочу теплый шарф и книгу')).toEqual([]);
  });
});

describe('isPrivateIp', () => {
  it('blocks private, loopback, link-local, CGNAT, benchmark, TEST-NET, multicast, and reserved IPv4 addresses', () => {
    expect(isPrivateIp('0.0.0.0')).toBe(true);
    expect(isPrivateIp('10.0.0.1')).toBe(true);
    expect(isPrivateIp('100.64.0.1')).toBe(true);
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true);
    expect(isPrivateIp('172.16.0.1')).toBe(true);
    expect(isPrivateIp('172.31.255.255')).toBe(true);
    expect(isPrivateIp('192.0.0.1')).toBe(true);
    expect(isPrivateIp('192.0.2.1')).toBe(true); // TEST-NET-1
    expect(isPrivateIp('192.168.1.1')).toBe(true);
    expect(isPrivateIp('198.18.0.1')).toBe(true); // benchmark
    expect(isPrivateIp('198.19.255.254')).toBe(true);
    expect(isPrivateIp('198.51.100.1')).toBe(true); // TEST-NET-2
    expect(isPrivateIp('203.0.113.1')).toBe(true); // TEST-NET-3
    expect(isPrivateIp('224.0.0.1')).toBe(true); // multicast
    expect(isPrivateIp('240.0.0.1')).toBe(true); // reserved
    expect(isPrivateIp('255.255.255.255')).toBe(true);
  });

  it('blocks loopback, ULA, link-local, NAT64, 6to4, doc, IPv4-mapped, discard, and multicast IPv6 addresses', () => {
    expect(isPrivateIp('::')).toBe(true);
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('[::1]')).toBe(true);
    expect(isPrivateIp('::127.0.0.1')).toBe(true);
    expect(isPrivateIp('fc00::1')).toBe(true);
    expect(isPrivateIp('fd12:3456::1')).toBe(true);
    expect(isPrivateIp('fe80::1')).toBe(true);
    expect(isPrivateIp('fe80::1%en0')).toBe(true);
    expect(isPrivateIp('64:ff9b::127.0.0.1')).toBe(true); // NAT64 well-known
    expect(isPrivateIp('64:ff9b::8.8.8.8')).toBe(true); // NAT64 well-known
    expect(isPrivateIp('64:ff9b:1::1')).toBe(true); // NAT64 local-use
    expect(isPrivateIp('100::1')).toBe(true); // discard-only
    expect(isPrivateIp('2001:db8::1')).toBe(true); // documentation
    expect(isPrivateIp('2002::1')).toBe(true); // 6to4
    expect(isPrivateIp('2002:7f00:0001::1')).toBe(true); // 6to4 embedded loopback
    expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true); // IPv4-mapped
    expect(isPrivateIp('::ffff:192.168.1.1')).toBe(true);
    expect(isPrivateIp('::ffff:0:127.0.0.1')).toBe(true); // IPv4-translated
    expect(isPrivateIp('ff02::1')).toBe(true); // multicast
    expect(isPrivateIp('not-an-ip')).toBe(true); // fail closed
  });

  it('allows public IPv4 and IPv6 addresses', () => {
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(isPrivateIp('1.1.1.1')).toBe(false);
    expect(isPrivateIp('172.32.0.1')).toBe(false);
    expect(isPrivateIp('198.51.101.1')).toBe(false);
    expect(isPrivateIp('203.0.114.1')).toBe(false);
    expect(isPrivateIp('2606:4700:4700::1111')).toBe(false);
    expect(isPrivateIp('2001:4860:4860::8888')).toBe(false);
  });
});

describe('parseMarketplaceUrl SSRF protection', () => {
  it('rejects localhost and loopback URLs', async () => {
    await expect(parseMarketplaceUrl('http://localhost:4000')).rejects.toThrow('FORBIDDEN_HOST');
    await expect(parseMarketplaceUrl('http://127.0.0.1')).rejects.toThrow('FORBIDDEN_HOST');
    await expect(parseMarketplaceUrl('http://[::1]:4000/secret')).rejects.toThrow('FORBIDDEN_HOST');
  });

  it('rejects RFC 1918 and cloud metadata private IP URLs', async () => {
    await expect(parseMarketplaceUrl('http://192.168.1.1')).rejects.toThrow('FORBIDDEN_HOST');
    await expect(parseMarketplaceUrl('http://10.0.0.5/admin')).rejects.toThrow('FORBIDDEN_HOST');
    await expect(parseMarketplaceUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(
      'FORBIDDEN_HOST',
    );
  });

  it('rejects non-HTTP protocols and malformed URLs', async () => {
    await expect(parseMarketplaceUrl('ftp://example.com')).rejects.toThrow('INVALID_PROTOCOL');
    await expect(parseMarketplaceUrl('javascript:alert(1)')).rejects.toThrow('INVALID_PROTOCOL');
    await expect(parseMarketplaceUrl('not-a-valid-url')).rejects.toThrow('INVALID_URL');
  });

  it('blocks SSRF redirects pointing to private/loopback targets', async () => {
    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as unknown as Awaited<ReturnType<typeof dns.lookup>>);

    mockHttpsSequence([
      {
        statusCode: 302,
        headers: { location: 'http://127.0.0.1:4000/internal' },
      },
    ]);

    await expect(parseMarketplaceUrl('https://shop.example.com/item/1')).rejects.toThrow(
      'FORBIDDEN_HOST',
    );
  });
});

describe('parseMarketplaceUrl HTML, JSON-LD, and URL slug parsing', () => {
  it('handles malformed percent-encoding in URL slug without throwing URIError', async () => {
    vi.spyOn(dns, 'lookup').mockRejectedValue(new Error('ENOTFOUND'));

    const result = await parseMarketplaceUrl('https://kaspi.kz/shop/p/bad%ZZslug-123/');
    expect(result.marketplace).toBe('kaspi');
    expect(result.partial).toBe(true);
    expect(result.currency).toBe('KZT');
    expect(result.title).toBe('Bad%ZZslug 123');
    expect(result.imageUrl).toBeNull();
  });

  it('parses JSON-LD @graph array with { url } image object and resolves relative imageUrl', async () => {
    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as unknown as Awaited<ReturnType<typeof dns.lookup>>);

    const html = `<!doctype html>
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@graph": [
                { "@type": "Organization", "name": "Kaspi Store" },
                {
                  "@type": "Product",
                  "name": "Термокружка &amp; Фильтр",
                  "image": { "@type": "ImageObject", "url": "/images/products/mug-42.jpg" },
                  "offers": { "@type": "Offer", "price": "12990", "priceCurrency": "KZT" }
                }
              ]
            }
          </script>
        </head>
        <body></body>
      </html>`;

    mockHttpsSequence([{ statusCode: 200, body: html }]);

    const result = await parseMarketplaceUrl('https://kaspi.kz/shop/p/thermo-mug-42/');
    expect(result).toEqual({
      title: 'Термокружка & Фильтр',
      price: 12990,
      currency: 'KZT',
      imageUrl: 'https://kaspi.kz/images/products/mug-42.jpg',
      marketplace: 'kaspi',
      url: 'https://kaspi.kz/shop/p/thermo-mug-42/',
      partial: false,
    });
  });

  it('parses JSON-LD image arrays with { contentUrl } and resolves relative paths while rejecting unsafe schemes', async () => {
    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as unknown as Awaited<ReturnType<typeof dns.lookup>>);

    const relativeHtml = `<!doctype html>
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@type": ["Thing", "Product"],
              "name": "Wool Scarf",
              "image": [{ "@type": "ImageObject", "contentUrl": "../cdn/scarf.webp" }],
              "offers": [{ "lowPrice": 4500, "priceCurrency": "RUB" }]
            }
          </script>
        </head>
      </html>`;

    mockHttpsSequence([{ statusCode: 200, body: relativeHtml }]);

    const parsedRelative = await parseMarketplaceUrl('https://ozon.ru/product/winter/scarf-100/');
    expect(parsedRelative.title).toBe('Wool Scarf');
    expect(parsedRelative.price).toBe(4500);
    expect(parsedRelative.currency).toBe('RUB');
    expect(parsedRelative.imageUrl).toBe('https://ozon.ru/product/winter/cdn/scarf.webp');
    expect(parsedRelative.partial).toBe(false);

    vi.restoreAllMocks();
    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as unknown as Awaited<ReturnType<typeof dns.lookup>>);

    const xssImageHtml = `<!doctype html>
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@type": "Product",
              "name": "Safe Item",
              "image": { "url": "javascript:alert(1)" },
              "offers": { "price": 1000, "priceCurrency": "USD" }
            }
          </script>
        </head>
      </html>`;

    mockHttpsSequence([{ statusCode: 200, body: xssImageHtml }]);

    const parsedUnsafeImg = await parseMarketplaceUrl('https://shop.example.com/item/safe');
    expect(parsedUnsafeImg.title).toBe('Safe Item');
    expect(parsedUnsafeImg.imageUrl).toBeNull();
  });

  it('extracts price, title, and CDN image from Kaspi embedded BACKEND.components.item script when JSON-LD is absent', async () => {
    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as unknown as Awaited<ReturnType<typeof dns.lookup>>);

    const kaspiHtml = `<!doctype html>
      <html>
        <head><title>Купить товар в Алматы - Kaspi.kz</title></head>
        <body>
          <script>
            BACKEND.components.item = {
              "card": {
                "title": "Наушники Apple AirPods Pro 2",
                "promoConditions": []
              },
              "unitSalePrice": 149990,
              "galleryImages": [{"large": "https://resources.cdn-kaspi.kz/img/m/p/h1/airpods.jpg"}]
            };
          </script>
        </body>
      </html>`;

    mockHttpsSequence([{ statusCode: 200, body: kaspiHtml }]);

    const result = await parseMarketplaceUrl('https://kaspi.kz/shop/p/apple-airpods-pro-2-106362968/');
    expect(result).toEqual({
      title: 'Наушники Apple AirPods Pro 2',
      price: 149990,
      currency: 'KZT',
      imageUrl: 'https://resources.cdn-kaspi.kz/img/m/p/h1/airpods.jpg',
      marketplace: 'kaspi',
      url: 'https://kaspi.kz/shop/p/apple-airpods-pro-2-106362968/',
      partial: false,
    });
  });
});
