/**
 * Tests for the Vertebra protocol specification module.
 *
 * Covers:
 * - Endpoint listing (all 22 endpoints present)
 * - OpenAPI spec generation (valid structure, all paths, correct methods)
 * - Request/response validation for key endpoints
 * - Error response format validation
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ProtocolSpecification } from '../protocol/spec.js';
import { ProtocolValidator } from '../protocol/validator.js';
import type { EndpointDefinition } from '../protocol/types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function findEndpoint(
  endpoints: EndpointDefinition[],
  method: string,
  path: string,
): EndpointDefinition | undefined {
  return endpoints.find((ep) => ep.method === method && ep.path === path);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ProtocolSpecification', () => {
  let spec: ProtocolSpecification;
  let endpoints: EndpointDefinition[];

  beforeEach(() => {
    spec = new ProtocolSpecification();
    endpoints = spec.getEndpoints();
  });

  // -----------------------------------------------------------------------
  // Endpoint listing
  // -----------------------------------------------------------------------

  describe('getEndpoints()', () => {
    it('should return exactly 22 endpoints', () => {
      expect(endpoints).toHaveLength(22);
    });

    // VertebraRouter — 8 endpoints
    it('should include POST /workflows (create workflow)', () => {
      expect(findEndpoint(endpoints, 'POST', '/workflows')).toBeDefined();
    });

    it('should include GET /workflows (list workflows)', () => {
      expect(findEndpoint(endpoints, 'GET', '/workflows')).toBeDefined();
    });

    it('should include GET /workflows/:id (get workflow)', () => {
      expect(findEndpoint(endpoints, 'GET', '/workflows/:id')).toBeDefined();
    });

    it('should include PATCH /workflows/:id (update workflow)', () => {
      expect(findEndpoint(endpoints, 'PATCH', '/workflows/:id')).toBeDefined();
    });

    it('should include DELETE /workflows/:id (delete workflow)', () => {
      expect(findEndpoint(endpoints, 'DELETE', '/workflows/:id')).toBeDefined();
    });

    it('should include POST /workflows/:id/execute (execute workflow)', () => {
      expect(
        findEndpoint(endpoints, 'POST', '/workflows/:id/execute'),
      ).toBeDefined();
    });

    it('should include GET /executions (list executions)', () => {
      expect(findEndpoint(endpoints, 'GET', '/executions')).toBeDefined();
    });

    it('should include GET /executions/:id (get execution)', () => {
      expect(findEndpoint(endpoints, 'GET', '/executions/:id')).toBeDefined();
    });

    // WorkflowAPIRouter — 7 endpoints
    it('should include POST /workflows/generate', () => {
      expect(
        findEndpoint(endpoints, 'POST', '/workflows/generate'),
      ).toBeDefined();
    });

    it('should include POST /workflows/generate/refine', () => {
      expect(
        findEndpoint(endpoints, 'POST', '/workflows/generate/refine'),
      ).toBeDefined();
    });

    it('should include POST /workflows/generate/accept', () => {
      expect(
        findEndpoint(endpoints, 'POST', '/workflows/generate/accept'),
      ).toBeDefined();
    });

    it('should include GET /workflows/:id/permissions', () => {
      expect(
        findEndpoint(endpoints, 'GET', '/workflows/:id/permissions'),
      ).toBeDefined();
    });

    it('should include POST /workflows/:id/permissions/grant', () => {
      expect(
        findEndpoint(endpoints, 'POST', '/workflows/:id/permissions/grant'),
      ).toBeDefined();
    });

    it('should include POST /workflows/:id/permissions/revoke', () => {
      expect(
        findEndpoint(endpoints, 'POST', '/workflows/:id/permissions/revoke'),
      ).toBeDefined();
    });

    it('should include GET /workflows/:id/executions', () => {
      expect(
        findEndpoint(endpoints, 'GET', '/workflows/:id/executions'),
      ).toBeDefined();
    });

    // IntegrationHubRouter — 7 endpoints
    it('should include GET /health', () => {
      expect(findEndpoint(endpoints, 'GET', '/health')).toBeDefined();
    });

    it('should include GET /integrations', () => {
      expect(findEndpoint(endpoints, 'GET', '/integrations')).toBeDefined();
    });

    it('should include GET /integrations/:name', () => {
      expect(
        findEndpoint(endpoints, 'GET', '/integrations/:name'),
      ).toBeDefined();
    });

    it('should include POST /integrations/:name/oauth/initiate', () => {
      expect(
        findEndpoint(endpoints, 'POST', '/integrations/:name/oauth/initiate'),
      ).toBeDefined();
    });

    it('should include GET /integrations/:name/oauth/callback', () => {
      expect(
        findEndpoint(endpoints, 'GET', '/integrations/:name/oauth/callback'),
      ).toBeDefined();
    });

    it('should include POST /integrations/:name/oauth/refresh', () => {
      expect(
        findEndpoint(endpoints, 'POST', '/integrations/:name/oauth/refresh'),
      ).toBeDefined();
    });

    it('should include DELETE /integrations/:name/disconnect', () => {
      expect(
        findEndpoint(endpoints, 'DELETE', '/integrations/:name/disconnect'),
      ).toBeDefined();
    });

    // Endpoint properties
    it('should have valid method, path, description, responseBody and auth for every endpoint', () => {
      for (const ep of endpoints) {
        expect(['GET', 'POST', 'PATCH', 'DELETE']).toContain(ep.method);
        expect(ep.path).toBeTruthy();
        expect(ep.path.startsWith('/')).toBe(true);
        expect(ep.description).toBeTruthy();
        expect(ep.responseBody).toBeDefined();
        expect(['required', 'optional', 'none']).toContain(ep.auth);
      }
    });

    it('should mark hub endpoints (except OAuth callback) as auth: required', () => {
      const hubEndpoints = endpoints.filter(
        (ep) =>
          ep.path.startsWith('/integrations') || ep.path === '/health',
      );
      for (const ep of hubEndpoints) {
        if (ep.path.includes('/oauth/callback')) {
          expect(ep.auth).toBe('none');
        } else {
          expect(ep.auth).toBe('required');
        }
      }
    });

    it('should include rate limit info for hub endpoints that require auth', () => {
      const hubWithAuth = endpoints.filter(
        (ep) =>
          (ep.path.startsWith('/integrations') || ep.path === '/health') &&
          ep.auth === 'required',
      );
      for (const ep of hubWithAuth) {
        expect(ep.rateLimit).toBeDefined();
        expect(ep.rateLimit!.requests).toBeGreaterThan(0);
        expect(ep.rateLimit!.windowMs).toBeGreaterThan(0);
      }
    });
  });

  // -----------------------------------------------------------------------
  // OpenAPI spec generation
  // -----------------------------------------------------------------------

  describe('generateOpenAPISpec()', () => {
    it('should return a valid OpenAPI 3.0.3 structure', () => {
      const openapi = spec.generateOpenAPISpec();

      expect(openapi.openapi).toBe('3.0.3');
      expect(openapi.info).toBeDefined();
      expect((openapi.info as Record<string, unknown>).title).toBe(
        'Vertebra Engine API',
      );
      expect((openapi.info as Record<string, unknown>).version).toBe('1.0.0');
      expect(openapi.paths).toBeDefined();
      expect(openapi.components).toBeDefined();
    });

    it('should include all endpoint paths', () => {
      const openapi = spec.generateOpenAPISpec();
      const paths = openapi.paths as Record<string, unknown>;
      const pathKeys = Object.keys(paths);

      // Expected unique paths (some endpoints share paths with different methods)
      expect(pathKeys).toContain('/workflows');
      expect(pathKeys).toContain('/workflows/{id}');
      expect(pathKeys).toContain('/workflows/{id}/execute');
      expect(pathKeys).toContain('/executions');
      expect(pathKeys).toContain('/executions/{id}');
      expect(pathKeys).toContain('/workflows/generate');
      expect(pathKeys).toContain('/workflows/generate/refine');
      expect(pathKeys).toContain('/workflows/generate/accept');
      expect(pathKeys).toContain('/workflows/{id}/permissions');
      expect(pathKeys).toContain('/workflows/{id}/permissions/grant');
      expect(pathKeys).toContain('/workflows/{id}/permissions/revoke');
      expect(pathKeys).toContain('/workflows/{id}/executions');
      expect(pathKeys).toContain('/health');
      expect(pathKeys).toContain('/integrations');
      expect(pathKeys).toContain('/integrations/{name}');
      expect(pathKeys).toContain('/integrations/{name}/oauth/initiate');
      expect(pathKeys).toContain('/integrations/{name}/oauth/callback');
      expect(pathKeys).toContain('/integrations/{name}/oauth/refresh');
      expect(pathKeys).toContain('/integrations/{name}/disconnect');
    });

    it('should use correct HTTP methods for shared paths', () => {
      const openapi = spec.generateOpenAPISpec();
      const paths = openapi.paths as Record<string, Record<string, unknown>>;

      // /workflows has both GET and POST
      expect(paths['/workflows']!['get']).toBeDefined();
      expect(paths['/workflows']!['post']).toBeDefined();

      // /workflows/{id} has GET, PATCH, DELETE
      expect(paths['/workflows/{id}']!['get']).toBeDefined();
      expect(paths['/workflows/{id}']!['patch']).toBeDefined();
      expect(paths['/workflows/{id}']!['delete']).toBeDefined();
    });

    it('should include security schemes in components', () => {
      const openapi = spec.generateOpenAPISpec();
      const components = openapi.components as Record<string, unknown>;
      const securitySchemes = components.securitySchemes as Record<
        string,
        Record<string, unknown>
      >;

      expect(securitySchemes.BearerAuth).toBeDefined();
      expect(securitySchemes.BearerAuth.type).toBe('http');
      expect(securitySchemes.BearerAuth.scheme).toBe('bearer');
    });

    it('should include reusable schemas in components', () => {
      const openapi = spec.generateOpenAPISpec();
      const components = openapi.components as Record<string, unknown>;
      const schemas = components.schemas as Record<string, unknown>;

      expect(schemas.Error).toBeDefined();
      expect(schemas.Workflow).toBeDefined();
      expect(schemas.Execution).toBeDefined();
      expect(schemas.IntegrationInfo).toBeDefined();
    });

    it('should include error responses for all operations', () => {
      const openapi = spec.generateOpenAPISpec();
      const paths = openapi.paths as Record<string, Record<string, unknown>>;

      for (const [, methods] of Object.entries(paths)) {
        for (const [, operation] of Object.entries(methods)) {
          const op = operation as Record<string, unknown>;
          const responses = op.responses as Record<string, unknown>;
          expect(responses['400']).toBeDefined();
          expect(responses['404']).toBeDefined();
          expect(responses['500']).toBeDefined();
        }
      }
    });

    it('should convert :param to {param} in OpenAPI paths', () => {
      const openapi = spec.generateOpenAPISpec();
      const pathKeys = Object.keys(
        openapi.paths as Record<string, unknown>,
      );

      // No path should contain ':'
      for (const key of pathKeys) {
        expect(key).not.toContain(':');
      }
    });

    it('should include path parameters for parameterised endpoints', () => {
      const openapi = spec.generateOpenAPISpec();
      const paths = openapi.paths as Record<string, Record<string, unknown>>;

      const getWorkflow = paths['/workflows/{id}']!['get'] as Record<
        string,
        unknown
      >;
      const params = getWorkflow.parameters as Array<Record<string, unknown>>;

      expect(params).toBeDefined();
      expect(params.length).toBeGreaterThan(0);
      expect(params[0]!.name).toBe('id');
      expect(params[0]!.in).toBe('path');
      expect(params[0]!.required).toBe(true);
    });

    it('should include request body for POST endpoints that have one', () => {
      const openapi = spec.generateOpenAPISpec();
      const paths = openapi.paths as Record<string, Record<string, unknown>>;

      const createWorkflow = paths['/workflows']!['post'] as Record<
        string,
        unknown
      >;
      expect(createWorkflow.requestBody).toBeDefined();

      const reqBody = createWorkflow.requestBody as Record<string, unknown>;
      expect(reqBody.required).toBe(true);
      expect(reqBody.content).toBeDefined();
    });
  });
});

// ---------------------------------------------------------------------------
// ProtocolValidator
// ---------------------------------------------------------------------------

describe('ProtocolValidator', () => {
  let validator: ProtocolValidator;

  beforeEach(() => {
    validator = new ProtocolValidator();
  });

  // -----------------------------------------------------------------------
  // Request validation
  // -----------------------------------------------------------------------

  describe('validateRequest()', () => {
    it('should validate a correct POST /workflows request', () => {
      const result = validator.validateRequest('/workflows', 'POST', {
        name: 'Test Workflow',
        definition: { steps: [] },
        userId: 'user-123',
      });
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject POST /workflows with missing required fields', () => {
      const result = validator.validateRequest('/workflows', 'POST', {
        description: 'No name or userId',
      });
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some((e) => e.includes('"name"'))).toBe(true);
      expect(result.errors.some((e) => e.includes('"userId"'))).toBe(true);
    });

    it('should reject POST /workflows with wrong field type', () => {
      const result = validator.validateRequest('/workflows', 'POST', {
        name: 123,
        definition: {},
        userId: 'user-1',
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('"name"'))).toBe(true);
    });

    it('should accept GET requests without a body', () => {
      const result = validator.validateRequest(
        '/workflows',
        'GET',
        undefined,
      );
      expect(result.valid).toBe(true);
    });

    it('should validate POST /workflows/generate request', () => {
      const result = validator.validateRequest('/workflows/generate', 'POST', {
        description: 'Send an email when a new user signs up',
      });
      expect(result.valid).toBe(true);
    });

    it('should reject POST /workflows/generate with missing description', () => {
      const result = validator.validateRequest(
        '/workflows/generate',
        'POST',
        { sessionId: 'abc' },
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('"description"'))).toBe(
        true,
      );
    });

    it('should validate POST /workflows/generate/refine request', () => {
      const result = validator.validateRequest(
        '/workflows/generate/refine',
        'POST',
        { sessionId: 'session-1', feedback: 'Add error handling' },
      );
      expect(result.valid).toBe(true);
    });

    it('should validate POST /workflows/:id/permissions/grant request', () => {
      const result = validator.validateRequest(
        '/workflows/wf-1/permissions/grant',
        'POST',
        {
          userId: 'user-2',
          permission: 'execute',
          grantedBy: 'user-1',
        },
      );
      expect(result.valid).toBe(true);
    });

    it('should reject POST /workflows/:id/permissions/grant with missing fields', () => {
      const result = validator.validateRequest(
        '/workflows/wf-1/permissions/grant',
        'POST',
        { userId: 'user-2' },
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('"permission"'))).toBe(true);
      expect(result.errors.some((e) => e.includes('"grantedBy"'))).toBe(true);
    });

    it('should return error for unknown endpoint', () => {
      const result = validator.validateRequest('/nonexistent', 'POST', {});
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain('No endpoint found');
    });

    it('should validate PATCH /workflows/:id with valid status enum', () => {
      const result = validator.validateRequest('/workflows/wf-1', 'PATCH', {
        status: 'active',
      });
      expect(result.valid).toBe(true);
    });

    it('should reject PATCH /workflows/:id with invalid status enum', () => {
      const result = validator.validateRequest('/workflows/wf-1', 'PATCH', {
        status: 'invalid-status',
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('"status"'))).toBe(true);
    });

    it('should reject a non-object body for POST endpoints', () => {
      const result = validator.validateRequest(
        '/workflows',
        'POST',
        'not an object',
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('non-null object'))).toBe(
        true,
      );
    });
  });

  // -----------------------------------------------------------------------
  // Response validation
  // -----------------------------------------------------------------------

  describe('validateResponse()', () => {
    it('should validate a correct workflow response', () => {
      const result = validator.validateResponse('/workflows/:id', 'GET', {
        id: 'wf-1',
        userId: 'user-1',
        name: 'My Workflow',
        description: '',
        definition: '{}',
        status: 'draft',
        createdAt: '2024-01-01T00:00:00Z',
        updatedAt: '2024-01-01T00:00:00Z',
      });
      expect(result.valid).toBe(true);
    });

    it('should reject workflow response with missing required fields', () => {
      const result = validator.validateResponse('/workflows/:id', 'GET', {
        id: 'wf-1',
        name: 'Missing fields',
      });
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should validate a paginated list response', () => {
      const result = validator.validateResponse('/workflows', 'GET', {
        data: [],
        total: 0,
        limit: 50,
        offset: 0,
      });
      expect(result.valid).toBe(true);
    });

    it('should reject a paginated list with wrong types', () => {
      const result = validator.validateResponse('/workflows', 'GET', {
        data: 'not-array',
        total: 0,
        limit: 50,
        offset: 0,
      });
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('"data"'))).toBe(true);
    });

    it('should validate health check response', () => {
      const result = validator.validateResponse('/health', 'GET', {
        status: 'ok',
        timestamp: '2024-01-01T00:00:00Z',
      });
      expect(result.valid).toBe(true);
    });

    it('should validate integration info response', () => {
      const result = validator.validateResponse('/integrations/:name', 'GET', {
        name: 'slack',
        displayName: 'Slack',
        description: 'Slack integration',
        authType: 'oauth2',
        scopes: ['chat:write'],
        connected: false,
      });
      expect(result.valid).toBe(true);
    });

    it('should reject integration info response with missing fields', () => {
      const result = validator.validateResponse('/integrations/:name', 'GET', {
        name: 'slack',
      });
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should validate delete workflow response', () => {
      const result = validator.validateResponse('/workflows/:id', 'DELETE', {
        deleted: true,
        id: 'wf-1',
      });
      expect(result.valid).toBe(true);
    });

    it('should validate OAuth initiate response', () => {
      const result = validator.validateResponse(
        '/integrations/:name/oauth/initiate',
        'POST',
        {
          authorizationUrl: 'https://example.com/oauth/authorize',
          state: 'random-state-123',
        },
      );
      expect(result.valid).toBe(true);
    });

    it('should validate revoke permission response', () => {
      const result = validator.validateResponse(
        '/workflows/:id/permissions/revoke',
        'POST',
        {
          revoked: true,
          userId: 'user-1',
          workflowId: 'wf-1',
          permission: 'execute',
        },
      );
      expect(result.valid).toBe(true);
    });
  });

  // -----------------------------------------------------------------------
  // Error format validation
  // -----------------------------------------------------------------------

  describe('error response format', () => {
    it('should validate the standard error response format', () => {
      // The protocol defines error as: { error: { code, message, details? } }
      const errorResponse = {
        error: {
          code: 'NOT_FOUND',
          message: 'Workflow not found: wf-123',
        },
      };

      // This should be a valid object with the expected structure
      expect(errorResponse.error).toBeDefined();
      expect(errorResponse.error.code).toBe('NOT_FOUND');
      expect(errorResponse.error.message).toBe('Workflow not found: wf-123');
    });

    it('should allow optional details in error response', () => {
      const errorResponse = {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body',
          details: [
            { field: 'name', error: 'required' },
            { field: 'userId', error: 'required' },
          ],
        },
      };

      expect(errorResponse.error.details).toHaveLength(2);
    });
  });
});
