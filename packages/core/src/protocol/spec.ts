/**
 * ProtocolSpecification — provides a machine-readable description of the
 * entire Vertebra HTTP API surface.
 *
 * Covers all endpoints from:
 * - VertebraRouter (8 endpoints)
 * - WorkflowAPIRouter (7 endpoints)
 * - IntegrationHubRouter (7 endpoints)
 *
 * @module protocol
 */

import type { EndpointDefinition } from './types.js';

// ---------------------------------------------------------------------------
// Schema helpers (JSON-Schema-style objects used in endpoint definitions
// and the generated OpenAPI spec)
// ---------------------------------------------------------------------------

const errorSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    error: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        details: {},
      },
      required: ['code', 'message'],
    },
  },
  required: ['error'],
};

const workflowSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    userId: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string' },
    definition: { type: 'string' },
    status: { type: 'string', enum: ['draft', 'active', 'paused', 'archived'] },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
  required: ['id', 'userId', 'name', 'description', 'definition', 'status', 'createdAt', 'updatedAt'],
};

const executionSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    workflowId: { type: 'string' },
    status: { type: 'string' },
    triggerData: { type: 'object' },
    result: {},
    error: { type: 'string' },
    startedAt: { type: 'string', format: 'date-time' },
    completedAt: { type: 'string', format: 'date-time' },
  },
  required: ['id', 'workflowId', 'status', 'startedAt'],
};

const paginatedListSchema = (itemSchema: Record<string, unknown>): Record<string, unknown> => ({
  type: 'object',
  properties: {
    data: { type: 'array', items: itemSchema },
    total: { type: 'number' },
    limit: { type: 'number' },
    offset: { type: 'number' },
  },
  required: ['data', 'total', 'limit', 'offset'],
});

const integrationInfoSchema: Record<string, unknown> = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    displayName: { type: 'string' },
    description: { type: 'string' },
    icon: { type: 'string' },
    authType: { type: 'string' },
    scopes: { type: 'array', items: { type: 'string' } },
    connected: { type: 'boolean' },
  },
  required: ['name', 'displayName', 'description', 'authType', 'scopes', 'connected'],
};

// ---------------------------------------------------------------------------
// ProtocolSpecification
// ---------------------------------------------------------------------------

/**
 * Provides a complete, machine-readable description of the Vertebra HTTP API.
 *
 * Use {@link getEndpoints} for a flat list of endpoint definitions, or
 * {@link generateOpenAPISpec} for a full OpenAPI 3.0 specification object.
 */
export class ProtocolSpecification {
  /**
   * Returns all endpoint definitions across all three routers.
   *
   * The returned array contains 22 endpoints:
   * - 8 from VertebraRouter (workflow CRUD + execution CRUD)
   * - 7 from WorkflowAPIRouter (generate, refine, accept, permissions, workflow executions)
   * - 7 from IntegrationHubRouter (integrations, OAuth, health)
   */
  getEndpoints(): EndpointDefinition[] {
    return [
      // =================================================================
      // VertebraRouter (8 endpoints)
      // =================================================================
      {
        method: 'POST',
        path: '/workflows',
        description: 'Create a new workflow',
        requestBody: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            definition: {},
            userId: { type: 'string' },
          },
          required: ['name', 'definition', 'userId'],
        },
        responseBody: workflowSchema,
        auth: 'optional',
      },
      {
        method: 'GET',
        path: '/workflows',
        description: 'List workflows with pagination',
        responseBody: paginatedListSchema(workflowSchema),
        auth: 'optional',
      },
      {
        method: 'GET',
        path: '/workflows/:id',
        description: 'Get a single workflow by ID',
        responseBody: workflowSchema,
        auth: 'optional',
      },
      {
        method: 'PATCH',
        path: '/workflows/:id',
        description: 'Update a workflow (status, definition, name, description)',
        requestBody: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            definition: {},
            status: { type: 'string', enum: ['draft', 'active', 'paused', 'archived'] },
          },
        },
        responseBody: workflowSchema,
        auth: 'optional',
      },
      {
        method: 'DELETE',
        path: '/workflows/:id',
        description: 'Delete a workflow',
        responseBody: {
          type: 'object',
          properties: {
            deleted: { type: 'boolean' },
            id: { type: 'string' },
          },
          required: ['deleted', 'id'],
        },
        auth: 'optional',
      },
      {
        method: 'POST',
        path: '/workflows/:id/execute',
        description: 'Trigger execution of a workflow',
        requestBody: {
          type: 'object',
          properties: {
            triggerData: { type: 'object' },
            userId: { type: 'string' },
          },
        },
        responseBody: executionSchema,
        auth: 'optional',
      },
      {
        method: 'GET',
        path: '/executions',
        description: 'List executions with optional workflowId filter and pagination',
        responseBody: paginatedListSchema(executionSchema),
        auth: 'optional',
      },
      {
        method: 'GET',
        path: '/executions/:id',
        description: 'Get a single execution with its events',
        responseBody: {
          ...executionSchema,
          properties: {
            ...(executionSchema.properties as Record<string, unknown>),
            events: { type: 'array', items: { type: 'object' } },
          },
        },
        auth: 'optional',
      },

      // =================================================================
      // WorkflowAPIRouter (7 endpoints)
      // =================================================================
      {
        method: 'POST',
        path: '/workflows/generate',
        description: 'Generate a workflow from a natural language description',
        requestBody: {
          type: 'object',
          properties: {
            description: { type: 'string' },
            sessionId: { type: 'string' },
          },
          required: ['description'],
        },
        responseBody: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            description: {},
            state: {},
          },
          required: ['sessionId', 'description', 'state'],
        },
        auth: 'optional',
      },
      {
        method: 'POST',
        path: '/workflows/generate/refine',
        description: 'Refine a previously generated workflow description',
        requestBody: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            feedback: { type: 'string' },
          },
          required: ['sessionId', 'feedback'],
        },
        responseBody: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            description: {},
            state: {},
          },
          required: ['sessionId', 'description', 'state'],
        },
        auth: 'optional',
      },
      {
        method: 'POST',
        path: '/workflows/generate/accept',
        description: 'Accept the current description and generate WDL',
        requestBody: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
          },
          required: ['sessionId'],
        },
        responseBody: {
          type: 'object',
          properties: {
            sessionId: { type: 'string' },
            wdl: {},
            description: {},
            state: {},
            validation: {
              type: 'object',
              properties: {
                valid: { type: 'boolean' },
                stage: { type: 'string' },
                errors: { type: 'array' },
              },
            },
          },
          required: ['sessionId', 'wdl', 'description', 'state'],
        },
        auth: 'optional',
      },
      {
        method: 'GET',
        path: '/workflows/:id/permissions',
        description: 'List permission grants for a workflow',
        responseBody: {
          type: 'object',
          properties: {
            data: { type: 'array' },
            workflowId: { type: 'string' },
          },
          required: ['data', 'workflowId'],
        },
        auth: 'optional',
      },
      {
        method: 'POST',
        path: '/workflows/:id/permissions/grant',
        description: 'Grant a permission for a user on a workflow',
        requestBody: {
          type: 'object',
          properties: {
            userId: { type: 'string' },
            permission: { type: 'string' },
            grantedBy: { type: 'string' },
          },
          required: ['userId', 'permission', 'grantedBy'],
        },
        responseBody: {
          type: 'object',
          description: 'The created permission grant record',
        },
        auth: 'optional',
      },
      {
        method: 'POST',
        path: '/workflows/:id/permissions/revoke',
        description: 'Revoke a permission for a user on a workflow',
        requestBody: {
          type: 'object',
          properties: {
            userId: { type: 'string' },
            permission: { type: 'string' },
          },
          required: ['userId', 'permission'],
        },
        responseBody: {
          type: 'object',
          properties: {
            revoked: { type: 'boolean' },
            userId: { type: 'string' },
            workflowId: { type: 'string' },
            permission: { type: 'string' },
          },
          required: ['revoked', 'userId', 'workflowId', 'permission'],
        },
        auth: 'optional',
      },
      {
        method: 'GET',
        path: '/workflows/:id/executions',
        description: 'List executions for a specific workflow with pagination',
        responseBody: {
          ...paginatedListSchema(executionSchema),
          properties: {
            ...(paginatedListSchema(executionSchema).properties as Record<string, unknown>),
            workflowId: { type: 'string' },
          },
        },
        auth: 'optional',
      },

      // =================================================================
      // IntegrationHubRouter (7 endpoints)
      // =================================================================
      {
        method: 'GET',
        path: '/health',
        description: 'Hub health check',
        responseBody: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            timestamp: { type: 'string', format: 'date-time' },
          },
          required: ['status', 'timestamp'],
        },
        auth: 'required',
        rateLimit: { requests: 60, windowMs: 60_000 },
      },
      {
        method: 'GET',
        path: '/integrations',
        description: 'List available integrations',
        responseBody: {
          type: 'object',
          properties: {
            data: { type: 'array', items: integrationInfoSchema },
          },
          required: ['data'],
        },
        auth: 'required',
        rateLimit: { requests: 60, windowMs: 60_000 },
      },
      {
        method: 'GET',
        path: '/integrations/:name',
        description: 'Get integration details by name',
        responseBody: integrationInfoSchema,
        auth: 'required',
        rateLimit: { requests: 60, windowMs: 60_000 },
      },
      {
        method: 'POST',
        path: '/integrations/:name/oauth/initiate',
        description: 'Initiate an OAuth authorization flow for an integration',
        responseBody: {
          type: 'object',
          properties: {
            authorizationUrl: { type: 'string', format: 'uri' },
            state: { type: 'string' },
          },
          required: ['authorizationUrl', 'state'],
        },
        auth: 'required',
        rateLimit: { requests: 10, windowMs: 60_000 },
      },
      {
        method: 'GET',
        path: '/integrations/:name/oauth/callback',
        description: 'Handle OAuth provider callback (redirect target)',
        responseBody: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            integrationName: { type: 'string' },
            userId: { type: 'string' },
            error: { type: 'string' },
          },
          required: ['success', 'integrationName', 'userId'],
        },
        auth: 'none',
      },
      {
        method: 'POST',
        path: '/integrations/:name/oauth/refresh',
        description: 'Force refresh an OAuth token for an integration',
        responseBody: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            integrationName: { type: 'string' },
            userId: { type: 'string' },
          },
          required: ['success', 'integrationName', 'userId'],
        },
        auth: 'required',
        rateLimit: { requests: 10, windowMs: 60_000 },
      },
      {
        method: 'DELETE',
        path: '/integrations/:name/disconnect',
        description: 'Remove stored tokens and disconnect an integration',
        responseBody: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            integrationName: { type: 'string' },
            userId: { type: 'string' },
          },
          required: ['success', 'integrationName', 'userId'],
        },
        auth: 'required',
        rateLimit: { requests: 10, windowMs: 60_000 },
      },
    ];
  }

  /**
   * Generate an OpenAPI 3.0 specification object covering all Vertebra
   * endpoints.
   *
   * The returned object is a plain JSON-serialisable object conforming to
   * the OpenAPI 3.0.3 structure.
   */
  generateOpenAPISpec(): Record<string, unknown> {
    const endpoints = this.getEndpoints();
    const paths: Record<string, Record<string, unknown>> = {};

    for (const ep of endpoints) {
      // Convert `:param` to `{param}` for OpenAPI path syntax
      const openApiPath = ep.path.replace(/:([a-zA-Z_]+)/g, '{$1}');

      if (!paths[openApiPath]) {
        paths[openApiPath] = {};
      }

      const method = ep.method.toLowerCase();

      const operation: Record<string, unknown> = {
        summary: ep.description,
        operationId: this.#buildOperationId(ep.method, ep.path),
        responses: {
          '200': {
            description: 'Successful response',
            content: {
              'application/json': {
                schema: ep.responseBody,
              },
            },
          },
          '400': {
            description: 'Bad request',
            content: {
              'application/json': {
                schema: errorSchema,
              },
            },
          },
          '404': {
            description: 'Resource not found',
            content: {
              'application/json': {
                schema: errorSchema,
              },
            },
          },
          '500': {
            description: 'Internal server error',
            content: {
              'application/json': {
                schema: errorSchema,
              },
            },
          },
        },
      };

      // Add security requirement
      if (ep.auth === 'required') {
        operation.security = [{ BearerAuth: [] }];
      } else if (ep.auth === 'optional') {
        operation.security = [{ BearerAuth: [] }, {}];
      }

      // Add rate limit extension
      if (ep.rateLimit) {
        operation['x-rate-limit'] = ep.rateLimit;
      }

      // Add request body if present
      if (ep.requestBody) {
        operation.requestBody = {
          required: true,
          content: {
            'application/json': {
              schema: ep.requestBody,
            },
          },
        };
      }

      // Extract path parameters
      const pathParams = ep.path.match(/:([a-zA-Z_]+)/g);
      if (pathParams) {
        operation.parameters = pathParams.map((p) => ({
          name: p.slice(1),
          in: 'path',
          required: true,
          schema: { type: 'string' },
        }));
      }

      paths[openApiPath][method] = operation;
    }

    return {
      openapi: '3.0.3',
      info: {
        title: 'Vertebra Engine API',
        description:
          'HTTP API for the Vertebra durable workflow engine. Covers workflow CRUD, execution management, LLM-powered workflow generation, permission management, and integration hub operations.',
        version: '1.0.0',
      },
      servers: [
        {
          url: '{baseUrl}',
          variables: {
            baseUrl: {
              default: 'http://localhost:3000',
              description: 'Base URL for the Vertebra API',
            },
          },
        },
      ],
      paths,
      components: {
        securitySchemes: {
          BearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description:
              'API key authentication. Keys are generated via APIKeyManager and have the format `vbr_<uuid>`.',
          },
        },
        schemas: {
          Error: errorSchema,
          Workflow: workflowSchema,
          Execution: executionSchema,
          IntegrationInfo: integrationInfoSchema,
        },
      },
    };
  }

  /**
   * Build a camelCase operation ID from method + path.
   */
  #buildOperationId(method: string, path: string): string {
    const parts = path
      .replace(/:/g, '')
      .split('/')
      .filter(Boolean)
      .map((p, i) => (i === 0 ? p : p.charAt(0).toUpperCase() + p.slice(1)));
    const prefix = method.toLowerCase();
    return prefix + parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
  }
}
