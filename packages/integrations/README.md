# @vertebra/integrations

Built-in third-party integrations for the Vertebra workflow engine with OAuth support.

## Built-in Integrations

- **Slack** — Send messages to channels
- **Email** — Send emails via SMTP
- **Webhook** — HTTP POST to external URLs

## Usage

```typescript
import { defineIntegration } from '@vertebra/integrations';

const slackIntegration = defineIntegration({
  name: 'slack',
  displayName: 'Slack',
  auth: {
    type: 'oauth2',
    authorizationUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    scopes: ['chat:write', 'channels:read'],
  },
  actions: {
    send_message: {
      description: 'Send a message to a Slack channel',
      input: {
        channel: { type: 'string' },
        text: { type: 'string' },
      },
      execute: async (input, auth) => { /* ... */ },
    },
  },
});
```
