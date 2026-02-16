// Webhook integration — make HTTP POST and GET requests to arbitrary URLs.

import {
  defineIntegration,
  type IntegrationActionContext,
  type IntegrationDefinition,
} from '@vertebra/core';

/** Default timeout for webhook requests in milliseconds. */
const DEFAULT_TIMEOUT_MS = 30_000;

/** The shape returned by webhook actions. */
export interface WebhookResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/**
 * Execute an HTTP request with an optional timeout via AbortController.
 */
async function executeRequest(
  url: string,
  method: 'GET' | 'POST',
  ctx: IntegrationActionContext,
  options: {
    headers?: Record<string, string>;
    body?: unknown;
    timeout_ms?: number;
  } = {},
): Promise<WebhookResponse> {
  const timeout = options.timeout_ms ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const requestHeaders: Record<string, string> = {
      ...(ctx.accessToken
        ? { Authorization: `Bearer ${ctx.accessToken}` }
        : {}),
      ...(options.headers ?? {}),
    };

    const fetchOptions: RequestInit = {
      method,
      headers: requestHeaders,
      signal: controller.signal,
    };

    if (method === 'POST' && options.body !== undefined) {
      fetchOptions.body = JSON.stringify(options.body);
      requestHeaders['Content-Type'] ??= 'application/json';
    }

    const response = await fetch(url, fetchOptions);
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });

    let responseBody: unknown;
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      responseBody = await response.json();
    } else {
      responseBody = await response.text();
    }

    return {
      status: response.status,
      headers: responseHeaders,
      body: responseBody,
    };
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error(`Webhook request to ${url} timed out after ${timeout}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Webhook integration definition with post and get actions. */
export const webhook: IntegrationDefinition = defineIntegration({
  name: 'webhook',
  displayName: 'Webhook',
  description:
    'Make HTTP requests to configurable URLs with optional bearer token auth.',
  icon: 'webhook',
  auth: {
    type: 'oauth2',
    config: {
      clientId: '',
      clientSecret: '',
      authorizationUrl: '',
      tokenUrl: '',
      scopes: [],
    },
  },
  actions: {
    post: {
      description: 'Send an HTTP POST request to a URL.',
      input: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Target URL.' },
          headers: {
            type: 'object',
            description: 'Optional extra HTTP headers.',
          },
          body: { description: 'Request body (will be JSON-serialized).' },
          timeout_ms: {
            type: 'number',
            description: 'Request timeout in milliseconds (default 30 000).',
          },
        },
        required: ['url'],
      },
      async execute(input: unknown, ctx: IntegrationActionContext) {
        const { url, headers, body, timeout_ms } = input as {
          url: string;
          headers?: Record<string, string>;
          body?: unknown;
          timeout_ms?: number;
        };

        return executeRequest(url, 'POST', ctx, {
          headers,
          body,
          timeout_ms,
        });
      },
    },

    get: {
      description: 'Send an HTTP GET request to a URL.',
      input: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Target URL.' },
          headers: {
            type: 'object',
            description: 'Optional extra HTTP headers.',
          },
          timeout_ms: {
            type: 'number',
            description: 'Request timeout in milliseconds (default 30 000).',
          },
        },
        required: ['url'],
      },
      async execute(input: unknown, ctx: IntegrationActionContext) {
        const { url, headers, timeout_ms } = input as {
          url: string;
          headers?: Record<string, string>;
          timeout_ms?: number;
        };

        return executeRequest(url, 'GET', ctx, { headers, timeout_ms });
      },
    },
  },
});
