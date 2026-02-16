// @vertebra/integrations - entry point

export { slack } from './slack.js';
export { email, createEmailIntegration, noopTransport } from './email.js';
export type { SmtpTransport, SmtpSendOptions } from './email.js';
export { webhook } from './webhook.js';
export type { WebhookResponse } from './webhook.js';
