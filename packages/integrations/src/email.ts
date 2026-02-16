// Email integration — send emails via a pluggable SMTP transport abstraction.

import {
  defineIntegration,
  type IntegrationActionContext,
  type IntegrationDefinition,
} from '@vertebra/core';

// ---------------------------------------------------------------------------
// SMTP transport abstraction
// ---------------------------------------------------------------------------

/** Options passed to the SMTP transport's send method. */
export interface SmtpSendOptions {
  to: string[];
  subject: string;
  body: string;
  html: boolean;
}

/** Pluggable transport that the email integration delegates to. */
export interface SmtpTransport {
  send(options: SmtpSendOptions): Promise<{ messageId: string }>;
}

/**
 * Default no-op transport used when no real transport is provided.
 * Returns a deterministic mock message ID — useful for testing.
 */
export const noopTransport: SmtpTransport = {
  async send() {
    return { messageId: 'noop-message-id' };
  },
};

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create an email integration definition backed by the given SMTP transport.
 *
 * @param transport - An object implementing {@link SmtpTransport}. Defaults to
 *   a no-op transport that returns a mock message ID.
 */
export function createEmailIntegration(
  transport: SmtpTransport = noopTransport,
): IntegrationDefinition {
  return defineIntegration({
    name: 'email',
    displayName: 'Email',
    description: 'Send emails via SMTP.',
    icon: 'email',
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
      send: {
        description: 'Send an email message.',
        input: {
          type: 'object',
          properties: {
            to: {
              oneOf: [
                { type: 'string' },
                { type: 'array', items: { type: 'string' } },
              ],
              description: 'Recipient email address(es).',
            },
            subject: { type: 'string', description: 'Email subject line.' },
            body: { type: 'string', description: 'Email body content.' },
            html: {
              type: 'boolean',
              description: 'Whether the body is HTML (default false).',
            },
          },
          required: ['to', 'subject', 'body'],
        },
        async execute(input: unknown, _ctx: IntegrationActionContext) {
          const { to, subject, body, html } = input as {
            to: string | string[];
            subject: string;
            body: string;
            html?: boolean;
          };

          const recipients = Array.isArray(to) ? to : [to];

          const result = await transport.send({
            to: recipients,
            subject,
            body,
            html: html ?? false,
          });

          return result;
        },
      },
    },
  });
}

/** Default email integration using the no-op transport. */
export const email: IntegrationDefinition = createEmailIntegration();
