import { beforeEach, expect, test, vi } from 'vitest';
import { getClientInfo, getLocation, hasBlockedIp } from './detect';
import { getIpAddress } from './ip';

const IP = '127.0.0.1';

const isLocalhost = vi.mocked(await import('is-localhost-ip'));

vi.mock('is-localhost-ip', () => ({
  default: vi.fn(),
}));

const maxmind = vi.mocked((await import('maxmind')).default);

vi.mock('maxmind', () => ({
  default: { open: vi.fn() },
}));

beforeEach(() => {
  vi.resetAllMocks();

  delete globalThis['maxmind'];
  delete globalThis['maxmind-asn'];
  delete process.env.CLIENT_IP_HEADER;
  delete process.env.IGNORE_ASN;
  delete process.env.IGNORE_IP;
  delete process.env.SKIP_LOCATION_HEADERS;
  delete process.env.UMAMI_PROXY_SECRET;
});

test('getIpAddress: Custom header', () => {
  process.env.CLIENT_IP_HEADER = 'x-custom-ip-header';

  expect(getIpAddress(new Headers({ 'x-custom-ip-header': IP }))).toEqual(IP);
});

test('getIpAddress: Custom header set to x-forwarded-for uses leftmost IP in chain', () => {
  process.env.CLIENT_IP_HEADER = 'x-forwarded-for';

  expect(getIpAddress(new Headers({ 'x-forwarded-for': `${IP}, 10.0.0.1, 10.0.0.2` }))).toEqual(IP);
});

test('getIpAddress: CloudFlare header', () => {
  expect(getIpAddress(new Headers({ 'cf-connecting-ip': IP }))).toEqual(IP);
});

test('getIpAddress: Standard header', () => {
  expect(getIpAddress(new Headers({ 'x-forwarded-for': IP }))).toEqual(IP);
});

test('getIpAddress: No header', () => {
  expect(getIpAddress(new Headers())).toEqual(undefined);
});

test('getLocation: returns null for malformed ip', async () => {
  await expect(
    getLocation(
      'not-an-ip',
      new Headers({
        'cf-ipcountry': 'US',
        'cf-region-code': 'CA',
        'cf-ipcity': 'Los Angeles',
      }),
      false,
    ),
  ).resolves.toEqual(null);
});

test('getLocation: treats localhost check errors as non-local', async () => {
  isLocalhost.default.mockRejectedValue(new Error('DNS Lookup failed.'));

  await expect(
    getLocation(
      '8.8.8.8',
      new Headers({
        'cf-ipcountry': 'US',
        'cf-region-code': 'CA',
        'cf-ipcity': 'Los Angeles',
      }),
      false,
    ),
  ).resolves.toEqual({
    country: 'US',
    region: 'US-CA',
    city: 'Los Angeles',
  });
});

test('hasBlockedIp: returns false for malformed client ip with cidr block', async () => {
  process.env.IGNORE_IP = '10.0.0.0/8';

  await expect(hasBlockedIp('not-an-ip')).resolves.toBe(false);
});

// Headless browser fleets rotate IPs within cloud ranges but keep the same ASN,
// so blocking by ASN catches the whole fleet where IGNORE_IP ranges fall behind.
test('hasBlockedIp: blocks clients on an ignored ASN', async () => {
  process.env.IGNORE_ASN = '45102, AS132203';
  maxmind.open.mockResolvedValue({
    get: (ip: string) => ({ autonomous_system_number: ip === '43.156.0.1' ? 132203 : 15169 }),
  } as any);

  await expect(hasBlockedIp('43.156.0.1')).resolves.toBe(true);
  await expect(hasBlockedIp('8.8.8.8')).resolves.toBe(false);
});

// The ASN database is only worth its memory for installs that opted in.
test('hasBlockedIp: does not load the ASN database unless IGNORE_ASN is set', async () => {
  await expect(hasBlockedIp('43.156.0.1')).resolves.toBe(false);

  expect(maxmind.open).not.toHaveBeenCalled();
});

// A missing database must not take down collection for every visitor.
test('hasBlockedIp: allows traffic when the ASN database cannot be loaded', async () => {
  process.env.IGNORE_ASN = '132203';
  maxmind.open.mockRejectedValue(new Error('ENOENT'));
  vi.spyOn(console, 'error').mockImplementation(() => {});

  await expect(hasBlockedIp('43.156.0.1')).resolves.toBe(false);
});

test('getLocation: prefers x-umami-proxy-* headers over x-vercel-ip-* when secret matches', async () => {
  process.env.UMAMI_PROXY_SECRET = 'proxy-secret';
  isLocalhost.default.mockResolvedValue(false);

  await expect(
    getLocation(
      '203.0.113.5',
      new Headers({
        'x-umami-proxy-secret': 'proxy-secret',
        'x-umami-proxy-country': 'CN',
        'x-umami-proxy-region': 'SH',
        'x-umami-proxy-city': 'Shanghai',
        'x-vercel-ip-country': 'US',
        'x-vercel-ip-country-region': 'CA',
        'x-vercel-ip-city': 'San Jose',
      }),
      false,
    ),
  ).resolves.toEqual({
    country: 'CN',
    region: 'CN-SH',
    city: 'Shanghai',
  });
});

test('getLocation: returns null without reading x-vercel-ip-* or maxmind when authenticated proxy omits country', async () => {
  process.env.UMAMI_PROXY_SECRET = 'proxy-secret';
  isLocalhost.default.mockResolvedValue(false);

  await expect(
    getLocation(
      '203.0.113.5',
      new Headers({
        'x-umami-proxy-secret': 'proxy-secret',
        'x-vercel-ip-country': 'US',
        'x-vercel-ip-country-region': 'CA',
        'x-vercel-ip-city': 'San Jose',
      }),
      false,
    ),
  ).resolves.toBeNull();

  expect(maxmind.open).not.toHaveBeenCalled();
});

test('getLocation: ignores spoofed x-umami-proxy-* headers when secret is missing or mismatched', async () => {
  isLocalhost.default.mockResolvedValue(false);

  await expect(
    getLocation(
      '203.0.113.5',
      new Headers({
        'x-umami-proxy-secret': 'proxy-secret',
        'x-umami-proxy-country': 'CN',
        'x-umami-proxy-region': 'SH',
        'x-umami-proxy-city': 'Shanghai',
        'x-vercel-ip-country': 'US',
        'x-vercel-ip-country-region': 'CA',
        'x-vercel-ip-city': 'San Jose',
      }),
      false,
    ),
  ).resolves.toEqual({
    country: 'US',
    region: 'US-CA',
    city: 'San Jose',
  });

  process.env.UMAMI_PROXY_SECRET = 'proxy-secret';

  await expect(
    getLocation(
      '203.0.113.5',
      new Headers({
        'x-umami-proxy-secret': 'wrong-secret',
        'x-umami-proxy-country': 'CN',
        'x-umami-proxy-region': 'SH',
        'x-umami-proxy-city': 'Shanghai',
        'x-vercel-ip-country': 'US',
        'x-vercel-ip-country-region': 'CA',
        'x-vercel-ip-city': 'San Jose',
      }),
      false,
    ),
  ).resolves.toEqual({
    country: 'US',
    region: 'US-CA',
    city: 'San Jose',
  });
});

test('getClientInfo: ignores payload.ip and payload.userAgent for authenticated proxy requests and skips maxmind', async () => {
  process.env.UMAMI_PROXY_SECRET = 'proxy-secret';
  isLocalhost.default.mockResolvedValue(false);

  const headerUserAgent =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36';
  const request = new Request('http://localhost/api/send', {
    headers: {
      'user-agent': headerUserAgent,
      'x-umami-proxy-secret': 'proxy-secret',
      'x-umami-proxy-ip': '203.0.113.5',
      'x-umami-proxy-country': 'CN',
      'x-umami-proxy-region': 'SH',
      'x-umami-proxy-city': 'Shanghai',
      'x-vercel-ip-country': 'US',
      'x-vercel-ip-country-region': 'CA',
      'x-vercel-ip-city': 'San Jose',
    },
  });

  await expect(
    getClientInfo(request, { ip: '6.6.6.6', userAgent: 'SpoofedAgent/1.0' }),
  ).resolves.toMatchObject({
    ip: '203.0.113.5',
    userAgent: headerUserAgent,
    country: 'CN',
    region: 'CN-SH',
    city: 'Shanghai',
  });

  expect(maxmind.open).not.toHaveBeenCalled();
});

test('getClientInfo: does not fall back to maxmind when authenticated proxy omits country and payload.ip is present', async () => {
  process.env.UMAMI_PROXY_SECRET = 'proxy-secret';
  isLocalhost.default.mockResolvedValue(false);

  const headerUserAgent =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36';
  const request = new Request('http://localhost/api/send', {
    headers: {
      'user-agent': headerUserAgent,
      'x-umami-proxy-secret': 'proxy-secret',
      'x-umami-proxy-ip': '203.0.113.5',
      'x-vercel-ip-country': 'US',
      'x-vercel-ip-country-region': 'CA',
      'x-vercel-ip-city': 'San Jose',
    },
  });

  await expect(
    getClientInfo(request, { ip: '6.6.6.6', userAgent: 'SpoofedAgent/1.0' }),
  ).resolves.toMatchObject({
    ip: '203.0.113.5',
    userAgent: headerUserAgent,
    country: undefined,
    region: undefined,
    city: undefined,
  });

  expect(maxmind.open).not.toHaveBeenCalled();
});

test('getClientInfo: preserves payload.ip and payload.userAgent overrides for direct requests', async () => {
  isLocalhost.default.mockResolvedValue(false);
  maxmind.open.mockResolvedValue({
    get: () => ({
      country: { iso_code: 'DE' },
      subdivisions: [{ iso_code: 'BE' }],
      city: { names: { en: 'Berlin' } },
    }),
  } as any);

  const request = new Request('http://localhost/api/send', {
    headers: {
      'user-agent': 'HeaderAgent/1.0',
      'x-real-ip': '198.51.100.99',
      'x-vercel-ip-country': 'US',
    },
  });

  await expect(
    getClientInfo(request, { ip: '6.6.6.6', userAgent: 'PayloadAgent/1.0' }),
  ).resolves.toMatchObject({
    ip: '6.6.6.6',
    userAgent: 'PayloadAgent/1.0',
    country: 'DE',
    region: 'DE-BE',
    city: 'Berlin',
  });

  expect(maxmind.open).toHaveBeenCalledTimes(1);
});
