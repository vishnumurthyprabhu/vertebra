/**
 * Tests for built-in integrations: Slack, Email, Webhook.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { IntegrationActionContext } from '@vertebra/core';
import { slack } from '../slack.js';
import { email, createEmailIntegration, type SmtpTransport } from '../email.js';
import { webhook } from '../webhook.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCtx(overrides: Partial<IntegrationActionContext> = {}): IntegrationActionContext {
  return {
    userId: 'user-1',
    workflowId: 'wf-1',
    executionId: 'exec-1',
    stepId: 'step-1',
    accessToken: 'xoxb-test-token',
    ...overrides,
  };
}

/** Convenience helper to create a mock Response. */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ---------------------------------------------------------------------------
// Slack
// ---------------------------------------------------------------------------

describe('Slack integration', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should have a valid definition', () => {
    expect(slack.name).toBe('slack');
    expect(slack.displayName).toBe('Slack');
    expect(slack.auth.type).toBe('oauth2');
    expect(slack.auth.config.scopes).toContain('chat:write');
    expect(slack.auth.config.scopes).toContain('channels:read');
    expect(slack.actions).toHaveProperty('send_message');
    expect(slack.actions).toHaveProperty('list_channels');
  });

  it('send_message should POST to Slack API', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, ts: '1234.5678', channel: 'C123' }),
    );
    vi.stubGlobal('fetch', mockFetch);

    const result = await slack.actions.send_message.execute(
      { channel: 'C123', text: 'hello' },
      makeCtx(),
    );

    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, opts] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://slack.com/api/chat.postMessage');
    expect(opts.method).toBe('POST');
    expect(opts.headers).toHaveProperty('Authorization', 'Bearer xoxb-test-token');
    expect(JSON.parse(opts.body as string)).toEqual({ channel: 'C123', text: 'hello' });
    expect(result).toHaveProperty('ok', true);
  });

  it('send_message should include thread_ts when provided', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, ts: '1234.5678' }),
    );
    vi.stubGlobal('fetch', mockFetch);

    await slack.actions.send_message.execute(
      { channel: 'C123', text: 'reply', thread_ts: '1111.2222' },
      makeCtx(),
    );

    const body = JSON.parse((mockFetch.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.thread_ts).toBe('1111.2222');
  });

  it('send_message should throw on Slack API error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ ok: false, error: 'channel_not_found' })),
    );

    await expect(
      slack.actions.send_message.execute({ channel: 'C999', text: 'hi' }, makeCtx()),
    ).rejects.toThrow('channel_not_found');
  });

  it('send_message should throw on HTTP error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('', { status: 500, statusText: 'Internal Server Error' })),
    );

    await expect(
      slack.actions.send_message.execute({ channel: 'C123', text: 'hi' }, makeCtx()),
    ).rejects.toThrow('HTTP 500');
  });

  it('list_channels should GET from Slack API', async () => {
    const channels = [{ id: 'C1', name: 'general' }];
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, channels }),
    );
    vi.stubGlobal('fetch', mockFetch);

    const result = await slack.actions.list_channels.execute({}, makeCtx());

    expect(mockFetch).toHaveBeenCalledOnce();
    const [url] = mockFetch.mock.calls[0] as [string];
    expect(url).toBe('https://slack.com/api/conversations.list');
    expect(result).toHaveProperty('channels');
  });

  it('list_channels should pass limit param', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({ ok: true, channels: [] }),
    );
    vi.stubGlobal('fetch', mockFetch);

    await slack.actions.list_channels.execute({ limit: 5 }, makeCtx());

    const [url] = mockFetch.mock.calls[0] as [string];
    expect(url).toContain('limit=5');
  });
});

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

describe('Email integration', () => {
  it('should have a valid definition', () => {
    expect(email.name).toBe('email');
    expect(email.displayName).toBe('Email');
    expect(email.auth.type).toBe('oauth2');
    expect(email.actions).toHaveProperty('send');
  });

  it('send should delegate to the transport', async () => {
    const transport: SmtpTransport = {
      send: vi.fn().mockResolvedValue({ messageId: 'msg-42' }),
    };
    const emailDef = createEmailIntegration(transport);

    const result = await emailDef.actions.send.execute(
      { to: 'alice@example.com', subject: 'Hi', body: 'Hello' },
      makeCtx(),
    );

    expect(transport.send).toHaveBeenCalledWith({
      to: ['alice@example.com'],
      subject: 'Hi',
      body: 'Hello',
      html: false,
    });
    expect(result).toEqual({ messageId: 'msg-42' });
  });

  it('send should normalize array recipients', async () => {
    const transport: SmtpTransport = {
      send: vi.fn().mockResolvedValue({ messageId: 'msg-43' }),
    };
    const emailDef = createEmailIntegration(transport);

    await emailDef.actions.send.execute(
      { to: ['a@b.com', 'c@d.com'], subject: 'S', body: 'B', html: true },
      makeCtx(),
    );

    expect(transport.send).toHaveBeenCalledWith({
      to: ['a@b.com', 'c@d.com'],
      subject: 'S',
      body: 'B',
      html: true,
    });
  });

  it('default noop transport should return a message id', async () => {
    const result = await email.actions.send.execute(
      { to: 'test@test.com', subject: 'S', body: 'B' },
      makeCtx(),
    );

    expect(result).toEqual({ messageId: 'noop-message-id' });
  });
});

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------

describe('Webhook integration', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should have a valid definition', () => {
    expect(webhook.name).toBe('webhook');
    expect(webhook.displayName).toBe('Webhook');
    expect(webhook.auth.type).toBe('oauth2');
    expect(webhook.actions).toHaveProperty('post');
    expect(webhook.actions).toHaveProperty('get');
  });

  it('post should send a POST request and return status/headers/body', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({ result: 'ok' }, 201),
    );
    vi.stubGlobal('fetch', mockFetch);

    const result = (await webhook.actions.post.execute(
      { url: 'https://example.com/hook', body: { foo: 1 } },
      makeCtx(),
    )) as { status: number; headers: Record<string, string>; body: unknown };

    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, opts] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://example.com/hook');
    expect(opts.method).toBe('POST');
    expect(result.status).toBe(201);
    expect(result.body).toEqual({ result: 'ok' });
    expect(result.headers).toHaveProperty('content-type');
  });

  it('post should include custom headers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ ok: true })),
    );

    await webhook.actions.post.execute(
      { url: 'https://example.com', headers: { 'X-Custom': 'val' } },
      makeCtx(),
    );

    const opts = (vi.mocked(fetch).mock.calls[0] as [string, RequestInit])[1];
    expect((opts.headers as Record<string, string>)['X-Custom']).toBe('val');
  });

  it('get should send a GET request', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      jsonResponse({ data: [1, 2, 3] }),
    );
    vi.stubGlobal('fetch', mockFetch);

    const result = (await webhook.actions.get.execute(
      { url: 'https://example.com/api' },
      makeCtx(),
    )) as { status: number; body: unknown };

    const [url, opts] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://example.com/api');
    expect(opts.method).toBe('GET');
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ data: [1, 2, 3] });
  });

  it('get should handle text responses', async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response('plain text', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      }),
    );
    vi.stubGlobal('fetch', mockFetch);

    const result = (await webhook.actions.get.execute(
      { url: 'https://example.com/text' },
      makeCtx(),
    )) as { body: unknown };

    expect(result.body).toBe('plain text');
  });

  it('should throw on timeout', async () => {
    // Simulate a request that never resolves until abort
    const mockFetch = vi.fn().mockImplementation(
      (_url: string, opts: RequestInit) =>
        new Promise((_resolve, reject) => {
          opts.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );
    vi.stubGlobal('fetch', mockFetch);

    await expect(
      webhook.actions.post.execute(
        { url: 'https://example.com/slow', timeout_ms: 10 },
        makeCtx(),
      ),
    ).rejects.toThrow('timed out after 10ms');
  });
});
