import crypto from 'node:crypto';

export const UMAMI_PROXY_SECRET_ENV = 'UMAMI_PROXY_SECRET';
export const PROXY_SECRET_HEADER = 'x-umami-proxy-secret';
export const PROXY_IP_HEADER = 'x-umami-proxy-ip';
export const PROXY_COUNTRY_HEADER = 'x-umami-proxy-country';
export const PROXY_REGION_HEADER = 'x-umami-proxy-region';
export const PROXY_CITY_HEADER = 'x-umami-proxy-city';

export type TrustedProxyLocationHeaders = {
  country: string | null;
  region: string | null;
  city: string | null;
};

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function hasProxyAuthHeader(headers: Headers): boolean {
  return headers.has(PROXY_SECRET_HEADER);
}

export function isTrustedProxyRequest(headers: Headers): boolean {
  const expectedSecret = process.env[UMAMI_PROXY_SECRET_ENV]?.trim();
  if (!expectedSecret) {
    return false;
  }

  const providedSecret = headers.get(PROXY_SECRET_HEADER)?.trim();
  if (!providedSecret) {
    return false;
  }

  return crypto.timingSafeEqual(sha256(providedSecret), sha256(expectedSecret));
}

export function hasInvalidProxyAuth(headers: Headers): boolean {
  return hasProxyAuthHeader(headers) && !isTrustedProxyRequest(headers);
}

export function getTrustedProxyIp(headers: Headers): string | null {
  if (!isTrustedProxyRequest(headers)) {
    return null;
  }

  return headers.get(PROXY_IP_HEADER)?.trim() || null;
}

export function getTrustedProxyLocationHeaders(
  headers: Headers,
): TrustedProxyLocationHeaders | null {
  if (!isTrustedProxyRequest(headers)) {
    return null;
  }

  return {
    country: headers.get(PROXY_COUNTRY_HEADER)?.trim() || null,
    region: headers.get(PROXY_REGION_HEADER)?.trim() || null,
    city: headers.get(PROXY_CITY_HEADER)?.trim() || null,
  };
}
