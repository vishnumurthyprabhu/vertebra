/**
 * Tests for EventStore — event sourcing system.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { EventStore } from '../engine/events.js';
import type { StorageAdapter } from '../storage/interface.js';
import type { ExecutionEvent } from '../storage/types.js';

// ---------------------------------------------------------------------------
// In-memory mock storage
// ---------------------------------------------------------------------------

function createMockStorage(): StorageAdapter {
  const events: ExecutionEvent[] = [];

  return {
    async appendEvent(event: ExecutionEvent) {
      events.push(event);
    },
    async getEvents(executionId: string) {
      return events.filter((e) => e.executionId === executionId);
    },
    // Stubs for unused methods
    async saveWorkflow() {},
    async getWorkflow() { return null; },
    async listWorkflows() { return []; },
    async updateWorkflowStatus() {},
    async deleteWorkflow() {},
    async createExecution() {},
    async updateExecution() {},
    async getExecution() { return null; },
    async listExecutions() { return []; },
    async grantPermission() {},
    async checkPermission() { return false; },
    async revokePermission() {},
    async listPermissions() { return []; },
    async recordRateLimitEvent() {},
    async countRateLimitEvents() { return 0; },
    async getOldestRateLimitEvent() { return null; },
    async cleanupRateLimitEvents() {},
    async resetRateLimitEvents() {},
    async initialize() {},
    async close() {},
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('EventStore', () => {
  let storage: StorageAdapter;
  let store: EventStore;
  const execId = 'exec-1';

  beforeEach(() => {
    storage = createMockStorage();
    store = new EventStore(storage);
  });

  describe('append()', () => {
    it('creates an event with the correct type and payload', async () => {
      const event = await store.append(execId, 'step_started', { stepId: 'step-a' });

      expect(event.type).toBe('step_started');
      expect(event.payload).toEqual({ stepId: 'step-a' });
      expect(event.executionId).toBe(execId);
      expect(event.id).toBeDefined();
      expect(event.timestamp).toBeDefined();
    });

    it('creates step_completed events with output', async () => {
      const event = await store.append(execId, 'step_completed', {
        stepId: 'step-a',
        output: { result: 42 },
      });

      expect(event.type).toBe('step_completed');
      expect(event.payload).toEqual({ stepId: 'step-a', output: { result: 42 } });
    });
  });

  describe('getAll()', () => {
    it('returns typed events for an execution', async () => {
      await store.append(execId, 'step_started', { stepId: 'step-a' });
      await store.append(execId, 'step_completed', { stepId: 'step-a', output: { x: 1 } });

      const all = await store.getAll(execId);
      expect(all).toHaveLength(2);
      expect(all[0]!.type).toBe('step_started');
      expect(all[1]!.type).toBe('step_completed');
      // Payloads should be parsed objects, not strings
      expect(typeof all[0]!.payload).toBe('object');
    });

    it('returns empty array for unknown execution', async () => {
      const all = await store.getAll('nonexistent');
      expect(all).toEqual([]);
    });

    it('filters out non-standard event types', async () => {
      // Manually insert an event with a non-standard type
      await storage.appendEvent({
        id: 'manual-1',
        executionId: execId,
        type: 'custom_event',
        payload: '{}',
        timestamp: new Date().toISOString(),
      });
      await store.append(execId, 'step_started', { stepId: 'step-a' });

      const all = await store.getAll(execId);
      expect(all).toHaveLength(1);
      expect(all[0]!.type).toBe('step_started');
    });
  });

  describe('getByType()', () => {
    it('filters events by type correctly', async () => {
      await store.append(execId, 'step_started', { stepId: 'step-a' });
      await store.append(execId, 'step_completed', { stepId: 'step-a' });
      await store.append(execId, 'step_started', { stepId: 'step-b' });
      await store.append(execId, 'step_completed', { stepId: 'step-b' });

      const started = await store.getByType(execId, 'step_started');
      expect(started).toHaveLength(2);
      started.forEach((e) => expect(e.type).toBe('step_started'));

      const completed = await store.getByType(execId, 'step_completed');
      expect(completed).toHaveLength(2);
      completed.forEach((e) => expect(e.type).toBe('step_completed'));
    });

    it('returns empty array when no events of that type exist', async () => {
      await store.append(execId, 'step_started', { stepId: 'step-a' });
      const failed = await store.getByType(execId, 'step_failed');
      expect(failed).toEqual([]);
    });
  });

  describe('replay()', () => {
    it('reconstructs completedStepIds and stepOutputs from event log', async () => {
      await store.append(execId, 'step_started', { stepId: 'step-a' });
      await store.append(execId, 'step_completed', { stepId: 'step-a', output: { val: 10 } });
      await store.append(execId, 'step_started', { stepId: 'step-b' });
      await store.append(execId, 'step_completed', { stepId: 'step-b', output: { val: 20 } });

      const state = await store.replay(execId);

      expect(state.completedStepIds).toEqual(new Set(['step-a', 'step-b']));
      expect(state.stepOutputs.get('step-a')).toEqual({ val: 10 });
      expect(state.stepOutputs.get('step-b')).toEqual({ val: 20 });
      expect(state.lastEventTimestamp).toBeDefined();
    });

    it('returns empty state for an execution with no events', async () => {
      const state = await store.replay('empty-exec');
      expect(state.completedStepIds.size).toBe(0);
      expect(state.stepOutputs.size).toBe(0);
      expect(state.lastEventTimestamp).toBeNull();
    });

    it('handles step_completed without output', async () => {
      await store.append(execId, 'step_completed', { stepId: 'step-a' });

      const state = await store.replay(execId);
      expect(state.completedStepIds.has('step-a')).toBe(true);
      expect(state.stepOutputs.has('step-a')).toBe(false);
    });
  });
});
