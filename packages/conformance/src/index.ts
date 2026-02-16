/**
 * Vertebra SDK Conformance Test Suite.
 *
 * Provides an SDKAdapter interface and a ConformanceTestRunner that any
 * Vertebra SDK implementation can use to verify protocol compliance.
 *
 * @module conformance
 */

export type {
  SDKAdapter,
  TestResult,
  TestStatus,
  PaginatedResponse,
} from './types.js';
export { SDKError } from './types.js';
export { ConformanceTestRunner } from './test-runner.js';
export type { ConformanceSummary } from './test-runner.js';
