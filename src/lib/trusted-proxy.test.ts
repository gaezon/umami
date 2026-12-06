import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  getTrustedProxyIp,
  getTrustedProxyLocationHeaders,
  hasInvalidProxyAuth,
  hasProxyAuthHeader,
  isTrustedProxyRequest,
  PROXY_CITY_HEADER,
  PROXY_COUNTRY_HEADER,
  PROXY_IP_HEADER,
  PROXY_REGION_HEADER,
  PROXY_SECRET_HEADER,
} from './trusted-proxy';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('trusted-proxy', () => {
  test('returns false and null when UMAMI_PROXY_SECRET is unset, empty, or whitespace', () => {
    const reqHeaders = new Headers({
      [PROXY_SECRET_HEADER]: 'secret-value',
      [PROXY_IP_HEADER]: '203.0.113.5',
      [PROXY_COUNTRY_HEADER]: 'US',
    });

    expect(isTrustedProxyRequest(reqHeaders)).toBe(false);
    expect(getTrustedProxyIp(reqHeaders)).toBeNull();
    expect(getTrustedProxyLocationHeaders(reqHeaders)).toBeNull();

    vi.stubEnv('UMAMI_PROXY_SECRET', '');
    expect(isTrustedProxyRequest(reqHeaders)).toBe(false);
    expect(getTrustedProxyIp(reqHeaders)).toBeNull();
    expect(getTrustedProxyLocationHeaders(reqHeaders)).toBeNull();

    vi.stubEnv('UMAMI_PROXY_SECRET', '   ');
    expect(isTrustedProxyRequest(reqHeaders)).toBe(false);
    expect(getTrustedProxyIp(reqHeaders)).toBeNull();
    expect(getTrustedProxyLocationHeaders(reqHeaders)).toBeNull();
  });

  test('returns false and null when x-umami-proxy-secret is missing or wrong', () => {
    vi.stubEnv('UMAMI_PROXY_SECRET', 'expected-secret');

    const missingHeaders = new Headers({
      [PROXY_IP_HEADER]: '203.0.113.5',
      [PROXY_COUNTRY_HEADER]: 'US',
    });

    expect(isTrustedProxyRequest(missingHeaders)).toBe(false);
    expect(getTrustedProxyIp(missingHeaders)).toBeNull();
    expect(getTrustedProxyLocationHeaders(missingHeaders)).toBeNull();

    const wrongHeaders = new Headers({
      [PROXY_SECRET_HEADER]: 'wrong-secret',
      [PROXY_IP_HEADER]: '203.0.113.5',
      [PROXY_COUNTRY_HEADER]: 'US',
    });

    expect(isTrustedProxyRequest(wrongHeaders)).toBe(false);
    expect(getTrustedProxyIp(wrongHeaders)).toBeNull();
    expect(getTrustedProxyLocationHeaders(wrongHeaders)).toBeNull();
  });

  test('returns true and extracts IP and geo headers when secret matches', () => {
    vi.stubEnv('UMAMI_PROXY_SECRET', 'expected-secret');

    const reqHeaders = new Headers({
      [PROXY_SECRET_HEADER]: 'expected-secret',
      [PROXY_IP_HEADER]: '203.0.113.5',
      [PROXY_COUNTRY_HEADER]: 'CN',
      [PROXY_REGION_HEADER]: 'SH',
      [PROXY_CITY_HEADER]: 'Shanghai',
    });

    expect(isTrustedProxyRequest(reqHeaders)).toBe(true);
    expect(getTrustedProxyIp(reqHeaders)).toBe('203.0.113.5');
    expect(getTrustedProxyLocationHeaders(reqHeaders)).toEqual({
      country: 'CN',
      region: 'SH',
      city: 'Shanghai',
    });
  });

  test('hasProxyAuthHeader and hasInvalidProxyAuth distinguish direct requests from failed proxy auth', () => {
    const directHeaders = new Headers({
      [PROXY_IP_HEADER]: '203.0.113.5',
    });

    expect(hasProxyAuthHeader(directHeaders)).toBe(false);
    expect(hasInvalidProxyAuth(directHeaders)).toBe(false);

    vi.stubEnv('UMAMI_PROXY_SECRET', 'expected-secret');
    expect(hasProxyAuthHeader(directHeaders)).toBe(false);
    expect(hasInvalidProxyAuth(directHeaders)).toBe(false);

    vi.unstubAllEnvs();
    const proxyHeaders = new Headers({
      [PROXY_SECRET_HEADER]: 'expected-secret',
    });
    expect(hasProxyAuthHeader(proxyHeaders)).toBe(true);
    expect(hasInvalidProxyAuth(proxyHeaders)).toBe(true);

    vi.stubEnv('UMAMI_PROXY_SECRET', '');
    expect(hasInvalidProxyAuth(proxyHeaders)).toBe(true);

    vi.stubEnv('UMAMI_PROXY_SECRET', 'expected-secret');
    expect(hasInvalidProxyAuth(new Headers({ [PROXY_SECRET_HEADER]: '' }))).toBe(true);
    expect(hasInvalidProxyAuth(new Headers({ [PROXY_SECRET_HEADER]: '   ' }))).toBe(true);
    expect(hasInvalidProxyAuth(new Headers({ [PROXY_SECRET_HEADER]: 'wrong-secret' }))).toBe(true);
    expect(hasInvalidProxyAuth(proxyHeaders)).toBe(false);
  });
});
