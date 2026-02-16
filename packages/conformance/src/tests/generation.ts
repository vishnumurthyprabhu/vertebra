/**
 * Conformance tests — LLM workflow generation.
 *
 * Covers: POST /workflows/generate, POST /workflows/generate/refine,
 *         POST /workflows/generate/accept
 *
 * @module conformance
 */

import type { SDKAdapter, TestResult } from '../types.js';

const CATEGORY = 'generation';

/**
 * Run all LLM generation conformance tests against the given adapter.
 */
export async function runGenerationTests(
  adapter: SDKAdapter,
): Promise<TestResult[]> {
  const results: TestResult[] = [];
  let sessionId: string | undefined;

  // ---- Generate workflow from description ----
  {
    const start = Date.now();
    try {
      const result = await adapter.generateWorkflow({
        description: 'Send a Slack message every morning at 9am',
      });

      const errors: string[] = [];
      if (typeof result.sessionId !== 'string' || !result.sessionId) {
        errors.push('sessionId must be a non-empty string');
      }
      if (result.description === undefined) {
        errors.push('description must be present');
      }
      if (result.state === undefined) {
        errors.push('state must be present');
      }

      sessionId = result.sessionId;

      results.push({
        name: 'generate workflow from description',
        category: CATEGORY,
        status: errors.length === 0 ? 'pass' : 'fail',
        message: errors.length > 0 ? errors.join('; ') : undefined,
        durationMs: Date.now() - start,
      });
    } catch (err) {
      results.push({
        name: 'generate workflow from description',
        category: CATEGORY,
        status: 'fail',
        message: `unexpected error: ${(err as Error).message}`,
        durationMs: Date.now() - start,
      });
    }
  }

  // ---- Refine workflow with feedback ----
  {
    const start = Date.now();
    if (!sessionId) {
      results.push({
        name: 'refine workflow with feedback',
        category: CATEGORY,
        status: 'skip',
        message: 'skipped: no sessionId from generate step',
        durationMs: Date.now() - start,
      });
    } else {
      try {
        const result = await adapter.refineWorkflow({
          sessionId,
          feedback: 'Also include the weather in the message',
        });

        const errors: string[] = [];
        if (typeof result.sessionId !== 'string') {
          errors.push('sessionId must be a string');
        }
        if (result.description === undefined) {
          errors.push('description must be present');
        }
        if (result.state === undefined) {
          errors.push('state must be present');
        }

        // Update sessionId in case the server returns a new one
        sessionId = result.sessionId;

        results.push({
          name: 'refine workflow with feedback',
          category: CATEGORY,
          status: errors.length === 0 ? 'pass' : 'fail',
          message: errors.length > 0 ? errors.join('; ') : undefined,
          durationMs: Date.now() - start,
        });
      } catch (err) {
        results.push({
          name: 'refine workflow with feedback',
          category: CATEGORY,
          status: 'fail',
          message: `unexpected error: ${(err as Error).message}`,
          durationMs: Date.now() - start,
        });
      }
    }
  }

  // ---- Accept description and get WDL ----
  {
    const start = Date.now();
    if (!sessionId) {
      results.push({
        name: 'accept description and get WDL',
        category: CATEGORY,
        status: 'skip',
        message: 'skipped: no sessionId from previous steps',
        durationMs: Date.now() - start,
      });
    } else {
      try {
        const result = await adapter.acceptDescription({ sessionId });

        const errors: string[] = [];
        if (typeof result.sessionId !== 'string') {
          errors.push('sessionId must be a string');
        }
        if (result.wdl === undefined) {
          errors.push('wdl must be present');
        }
        if (result.description === undefined) {
          errors.push('description must be present');
        }
        if (result.state === undefined) {
          errors.push('state must be present');
        }

        results.push({
          name: 'accept description and get WDL',
          category: CATEGORY,
          status: errors.length === 0 ? 'pass' : 'fail',
          message: errors.length > 0 ? errors.join('; ') : undefined,
          durationMs: Date.now() - start,
        });
      } catch (err) {
        results.push({
          name: 'accept description and get WDL',
          category: CATEGORY,
          status: 'fail',
          message: `unexpected error: ${(err as Error).message}`,
          durationMs: Date.now() - start,
        });
      }
    }
  }

  return results;
}
