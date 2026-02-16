/**
 * ConformanceTestRunner — orchestrates running all conformance test categories
 * against an SDKAdapter implementation.
 *
 * @module conformance
 */

import type { SDKAdapter, TestResult } from './types.js';
import { runWorkflowCrudTests } from './tests/workflow-crud.js';
import { runExecutionTests } from './tests/execution.js';
import { runGenerationTests } from './tests/generation.js';
import { runPermissionTests } from './tests/permissions.js';
import { runIntegrationTests } from './tests/integrations.js';
import { runErrorHandlingTests } from './tests/error-handling.js';

/**
 * Summary of a full conformance run.
 */
export interface ConformanceSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  results: TestResult[];
  durationMs: number;
}

/**
 * ConformanceTestRunner takes an SDKAdapter and runs all conformance test
 * categories, returning structured results.
 */
export class ConformanceTestRunner {
  readonly #adapter: SDKAdapter;

  constructor(adapter: SDKAdapter) {
    this.#adapter = adapter;
  }

  /**
   * Run every test category and collect results.
   */
  async runAll(): Promise<ConformanceSummary> {
    const start = Date.now();
    const allResults: TestResult[] = [];

    const categories = [
      runWorkflowCrudTests,
      runExecutionTests,
      runGenerationTests,
      runPermissionTests,
      runIntegrationTests,
      runErrorHandlingTests,
    ];

    for (const runCategory of categories) {
      const results = await runCategory(this.#adapter);
      allResults.push(...results);
    }

    return {
      total: allResults.length,
      passed: allResults.filter((r) => r.status === 'pass').length,
      failed: allResults.filter((r) => r.status === 'fail').length,
      skipped: allResults.filter((r) => r.status === 'skip').length,
      results: allResults,
      durationMs: Date.now() - start,
    };
  }

  /**
   * Run a single test category by name.
   */
  async runCategory(
    category:
      | 'workflow-crud'
      | 'execution'
      | 'generation'
      | 'permissions'
      | 'integrations'
      | 'error-handling',
  ): Promise<TestResult[]> {
    const runners: Record<string, (adapter: SDKAdapter) => Promise<TestResult[]>> = {
      'workflow-crud': runWorkflowCrudTests,
      execution: runExecutionTests,
      generation: runGenerationTests,
      permissions: runPermissionTests,
      integrations: runIntegrationTests,
      'error-handling': runErrorHandlingTests,
    };

    const runner = runners[category];
    if (!runner) {
      throw new Error(`Unknown test category: ${category}`);
    }

    return runner(this.#adapter);
  }
}
