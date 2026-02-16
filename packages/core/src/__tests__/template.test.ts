/**
 * Tests for TemplateEngine and SecureTemplateEngine.
 */

import { describe, it, expect } from 'vitest';
import { TemplateEngine } from '../template/engine.js';
import type { TemplateContext } from '../template/engine.js';
import { SecureTemplateEngine, sanitizeExpression, SanitizationError } from '../template/sanitizer.js';

// ---------------------------------------------------------------------------
// Shared context
// ---------------------------------------------------------------------------

function createContext(): TemplateContext {
  return {
    trigger: {
      type: 'webhook',
      data: {
        orderId: 42,
        customer: { name: 'Alice', email: 'alice@example.com' },
        tags: ['vip', 'returning'],
      },
    },
    steps: {
      'fetch-order': {
        output: {
          total: 99.95,
          items: [{ sku: 'A1' }, { sku: 'B2' }],
          status: 'shipped',
        },
      },
      'validate': {
        output: {
          valid: true,
          count: 5,
        },
      },
    },
    env: {
      API_KEY: 'secret-123',
      BASE_URL: 'https://api.example.com',
    },
  };
}

// ---------------------------------------------------------------------------
// TemplateEngine
// ---------------------------------------------------------------------------

describe('TemplateEngine', () => {
  const engine = new TemplateEngine();

  describe('resolve()', () => {
    it('resolves trigger.data.* expressions', () => {
      const ctx = createContext();
      expect(engine.resolve('{{ trigger.data.orderId }}', ctx)).toBe(42);
    });

    it('resolves nested trigger data', () => {
      const ctx = createContext();
      expect(engine.resolve('{{ trigger.data.customer.name }}', ctx)).toBe('Alice');
    });

    it('resolves trigger.type', () => {
      const ctx = createContext();
      expect(engine.resolve('{{ trigger.type }}', ctx)).toBe('webhook');
    });

    it('resolves steps.*.output.* expressions', () => {
      const ctx = createContext();
      expect(engine.resolve('{{ fetch-order.output.total }}', ctx)).toBe(99.95);
      expect(engine.resolve('{{ fetch-order.output.status }}', ctx)).toBe('shipped');
    });

    it('resolves env variables', () => {
      const ctx = createContext();
      expect(engine.resolve('{{ env.API_KEY }}', ctx)).toBe('secret-123');
    });

    it('preserves type for single {{ expr }} (number)', () => {
      const ctx = createContext();
      const result = engine.resolve('{{ trigger.data.orderId }}', ctx);
      expect(typeof result).toBe('number');
      expect(result).toBe(42);
    });

    it('preserves type for single {{ expr }} (boolean)', () => {
      const ctx = createContext();
      const result = engine.resolve('{{ validate.output.valid }}', ctx);
      expect(typeof result).toBe('boolean');
      expect(result).toBe(true);
    });

    it('preserves type for single {{ expr }} (object)', () => {
      const ctx = createContext();
      const result = engine.resolve('{{ trigger.data.customer }}', ctx);
      expect(typeof result).toBe('object');
      expect(result).toEqual({ name: 'Alice', email: 'alice@example.com' });
    });

    it('stringifies when mixed with text', () => {
      const ctx = createContext();
      const result = engine.resolve('Order #{{ trigger.data.orderId }} total: {{ fetch-order.output.total }}', ctx);
      expect(result).toBe('Order #42 total: 99.95');
    });

    it('returns empty string for undefined values in mixed templates', () => {
      const ctx = createContext();
      const result = engine.resolve('Value: {{ trigger.data.nonexistent }}', ctx);
      expect(result).toBe('Value: ');
    });

    it('returns undefined for missing single expression', () => {
      const ctx = createContext();
      const result = engine.resolve('{{ trigger.data.nonexistent }}', ctx);
      expect(result).toBeUndefined();
    });

    it('returns string as-is when no templates present', () => {
      const ctx = createContext();
      expect(engine.resolve('plain text', ctx)).toBe('plain text');
    });
  });

  describe('resolveObject()', () => {
    it('deep-resolves an object tree', () => {
      const ctx = createContext();
      const result = engine.resolveObject(
        {
          id: '{{ trigger.data.orderId }}',
          nested: {
            total: '{{ fetch-order.output.total }}',
            label: 'Order #{{ trigger.data.orderId }}',
          },
          arr: ['{{ trigger.data.customer.name }}', 'literal'],
          num: 42,
          flag: true,
          nil: null,
        },
        ctx,
      );

      expect(result.id).toBe(42);
      expect((result.nested as Record<string, unknown>).total).toBe(99.95);
      expect((result.nested as Record<string, unknown>).label).toBe('Order #42');
      expect((result.arr as unknown[])[0]).toBe('Alice');
      expect((result.arr as unknown[])[1]).toBe('literal');
      expect(result.num).toBe(42);
      expect(result.flag).toBe(true);
      expect(result.nil).toBeNull();
    });
  });

  describe('resolve() — edge cases', () => {
    it('resolves array from trigger data', () => {
      const ctx = createContext();
      const result = engine.resolve('{{ trigger.data.tags }}', ctx);
      expect(result).toEqual(['vip', 'returning']);
    });

    it('returns whole step output object', () => {
      const ctx = createContext();
      const result = engine.resolve('{{ validate.output }}', ctx);
      expect(result).toEqual({ valid: true, count: 5 });
    });

    it('handles deeply nested null gracefully', () => {
      const ctx = createContext();
      const result = engine.resolve('{{ trigger.data.customer.address.city }}', ctx);
      expect(result).toBeUndefined();
    });

    it('resolves trigger.type correctly', () => {
      const ctx = createContext();
      expect(engine.resolve('{{ trigger.type }}', ctx)).toBe('webhook');
    });

    it('handles multiple expressions in one string', () => {
      const ctx = createContext();
      const result = engine.resolve('{{ trigger.data.customer.name }} ({{ trigger.data.customer.email }})', ctx);
      expect(result).toBe('Alice (alice@example.com)');
    });

    it('handles expression with extra whitespace', () => {
      const ctx = createContext();
      expect(engine.resolve('{{   trigger.data.orderId   }}', ctx)).toBe(42);
    });

    it('resolves step output via step-id.output.field pattern', () => {
      const ctx = createContext();
      expect(engine.resolve('{{ fetch-order.output.items }}', ctx)).toEqual([{ sku: 'A1' }, { sku: 'B2' }]);
    });

    it('returns string as-is when it contains no templates', () => {
      const ctx = createContext();
      expect(engine.resolve('no templates here', ctx)).toBe('no templates here');
    });

    it('handles empty env gracefully', () => {
      const ctx: TemplateContext = {
        trigger: { type: 'manual', data: {} },
        steps: {},
      };
      expect(engine.resolve('{{ env.MISSING }}', ctx)).toBeUndefined();
    });
  });
});

// ---------------------------------------------------------------------------
// sanitizeExpression()
// ---------------------------------------------------------------------------

describe('sanitizeExpression()', () => {
  it('accepts valid trigger expression', () => {
    const result = sanitizeExpression('trigger.data.orderId');
    expect(result.valid).toBe(true);
  });

  it('accepts valid steps expression', () => {
    const result = sanitizeExpression('steps.fetch-order.output.total');
    expect(result.valid).toBe(true);
  });

  it('accepts env expression', () => {
    const result = sanitizeExpression('env.API_KEY');
    expect(result.valid).toBe(true);
  });

  it('rejects __proto__', () => {
    const result = sanitizeExpression('trigger.__proto__.polluted');
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toContain('Forbidden');
    }
  });

  it('rejects prototype', () => {
    const result = sanitizeExpression('trigger.prototype.something');
    expect(result.valid).toBe(false);
  });

  it('rejects constructor', () => {
    const result = sanitizeExpression('trigger.constructor.name');
    expect(result.valid).toBe(false);
  });

  it('rejects function calls like foo()', () => {
    const result = sanitizeExpression('trigger.data.foo()');
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toContain('forbidden characters');
    }
  });

  it('rejects bracket access', () => {
    const result = sanitizeExpression('trigger["data"]');
    expect(result.valid).toBe(false);
  });

  it('rejects unknown namespace', () => {
    const result = sanitizeExpression('unknown.path');
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toContain('Unknown namespace');
    }
  });

  it('rejects empty expression', () => {
    const result = sanitizeExpression('');
    expect(result.valid).toBe(false);
  });

  it('rejects empty segments (double dots)', () => {
    const result = sanitizeExpression('trigger..data');
    expect(result.valid).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// SecureTemplateEngine
// ---------------------------------------------------------------------------

describe('SecureTemplateEngine', () => {
  const engine = new SecureTemplateEngine();
  const ctx = createContext();

  it('resolves valid expressions normally', () => {
    expect(engine.resolve('{{ trigger.data.orderId }}', ctx)).toBe(42);
  });

  it('throws SanitizationError for __proto__ access', () => {
    expect(() => engine.resolve('{{ trigger.__proto__ }}', ctx)).toThrow(SanitizationError);
  });

  it('throws SanitizationError for prototype access', () => {
    expect(() => engine.resolve('{{ trigger.prototype }}', ctx)).toThrow(SanitizationError);
  });

  it('throws SanitizationError for constructor access', () => {
    expect(() => engine.resolve('{{ trigger.constructor }}', ctx)).toThrow(SanitizationError);
  });

  it('throws SanitizationError for function call syntax', () => {
    expect(() => engine.resolve('{{ trigger.data.foo() }}', ctx)).toThrow(SanitizationError);
  });

  it('throws SanitizationError for bracket access', () => {
    expect(() => engine.resolve('{{ trigger["data"] }}', ctx)).toThrow(SanitizationError);
  });

  it('resolveObject validates all expressions before resolving', () => {
    expect(() =>
      engine.resolveObject(
        {
          safe: '{{ trigger.data.orderId }}',
          dangerous: '{{ trigger.__proto__ }}',
        },
        ctx,
      ),
    ).toThrow(SanitizationError);
  });
});
