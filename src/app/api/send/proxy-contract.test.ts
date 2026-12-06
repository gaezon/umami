import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

process.env.APP_SECRET = 'proxy-contract-test-secret';

import { isbot } from 'isbot';
import maxmind from 'maxmind';
import clickhouse from '@/lib/clickhouse';
import { getSalt, uuid } from '@/lib/crypto';
import { fetchWebsite } from '@/lib/load';
import {
  createSession,
  saveEvent,
  saveSessionData,
  saveSessionLink,
  tryClaimAnonymousSession,
  updateSession,
} from '@/queries/sql';
import { POST } from './route';

vi.mock('@/lib/auth', () => ({
  checkAuth: vi.fn(),
}));

vi.mock('@/lib/clickhouse', () => ({ default: { enabled: false } }));

vi.mock('@/lib/load', () => ({
  fetchAccount: vi.fn(),
  fetchWebsite: vi.fn(),
}));

vi.mock('@/queries/prisma', () => ({
  getWebsiteSegment: vi.fn(),
}));

vi.mock('@/queries/sql', () => ({
  createSession: vi.fn(),
  saveEvent: vi.fn(),
  saveSessionData: vi.fn(),
  saveSessionLink: vi.fn(),
  tryClaimAnonymousSession: vi.fn(),
  updateSession: vi.fn(),
}));

vi.mock('isbot', () => ({
  isbot: vi.fn(),
}));

vi.mock('is-localhost-ip', () => ({
  default: vi.fn(),
}));

vi.mock('maxmind', () => ({
  default: { open: vi.fn() },
}));

const fetchWebsiteMock = vi.mocked(fetchWebsite);
const isbotMock = vi.mocked(isbot);
const isLocalhostMock = vi.mocked((await import('is-localhost-ip')).default);
const maxmindOpenMock = vi.mocked(maxmind.open);
const createSessionMock = vi.mocked(createSession);
const tryClaimAnonymousSessionMock = vi.mocked(tryClaimAnonymousSession);
const saveEventMock = vi.mocked(saveEvent);
const saveSessionDataMock = vi.mocked(saveSessionData);
const saveSessionLinkMock = vi.mocked(saveSessionLink);
const updateSessionMock = vi.mocked(updateSession);

const WEBSITE_ID = '11111111-1111-4111-8111-111111111111';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36';
const TIMESTAMP = 1700000000;

function sendEventRequest(
  headers: Record<string, string>,
  payloadOverrides: Record<string, unknown> = {},
) {
  return POST(
    new Request('http://localhost/api/send', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': USER_AGENT,
        ...headers,
      },
      body: JSON.stringify({
        type: 'event',
        payload: {
          website: WEBSITE_ID,
          hostname: 'blog.gaazeon.com',
          url: '/posts/hello/',
          title: 'Hello',
          screen: '1920x1080',
          language: 'zh-CN',
          timestamp: TIMESTAMP,
          ...payloadOverrides,
        },
      }),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  (clickhouse as any).enabled = false;
  delete process.env.DISABLE_BOT_CHECK;
  delete process.env.REMOVE_TRAILING_SLASH;
  delete process.env.SALT_ROTATION;
  delete process.env.ENABLE_CLIENT_SALT;
  delete process.env.SKIP_LOCATION_HEADERS;
  delete process.env.IGNORE_IP;
  delete process.env.IGNORE_ASN;
  delete process.env.UMAMI_PROXY_SECRET;

  isbotMock.mockReturnValue(false);
  isLocalhostMock.mockResolvedValue(false);
  fetchWebsiteMock.mockResolvedValue({ id: WEBSITE_ID } as any);
  createSessionMock.mockResolvedValue(undefined as any);
  tryClaimAnonymousSessionMock.mockResolvedValue(true);
  saveEventMock.mockResolvedValue(undefined as any);
  saveSessionDataMock.mockResolvedValue(undefined as any);
  saveSessionLinkMock.mockResolvedValue(undefined as any);
  updateSessionMock.mockResolvedValue(undefined as any);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('/api/send first-party proxy contract', () => {
  test('uses authenticated x-umami-proxy-* IP and geo headers over overwritten second-hop headers', async () => {
    vi.stubEnv('UMAMI_PROXY_SECRET', 'shared-proxy-secret');

    const response = await sendEventRequest({
      'x-umami-proxy-secret': 'shared-proxy-secret',
      'x-umami-proxy-ip': '203.0.113.77',
      'x-umami-proxy-country': 'CN',
      'x-umami-proxy-region': 'SH',
      'x-umami-proxy-city': 'Shanghai',
      'x-real-ip': '198.51.100.99',
      'x-forwarded-for': '198.51.100.99',
      'x-vercel-ip-country': 'US',
      'x-vercel-ip-country-region': 'CA',
      'x-vercel-ip-city': 'San Jose',
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { sessionId: string };

    const createdAt = new Date(TIMESTAMP * 1000);
    const expectedSessionId = uuid(
      WEBSITE_ID,
      '203.0.113.77',
      USER_AGENT,
      getSalt(undefined, createdAt),
      '',
    );
    const secondHopSessionId = uuid(
      WEBSITE_ID,
      '198.51.100.99',
      USER_AGENT,
      getSalt(undefined, createdAt),
      '',
    );

    expect(body.sessionId).toBe(expectedSessionId);
    expect(body.sessionId).not.toBe(secondHopSessionId);

    expect(createSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expectedSessionId,
        country: 'CN',
        region: 'CN-SH',
        city: 'Shanghai',
      }),
    );
    expect(saveEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: expectedSessionId,
        country: 'CN',
        region: 'CN-SH',
        city: 'Shanghai',
      }),
    );
  });

  test('persists undefined geo without maxmind or x-vercel-ip-* fallback when authenticated proxy omits country', async () => {
    vi.stubEnv('UMAMI_PROXY_SECRET', 'shared-proxy-secret');

    const response = await sendEventRequest({
      'x-umami-proxy-secret': 'shared-proxy-secret',
      'x-umami-proxy-ip': '203.0.113.77',
      'x-real-ip': '198.51.100.99',
      'x-vercel-ip-country': 'US',
      'x-vercel-ip-country-region': 'CA',
      'x-vercel-ip-city': 'San Jose',
    });

    expect(response.status).toBe(200);
    expect(maxmindOpenMock).not.toHaveBeenCalled();

    expect(createSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        country: undefined,
        region: undefined,
        city: undefined,
      }),
    );
    expect(saveEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        country: undefined,
        region: undefined,
        city: undefined,
      }),
    );
  });

  test('fails closed with 403 and writes nothing when x-umami-proxy-secret is sent while UMAMI_PROXY_SECRET is unset', async () => {
    const response = await sendEventRequest({
      'x-umami-proxy-secret': 'shared-proxy-secret',
      'x-umami-proxy-ip': '203.0.113.77',
      'x-umami-proxy-country': 'CN',
      'x-umami-proxy-region': 'SH',
      'x-umami-proxy-city': 'Shanghai',
      'x-real-ip': '198.51.100.99',
      'x-vercel-ip-country': 'US',
      'x-vercel-ip-country-region': 'CA',
      'x-vercel-ip-city': 'San Jose',
    });

    expect(response.status).toBe(403);
    expect(fetchWebsiteMock).not.toHaveBeenCalled();
    expect(createSessionMock).not.toHaveBeenCalled();
    expect(saveEventMock).not.toHaveBeenCalled();
  });

  test('fails closed with 403 and writes nothing when x-umami-proxy-secret is empty or mismatched', async () => {
    vi.stubEnv('UMAMI_PROXY_SECRET', 'shared-proxy-secret');

    for (const secretHeader of ['wrong-secret', '']) {
      const response = await sendEventRequest({
        'x-umami-proxy-secret': secretHeader,
        'x-umami-proxy-ip': '203.0.113.77',
        'x-umami-proxy-country': 'CN',
        'x-umami-proxy-region': 'SH',
        'x-umami-proxy-city': 'Shanghai',
        'x-real-ip': '198.51.100.99',
        'x-vercel-ip-country': 'US',
        'x-vercel-ip-country-region': 'CA',
        'x-vercel-ip-city': 'San Jose',
      });

      expect(response.status).toBe(403);
    }

    expect(fetchWebsiteMock).not.toHaveBeenCalled();
    expect(createSessionMock).not.toHaveBeenCalled();
    expect(saveEventMock).not.toHaveBeenCalled();
  });

  test('preserves direct collection compatibility without x-umami-proxy-secret and ignores unsolicited proxy headers', async () => {
    vi.stubEnv('UMAMI_PROXY_SECRET', 'shared-proxy-secret');

    const response = await sendEventRequest({
      'x-umami-proxy-ip': '203.0.113.77',
      'x-umami-proxy-country': 'CN',
      'x-umami-proxy-region': 'SH',
      'x-umami-proxy-city': 'Shanghai',
      'x-real-ip': '198.51.100.99',
      'x-vercel-ip-country': 'US',
      'x-vercel-ip-country-region': 'CA',
      'x-vercel-ip-city': 'San Jose',
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { sessionId: string };

    const createdAt = new Date(TIMESTAMP * 1000);
    const directSessionId = uuid(
      WEBSITE_ID,
      '198.51.100.99',
      USER_AGENT,
      getSalt(undefined, createdAt),
      '',
    );

    expect(body.sessionId).toBe(directSessionId);
    expect(createSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: directSessionId,
        country: 'US',
        region: 'US-CA',
        city: 'San Jose',
      }),
    );
    expect(saveEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: directSessionId,
        country: 'US',
        region: 'US-CA',
        city: 'San Jose',
      }),
    );
  });

  test('ignores client payload.ip and payload.userAgent on authenticated proxy requests without falling back to maxmind', async () => {
    vi.stubEnv('UMAMI_PROXY_SECRET', 'shared-proxy-secret');

    const response = await sendEventRequest(
      {
        'x-umami-proxy-secret': 'shared-proxy-secret',
        'x-umami-proxy-ip': '203.0.113.77',
        'x-umami-proxy-country': 'CN',
        'x-umami-proxy-region': 'SH',
        'x-umami-proxy-city': 'Shanghai',
        'x-real-ip': '198.51.100.99',
        'x-vercel-ip-country': 'US',
        'x-vercel-ip-country-region': 'CA',
        'x-vercel-ip-city': 'San Jose',
      },
      {
        ip: '6.6.6.6',
        userAgent: 'SpoofedBot/1.0',
      },
    );

    expect(response.status).toBe(200);
    expect(maxmindOpenMock).not.toHaveBeenCalled();
    expect(isbotMock).toHaveBeenCalledWith(USER_AGENT);

    const body = (await response.json()) as { sessionId: string };
    const createdAt = new Date(TIMESTAMP * 1000);
    const expectedSessionId = uuid(
      WEBSITE_ID,
      '203.0.113.77',
      USER_AGENT,
      getSalt(undefined, createdAt),
      '',
    );
    const spoofedSessionId = uuid(
      WEBSITE_ID,
      '6.6.6.6',
      'SpoofedBot/1.0',
      getSalt(undefined, createdAt),
      '',
    );

    expect(body.sessionId).toBe(expectedSessionId);
    expect(body.sessionId).not.toBe(spoofedSessionId);
    expect(createSessionMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expectedSessionId,
        country: 'CN',
        region: 'CN-SH',
        city: 'Shanghai',
      }),
    );
    expect(saveEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: expectedSessionId,
        country: 'CN',
        region: 'CN-SH',
        city: 'Shanghai',
      }),
    );
  });
});
