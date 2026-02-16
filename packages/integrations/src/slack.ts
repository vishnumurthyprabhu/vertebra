// Slack integration — send messages and list channels via the Slack Web API.

import {
  defineIntegration,
  type IntegrationActionContext,
  type IntegrationDefinition,
} from '@vertebra/core';

/** Shape returned by Slack API responses. */
interface SlackApiResponse {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

/**
 * Make an authenticated call to the Slack Web API and validate the response.
 */
async function callSlack(
  url: string,
  ctx: IntegrationActionContext,
  body?: Record<string, unknown>,
): Promise<SlackApiResponse> {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${ctx.accessToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  if (!response.ok) {
    throw new Error(
      `Slack API request to ${url} failed with HTTP ${response.status}: ${response.statusText}`,
    );
  }

  const data = (await response.json()) as SlackApiResponse;

  if (!data.ok) {
    throw new Error(`Slack API error: ${data.error ?? 'unknown_error'}`);
  }

  return data;
}

/** Slack integration definition with send_message and list_channels actions. */
export const slack: IntegrationDefinition = defineIntegration({
  name: 'slack',
  displayName: 'Slack',
  description:
    'Send messages and read channels via the Slack Web API.',
  icon: 'slack',
  auth: {
    type: 'oauth2',
    config: {
      clientId: '',
      clientSecret: '',
      authorizationUrl: 'https://slack.com/oauth/v2/authorize',
      tokenUrl: 'https://slack.com/api/oauth.v2.access',
      scopes: ['chat:write', 'channels:read'],
    },
  },
  actions: {
    send_message: {
      description: 'Send a message to a Slack channel or thread.',
      input: {
        type: 'object',
        properties: {
          channel: { type: 'string', description: 'Channel ID to post to.' },
          text: { type: 'string', description: 'Message text.' },
          thread_ts: {
            type: 'string',
            description: 'Optional thread timestamp to reply in a thread.',
          },
        },
        required: ['channel', 'text'],
      },
      async execute(input: unknown, ctx: IntegrationActionContext) {
        const { channel, text, thread_ts } = input as {
          channel: string;
          text: string;
          thread_ts?: string;
        };

        const body: Record<string, unknown> = { channel, text };
        if (thread_ts) {
          body.thread_ts = thread_ts;
        }

        return callSlack(
          'https://slack.com/api/chat.postMessage',
          ctx,
          body,
        );
      },
    },

    list_channels: {
      description: 'List public channels visible to the authenticated user.',
      input: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: 'Maximum number of channels to return (default 100).',
          },
        },
      },
      async execute(input: unknown, ctx: IntegrationActionContext) {
        const { limit } = (input ?? {}) as { limit?: number };
        const params = new URLSearchParams();
        if (limit !== undefined) {
          params.set('limit', String(limit));
        }

        const url = `https://slack.com/api/conversations.list${params.toString() ? `?${params.toString()}` : ''}`;
        return callSlack(url, ctx);
      },
    },
  },
});
