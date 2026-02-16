/**
 * SQLite storage adapter using better-sqlite3.
 *
 * Configured with WAL journal mode, synchronous=NORMAL, and foreign keys ON
 * for a good balance of durability and performance. All journal writes
 * (event appends) are wrapped in transactions for atomicity.
 */

import Database from 'better-sqlite3';
import type { Database as DatabaseType } from 'better-sqlite3';
import type { StorageAdapter } from './interface.js';
import type {
  Workflow,
  Execution,
  ExecutionEvent,
  PermissionGrant,
} from './types.js';

export class SQLiteStorageAdapter implements StorageAdapter {
  private db: DatabaseType | null = null;
  private readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  // ── Lifecycle ──────────────────────────────────────────────────

  async initialize(): Promise<void> {
    this.db = new Database(this.dbPath);

    // Performance & durability pragmas
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('foreign_keys = ON');

    this.createTables();
  }

  async close(): Promise<void> {
    this.getDb().close();
    this.db = null;
  }

  // ── Workflow CRUD ──────────────────────────────────────────────

  async saveWorkflow(workflow: Workflow): Promise<void> {
    const db = this.getDb();
    const stmt = db.prepare(`
      INSERT OR REPLACE INTO workflows (id, user_id, name, description, definition, status, created_at, updated_at)
      VALUES (@id, @userId, @name, @description, @definition, @status, @createdAt, @updatedAt)
    `);
    stmt.run({
      id: workflow.id,
      userId: workflow.userId,
      name: workflow.name,
      description: workflow.description,
      definition: workflow.definition,
      status: workflow.status,
      createdAt: workflow.createdAt,
      updatedAt: workflow.updatedAt,
    });
  }

  async getWorkflow(id: string): Promise<Workflow | null> {
    const db = this.getDb();
    const stmt = db.prepare('SELECT * FROM workflows WHERE id = ?');
    const row = stmt.get(id) as WorkflowRow | undefined;
    return row ? this.mapWorkflowRow(row) : null;
  }

  async listWorkflows(userId: string): Promise<Workflow[]> {
    const db = this.getDb();
    const stmt = db.prepare(
      'SELECT * FROM workflows WHERE user_id = ? ORDER BY created_at DESC',
    );
    const rows = stmt.all(userId) as WorkflowRow[];
    return rows.map((row) => this.mapWorkflowRow(row));
  }

  async updateWorkflowStatus(id: string, status: string): Promise<void> {
    const db = this.getDb();
    const stmt = db.prepare(
      'UPDATE workflows SET status = ?, updated_at = ? WHERE id = ?',
    );
    stmt.run(status, new Date().toISOString(), id);
  }

  async deleteWorkflow(id: string): Promise<void> {
    const db = this.getDb();
    const stmt = db.prepare('DELETE FROM workflows WHERE id = ?');
    stmt.run(id);
  }

  // ── Execution tracking ─────────────────────────────────────────

  async createExecution(execution: Execution): Promise<void> {
    const db = this.getDb();
    const stmt = db.prepare(`
      INSERT INTO executions (id, workflow_id, status, input, output, error, started_at, completed_at, created_at, updated_at)
      VALUES (@id, @workflowId, @status, @input, @output, @error, @startedAt, @completedAt, @createdAt, @updatedAt)
    `);
    stmt.run({
      id: execution.id,
      workflowId: execution.workflowId,
      status: execution.status,
      input: execution.input,
      output: execution.output,
      error: execution.error,
      startedAt: execution.startedAt,
      completedAt: execution.completedAt,
      createdAt: execution.createdAt,
      updatedAt: execution.updatedAt,
    });
  }

  async updateExecution(
    id: string,
    update: Partial<Execution>,
  ): Promise<void> {
    const db = this.getDb();
    const setClauses: string[] = [];
    const values: unknown[] = [];

    const columnMap: Record<string, string> = {
      status: 'status',
      input: 'input',
      output: 'output',
      error: 'error',
      startedAt: 'started_at',
      completedAt: 'completed_at',
      updatedAt: 'updated_at',
    };

    for (const [key, column] of Object.entries(columnMap)) {
      if (key in update) {
        setClauses.push(`${column} = ?`);
        values.push((update as Record<string, unknown>)[key]);
      }
    }

    if (setClauses.length === 0) return;

    // Always bump updated_at unless it was explicitly provided
    if (!('updatedAt' in update)) {
      setClauses.push('updated_at = ?');
      values.push(new Date().toISOString());
    }

    values.push(id);

    const sql = `UPDATE executions SET ${setClauses.join(', ')} WHERE id = ?`;
    db.prepare(sql).run(...values);
  }

  async getExecution(id: string): Promise<Execution | null> {
    const db = this.getDb();
    const stmt = db.prepare('SELECT * FROM executions WHERE id = ?');
    const row = stmt.get(id) as ExecutionRow | undefined;
    return row ? this.mapExecutionRow(row) : null;
  }

  async listExecutions(workflowId: string): Promise<Execution[]> {
    const db = this.getDb();
    const stmt = db.prepare(
      'SELECT * FROM executions WHERE workflow_id = ? ORDER BY created_at DESC',
    );
    const rows = stmt.all(workflowId) as ExecutionRow[];
    return rows.map((row) => this.mapExecutionRow(row));
  }

  // ── Event sourcing ─────────────────────────────────────────────

  async appendEvent(event: ExecutionEvent): Promise<void> {
    const db = this.getDb();
    const insertEvent = db.transaction(() => {
      const stmt = db.prepare(`
        INSERT INTO execution_events (id, execution_id, type, payload, timestamp)
        VALUES (@id, @executionId, @type, @payload, @timestamp)
      `);
      stmt.run({
        id: event.id,
        executionId: event.executionId,
        type: event.type,
        payload: event.payload,
        timestamp: event.timestamp,
      });
    });
    insertEvent();
  }

  async getEvents(executionId: string): Promise<ExecutionEvent[]> {
    const db = this.getDb();
    const stmt = db.prepare(
      'SELECT * FROM execution_events WHERE execution_id = ? ORDER BY timestamp ASC',
    );
    const rows = stmt.all(executionId) as ExecutionEventRow[];
    return rows.map((row) => this.mapEventRow(row));
  }

  // ── Permissions ────────────────────────────────────────────────

  async grantPermission(grant: PermissionGrant): Promise<void> {
    const db = this.getDb();
    const stmt = db.prepare(`
      INSERT INTO permission_grants (id, user_id, workflow_id, permission, granted_by, created_at)
      VALUES (@id, @userId, @workflowId, @permission, @grantedBy, @createdAt)
      ON CONFLICT (user_id, workflow_id, permission) DO UPDATE SET
        granted_by = excluded.granted_by,
        created_at = excluded.created_at
    `);
    stmt.run({
      id: grant.id,
      userId: grant.userId,
      workflowId: grant.workflowId,
      permission: grant.permission,
      grantedBy: grant.grantedBy,
      createdAt: grant.createdAt,
    });
  }

  async checkPermission(
    userId: string,
    workflowId: string,
    permission: string,
  ): Promise<boolean> {
    const db = this.getDb();
    const stmt = db.prepare(
      'SELECT 1 FROM permission_grants WHERE user_id = ? AND workflow_id = ? AND permission = ? LIMIT 1',
    );
    const row = stmt.get(userId, workflowId, permission);
    return row !== undefined;
  }

  async revokePermission(
    userId: string,
    workflowId: string,
    permission: string,
  ): Promise<void> {
    const db = this.getDb();
    const stmt = db.prepare(
      'DELETE FROM permission_grants WHERE user_id = ? AND workflow_id = ? AND permission = ?',
    );
    stmt.run(userId, workflowId, permission);
  }

  async listPermissions(
    userId: string,
    workflowId: string,
  ): Promise<PermissionGrant[]> {
    const db = this.getDb();
    const stmt = db.prepare(
      'SELECT * FROM permission_grants WHERE user_id = ? AND workflow_id = ?',
    );
    const rows = stmt.all(userId, workflowId) as PermissionGrantRow[];
    return rows.map((row) => this.mapPermissionRow(row));
  }

  // ── Rate limiting ────────────────────────────────────────────

  async recordRateLimitEvent(
    userId: string,
    workflowId: string,
    timestamp: number,
  ): Promise<void> {
    const db = this.getDb();
    const id =
      typeof globalThis.crypto !== 'undefined' &&
      typeof globalThis.crypto.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const stmt = db.prepare(`
      INSERT INTO rate_limit_events (id, user_id, workflow_id, timestamp)
      VALUES (?, ?, ?, ?)
    `);
    stmt.run(id, userId, workflowId, timestamp);
  }

  async countRateLimitEvents(
    userId: string,
    workflowId: string,
    windowStart: number,
  ): Promise<number> {
    const db = this.getDb();
    const stmt = db.prepare(
      'SELECT COUNT(*) AS cnt FROM rate_limit_events WHERE user_id = ? AND workflow_id = ? AND timestamp > ?',
    );
    const row = stmt.get(userId, workflowId, windowStart) as { cnt: number };
    return row.cnt;
  }

  async getOldestRateLimitEvent(
    userId: string,
    workflowId: string,
    windowStart: number,
  ): Promise<number | null> {
    const db = this.getDb();
    const stmt = db.prepare(
      'SELECT MIN(timestamp) AS oldest FROM rate_limit_events WHERE user_id = ? AND workflow_id = ? AND timestamp > ?',
    );
    const row = stmt.get(userId, workflowId, windowStart) as {
      oldest: number | null;
    };
    return row.oldest;
  }

  async cleanupRateLimitEvents(olderThan: number): Promise<void> {
    const db = this.getDb();
    const stmt = db.prepare(
      'DELETE FROM rate_limit_events WHERE timestamp < ?',
    );
    stmt.run(olderThan);
  }

  async resetRateLimitEvents(
    userId?: string,
    workflowId?: string,
  ): Promise<void> {
    const db = this.getDb();

    if (!userId && !workflowId) {
      db.prepare('DELETE FROM rate_limit_events').run();
      return;
    }

    if (userId && workflowId) {
      db.prepare(
        'DELETE FROM rate_limit_events WHERE user_id = ? AND workflow_id = ?',
      ).run(userId, workflowId);
      return;
    }

    if (userId) {
      db.prepare('DELETE FROM rate_limit_events WHERE user_id = ?').run(userId);
      return;
    }

    if (workflowId) {
      db.prepare('DELETE FROM rate_limit_events WHERE workflow_id = ?').run(
        workflowId,
      );
    }
  }

  // ── Private helpers ────────────────────────────────────────────

  private getDb(): DatabaseType {
    if (!this.db) {
      throw new Error(
        'SQLiteStorageAdapter not initialized. Call initialize() first.',
      );
    }
    return this.db;
  }

  private createTables(): void {
    const db = this.getDb();

    db.exec(`
      CREATE TABLE IF NOT EXISTS workflows (
        id            TEXT PRIMARY KEY,
        user_id       TEXT NOT NULL,
        name          TEXT NOT NULL,
        description   TEXT NOT NULL DEFAULT '',
        definition    TEXT NOT NULL,
        status        TEXT NOT NULL DEFAULT 'draft',
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_workflows_user_id ON workflows (user_id);

      CREATE TABLE IF NOT EXISTS executions (
        id            TEXT PRIMARY KEY,
        workflow_id   TEXT NOT NULL,
        status        TEXT NOT NULL DEFAULT 'pending',
        input         TEXT NOT NULL DEFAULT '{}',
        output        TEXT,
        error         TEXT,
        started_at    TEXT NOT NULL,
        completed_at  TEXT,
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL,
        FOREIGN KEY (workflow_id) REFERENCES workflows (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_executions_workflow_id ON executions (workflow_id);

      CREATE TABLE IF NOT EXISTS execution_events (
        id            TEXT PRIMARY KEY,
        execution_id  TEXT NOT NULL,
        type          TEXT NOT NULL,
        payload       TEXT NOT NULL DEFAULT '{}',
        timestamp     TEXT NOT NULL,
        FOREIGN KEY (execution_id) REFERENCES executions (id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_execution_events_execution_id ON execution_events (execution_id);

      CREATE TABLE IF NOT EXISTS permission_grants (
        id            TEXT PRIMARY KEY,
        user_id       TEXT NOT NULL,
        workflow_id   TEXT NOT NULL,
        permission    TEXT NOT NULL,
        granted_by    TEXT NOT NULL,
        created_at    TEXT NOT NULL,
        UNIQUE (user_id, workflow_id, permission)
      );

      CREATE INDEX IF NOT EXISTS idx_permission_grants_user_workflow
        ON permission_grants (user_id, workflow_id);

      CREATE TABLE IF NOT EXISTS integration_tokens (
        id              TEXT PRIMARY KEY,
        user_id         TEXT NOT NULL,
        provider        TEXT NOT NULL,
        access_token    TEXT NOT NULL,
        refresh_token   TEXT,
        expires_at      TEXT,
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL,
        UNIQUE (user_id, provider)
      );

      CREATE INDEX IF NOT EXISTS idx_integration_tokens_user_id
        ON integration_tokens (user_id);

      CREATE TABLE IF NOT EXISTS rate_limit_events (
        id            TEXT PRIMARY KEY,
        user_id       TEXT NOT NULL,
        workflow_id   TEXT NOT NULL,
        timestamp     INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_rate_limit_events_lookup
        ON rate_limit_events (user_id, workflow_id, timestamp);
    `);
  }

  // ── Row mapping (snake_case DB columns -> camelCase TS) ────────

  private mapWorkflowRow(row: WorkflowRow): Workflow {
    return {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      description: row.description,
      definition: row.definition,
      status: row.status as Workflow['status'],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapExecutionRow(row: ExecutionRow): Execution {
    return {
      id: row.id,
      workflowId: row.workflow_id,
      status: row.status as Execution['status'],
      input: row.input,
      output: row.output,
      error: row.error,
      startedAt: row.started_at,
      completedAt: row.completed_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapEventRow(row: ExecutionEventRow): ExecutionEvent {
    return {
      id: row.id,
      executionId: row.execution_id,
      type: row.type,
      payload: row.payload,
      timestamp: row.timestamp,
    };
  }

  private mapPermissionRow(row: PermissionGrantRow): PermissionGrant {
    return {
      id: row.id,
      userId: row.user_id,
      workflowId: row.workflow_id,
      permission: row.permission,
      grantedBy: row.granted_by,
      createdAt: row.created_at,
    };
  }
}

// ── Internal row types (match DB column names) ─────────────────

interface WorkflowRow {
  id: string;
  user_id: string;
  name: string;
  description: string;
  definition: string;
  status: string;
  created_at: string;
  updated_at: string;
}

interface ExecutionRow {
  id: string;
  workflow_id: string;
  status: string;
  input: string;
  output: string | null;
  error: string | null;
  started_at: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ExecutionEventRow {
  id: string;
  execution_id: string;
  type: string;
  payload: string;
  timestamp: string;
}

interface PermissionGrantRow {
  id: string;
  user_id: string;
  workflow_id: string;
  permission: string;
  granted_by: string;
  created_at: string;
}
