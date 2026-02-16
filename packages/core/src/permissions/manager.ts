/**
 * PermissionManager — high-level facade over the storage-layer permission
 * primitives.  Provides grant / check / revoke / list operations and the
 * ability to derive the full set of required permissions from a workflow
 * definition paired with an ApiRegistry.
 */

import type { StorageAdapter } from '../storage/interface.js';
import type { PermissionGrant } from '../storage/types.js';
import type { WorkflowDefinition, ApiCallStep } from '../wdl/types.js';
import type { ApiRegistry } from '../registry/apis.js';
import type { PermissionCheck, PermissionRequest } from './types.js';

/**
 * Manages permission grants for users and workflows.
 *
 * All persistence is delegated to a {@link StorageAdapter}; this class
 * adds ID generation, timestamp management and convenience helpers on
 * top.
 */
export class PermissionManager {
  #storage: StorageAdapter;

  /**
   * Create a new PermissionManager.
   *
   * @param storage - The storage adapter used to persist permission grants.
   */
  constructor(storage: StorageAdapter) {
    this.#storage = storage;
  }

  /**
   * Grant a permission to a user for a specific workflow.
   *
   * A new {@link PermissionGrant} record is created with a generated ID
   * and the current timestamp, then persisted via the storage adapter.
   *
   * @param params - Grant parameters.
   * @param params.userId      - The user receiving the permission.
   * @param params.workflowId  - The workflow the permission applies to.
   * @param params.permission  - The permission string (e.g. "issues:write").
   * @param params.grantedBy   - The user or system granting the permission.
   * @returns The persisted PermissionGrant record.
   */
  async grant(params: {
    userId: string;
    workflowId: string;
    permission: string;
    grantedBy: string;
  }): Promise<PermissionGrant> {
    const grant: PermissionGrant = {
      id: crypto.randomUUID(),
      userId: params.userId,
      workflowId: params.workflowId,
      permission: params.permission,
      grantedBy: params.grantedBy,
      createdAt: new Date().toISOString(),
    };

    await this.#storage.grantPermission(grant);
    return grant;
  }

  /**
   * Check whether a user holds a specific permission for a workflow.
   *
   * @param userId      - The user to check.
   * @param workflowId  - The workflow to check against.
   * @param permission  - The permission string to verify.
   * @returns A {@link PermissionCheck} indicating the result.
   */
  async check(
    userId: string,
    workflowId: string,
    permission: string,
  ): Promise<PermissionCheck> {
    const granted = await this.#storage.checkPermission(userId, workflowId, permission);

    if (!granted) {
      return { granted: false, permission };
    }

    // Fetch the matching grant so callers can inspect metadata.
    const grants = await this.#storage.listPermissions(userId, workflowId);
    const match = grants.find((g) => g.permission === permission);

    return { granted: true, permission, grant: match };
  }

  /**
   * Revoke a previously granted permission.
   *
   * @param userId      - The user whose permission is revoked.
   * @param workflowId  - The workflow the permission applies to.
   * @param permission  - The permission string to revoke.
   */
  async revoke(
    userId: string,
    workflowId: string,
    permission: string,
  ): Promise<void> {
    await this.#storage.revokePermission(userId, workflowId, permission);
  }

  /**
   * List all permission grants for a user, optionally filtered by workflow.
   *
   * @param userId      - The user whose grants to list.
   * @param workflowId  - Optional workflow ID to filter by.
   * @returns An array of {@link PermissionGrant} records.
   */
  async listForUser(
    userId: string,
    workflowId?: string,
  ): Promise<PermissionGrant[]> {
    // The storage interface requires workflowId; when not provided we
    // pass an empty string which storage adapters should interpret as
    // "all workflows".
    return this.#storage.listPermissions(userId, workflowId ?? '');
  }

  /**
   * Check multiple permissions at once and report whether all are granted.
   *
   * @param userId      - The user to check.
   * @param workflowId  - The workflow to check against.
   * @param permissions - An array of permission strings to verify.
   * @returns An object with an `allGranted` flag and individual results.
   */
  async checkAll(
    userId: string,
    workflowId: string,
    permissions: string[],
  ): Promise<{ allGranted: boolean; results: PermissionCheck[] }> {
    const results = await Promise.all(
      permissions.map((p) => this.check(userId, workflowId, p)),
    );

    return {
      allGranted: results.every((r) => r.granted),
      results,
    };
  }

  /**
   * Analyse a workflow definition and return every permission it requires,
   * enriched with the risk level and description from the API registry.
   *
   * Permissions are derived from:
   * 1. The explicit `permissions` array in the workflow definition.
   * 2. The `api` field of each `api_call` step, resolved through the
   *    registry to obtain the permission string, risk level and
   *    description.
   *
   * Duplicate permissions are deduplicated by permission string; when the
   * same permission appears both explicitly and via an API call, the
   * API-derived entry (with richer metadata) wins.
   *
   * @param workflowDefinition - The parsed WDL workflow definition.
   * @param apiRegistry        - The registry used to resolve API metadata.
   * @returns An array of {@link PermissionRequest} items.
   */
  getRequiredPermissions(
    workflowDefinition: WorkflowDefinition,
    apiRegistry: ApiRegistry,
  ): PermissionRequest[] {
    const seen = new Map<string, PermissionRequest>();

    // 1. Explicit permissions declared at the workflow level.
    if (workflowDefinition.permissions) {
      for (const perm of workflowDefinition.permissions) {
        seen.set(perm, {
          permission: perm,
          riskLevel: 'normal',
          description: `Declared permission: ${perm}`,
        });
      }
    }

    // 2. Permissions derived from api_call steps.
    for (const step of workflowDefinition.steps) {
      if (step.type !== 'api_call') continue;

      const apiStep = step as ApiCallStep;
      const info = apiRegistry.getPermissions(apiStep.api);
      if (!info) continue;

      // API-derived entries always overwrite explicit ones (richer metadata).
      seen.set(info.permission, {
        permission: info.permission,
        riskLevel: info.riskLevel,
        description: `Required by API "${apiStep.api}"`,
      });
    }

    return [...seen.values()];
  }
}
