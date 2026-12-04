import { describe, expect, it } from 'vitest';
import {
  detectMarketplace,
  extractUrlsFromText,
  isPrivateIp,
  parseMarketplaceUrl,
} from '../modules/marketplace/marketplace.service.js';

describe('detectMarketplace', () => {
  it('detects kaspi.kz domains', () => {
    expect(detectMarketplace('kaspi.kz')).toBe('kaspi');
    expect(detectMarketplace('www.kaspi.kz')).toBe('kaspi');
    expect(detectMarketplace('SHOP.KASPI.KZ')).toBe('kaspi');
  });

  it('detects wildberries.ru, wildberries.kz, and wb.ru domains', () => {
    expect(detectMarketplace('wildberries.ru')).toBe('wildberries');
    expect(detectMarketplace('www.wildberries.ru')).toBe('wildberries');
    expect(detectMarketplace('wildberries.kz')).toBe('wildberries');
    expect(detectMarketplace('global.wildberries.ru')).toBe('wildberries');
    expect(detectMarketplace('wb.ru')).toBe('wildberries');
  });

  it('detects ozon.ru and ozon.kz domains', () => {
    expect(detectMarketplace('ozon.ru')).toBe('ozon');
    expect(detectMarketplace('www.ozon.ru')).toBe('ozon');
    expect(detectMarketplace('ozon.kz')).toBe('ozon');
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
  it('identifies private, loopback, link-local, CGNAT, and reserved IPv4/IPv6 addresses', () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('10.0.0.1')).toBe(true);
    expect(isPrivateIp('172.16.0.1')).toBe(true);
    expect(isPrivateIp('172.31.255.255')).toBe(true);
    expect(isPrivateIp('192.168.1.1')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true);
    expect(isPrivateIp('100.64.0.1')).toBe(true);
    expect(isPrivateIp('0.0.0.0')).toBe(true);
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('[::1]')).toBe(true);
    expect(isPrivateIp('fc00::1')).toBe(true);
    expect(isPrivateIp('fd12:3456::1')).toBe(true);
    expect(isPrivateIp('fe80::1')).toBe(true);
    expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateIp('::ffff:192.168.1.1')).toBe(true);
  });

  it('allows public IPv4 and IPv6 addresses', () => {
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(isPrivateIp('1.1.1.1')).toBe(false);
    expect(isPrivateIp('172.32.0.1')).toBe(false);
    expect(isPrivateIp('2606:4700:4700::1111')).toBe(false);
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
});
