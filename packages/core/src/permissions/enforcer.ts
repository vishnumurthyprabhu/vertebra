/**
 * PermissionEnforcer — runtime permission enforcement layer.
 *
 * Before each step execution the enforcer verifies that the workflow has
 * been granted the permissions required by the API being called.  Three
 * conceptual layers feed into this check:
 *
 * 1. **Definition-time** — permissions declared in the WDL definition.
 * 2. **Install-time** — permissions the user explicitly approved.
 * 3. **Runtime** — this enforcer, which blocks execution on missing grants.
 */

import type { PermissionManager } from './manager.js';
import type { ApiRegistry } from '../registry/apis.js';
import type { WorkflowDefinition, ApiCallStep, IntegrationCallStep } from '../wdl/types.js';

// ---------------------------------------------------------------------------
// Error
// ---------------------------------------------------------------------------

/**
 * Thrown when a workflow step attempts to use an API for which the
 * required permission has not been granted.
 */
export class PermissionDeniedError extends Error {
  /** The permission string that was missing. */
  readonly permission: string;
  /** The step that triggered the check. */
  readonly stepId: string;
  /** The API that required the permission. */
  readonly api: string;
  /** The user whose grants were checked. */
  readonly userId: string;
  /** The workflow that was executing. */
  readonly workflowId: string;

  constructor(params: {
    permission: string;
    stepId: string;
    api: string;
    userId: string;
    workflowId: string;
  }) {
    super(
      `Permission denied: user "${params.userId}" lacks "${params.permission}" ` +
        `for API "${params.api}" in step "${params.stepId}" of workflow "${params.workflowId}"`,
    );
    this.name = 'PermissionDeniedError';
    this.permission = params.permission;
    this.stepId = params.stepId;
    this.api = params.api;
    this.userId = params.userId;
    this.workflowId = params.workflowId;
  }
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/**
 * Configuration for creating a {@link PermissionEnforcer}.
 */
export interface PermissionEnforcerOptions {
  /** The permission manager used to check grants. */
  permissionManager: PermissionManager;
  /** The API registry used to resolve API permission requirements. */
  apiRegistry: ApiRegistry;
  /**
   * Optional callback invoked when a permission check fails.
   * Useful for audit logging, metrics, or alerting.
   */
  onDenied?: (error: PermissionDeniedError) => void | Promise<void>;
}

// ---------------------------------------------------------------------------
// Enforcer
// ---------------------------------------------------------------------------

/** Step types that require a permission check before execution. */
const PERMISSION_CHECKED_STEP_TYPES = new Set(['api_call', 'integration_call']);

/**
 * Runtime permission enforcer for the Vertebra workflow engine.
 *
 * Use {@link checkStepPermission} as a pre-execution hook for individual
 * steps, or {@link enforcePreExecution} to validate all permissions
 * before starting a workflow run.
 */
export class PermissionEnforcer {
  readonly #permissionManager: PermissionManager;
  readonly #apiRegistry: ApiRegistry;
  readonly #onDenied?: (error: PermissionDeniedError) => void | Promise<void>;

  constructor(options: PermissionEnforcerOptions) {
    this.#permissionManager = options.permissionManager;
    this.#apiRegistry = options.apiRegistry;
    this.#onDenied = options.onDenied;
  }

  /**
   * Check that a single step has the required permission before execution.
   *
   * Only `api_call` and `integration_call` steps are checked; all other
   * step types pass through without a permission check.
   *
   * @param params - Step execution context.
   * @param params.userId      - The user executing the workflow.
   * @param params.workflowId  - The workflow being executed.
   * @param params.stepId      - The ID of the step about to run.
   * @param params.stepType    - The type of the step (e.g. "api_call").
   * @param params.api         - The API name, required for api_call and
   *                             integration_call steps.
   * @throws {PermissionDeniedError} When the required permission is not
   *         granted.
   */
  async checkStepPermission(params: {
    userId: string;
    workflowId: string;
    stepId: string;
    stepType: string;
    api?: string;
  }): Promise<void> {
    // Only api_call and integration_call steps require permission checks.
    if (!PERMISSION_CHECKED_STEP_TYPES.has(params.stepType)) {
      return;
    }

    // If no API is specified there is nothing to look up.
    if (!params.api) {
      return;
    }

    const info = this.#apiRegistry.getPermissions(params.api);
    if (!info) {
      // API not found in registry — nothing to enforce.
      return;
    }

    const result = await this.#permissionManager.check(
      params.userId,
      params.workflowId,
      info.permission,
    );

    if (!result.granted) {
      const error = new PermissionDeniedError({
        permission: info.permission,
        stepId: params.stepId,
        api: params.api,
        userId: params.userId,
        workflowId: params.workflowId,
      });

      if (this.#onDenied) {
        await this.#onDenied(error);
      }

      throw error;
    }
  }

  /**
   * Batch-check all required permissions for a workflow before execution
   * starts.
   *
   * @param userId              - The user executing the workflow.
   * @param workflowId          - The workflow to check.
   * @param requiredPermissions - Permission strings the workflow requires.
   * @returns An object indicating whether all permissions are granted and
   *          listing any that are denied.
   */
  async checkWorkflowPermissions(
    userId: string,
    workflowId: string,
    requiredPermissions: string[],
  ): Promise<{ allGranted: boolean; denied: string[] }> {
    const { allGranted, results } = await this.#permissionManager.checkAll(
      userId,
      workflowId,
      requiredPermissions,
    );

    const denied = results
      .filter((r) => !r.granted)
      .map((r) => r.permission);

    return { allGranted, denied };
  }

  /**
   * Enforce permissions for an entire workflow definition before execution.
   *
   * Extracts the required permissions from the definition (using both
   * explicit declarations and API-derived requirements), then verifies
   * that the user has been granted all of them.
   *
   * @param userId     - The user executing the workflow.
   * @param workflowId - The workflow to enforce.
   * @param definition - The parsed WDL workflow definition.
   * @throws {PermissionDeniedError} When at least one required permission
   *         is missing.  The error describes the *first* denied permission.
   */
  async enforcePreExecution(
    userId: string,
    workflowId: string,
    definition: WorkflowDefinition,
  ): Promise<void> {
    const required = this.#permissionManager.getRequiredPermissions(
      definition,
      this.#apiRegistry,
    );

    if (required.length === 0) {
      return;
    }

    const permissionStrings = required.map((r) => r.permission);
    const { allGranted, denied } = await this.checkWorkflowPermissions(
      userId,
      workflowId,
      permissionStrings,
    );

    if (allGranted) {
      return;
    }

    // Find the first denied permission and determine which step / API
    // triggered it so we can build a descriptive error.
    const firstDenied = denied[0];

    // Try to find the step that requires this permission.
    let api = firstDenied;
    let stepId = 'unknown';

    for (const step of definition.steps) {
      if (step.type === 'api_call') {
        const apiStep = step as ApiCallStep;
        const info = this.#apiRegistry.getPermissions(apiStep.api);
        if (info && info.permission === firstDenied) {
          api = apiStep.api;
          stepId = step.id;
          break;
        }
      } else if (step.type === 'integration_call') {
        const intStep = step as IntegrationCallStep;
        const info = this.#apiRegistry.getPermissions(intStep.integration);
        if (info && info.permission === firstDenied) {
          api = intStep.integration;
          stepId = step.id;
          break;
        }
      }
    }

    const error = new PermissionDeniedError({
      permission: firstDenied,
      stepId,
      api,
      userId,
      workflowId,
    });

    if (this.#onDenied) {
      await this.#onDenied(error);
    }

    throw error;
  }
}
