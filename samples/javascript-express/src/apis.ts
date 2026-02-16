/**
 * Task Manager API definitions for Vertebra.
 *
 * Defines three APIs that Vertebra workflows can call:
 * - createTask: Create a new task with title, assignee, and priority
 * - completeTask: Mark a task as done
 * - notifyUser: Send a notification to a user
 *
 * All data is stored in-memory for simplicity. In production,
 * you'd connect these handlers to your real database.
 */

import { defineAPIs } from '@vertebra/core';
import type { ApiContext } from '@vertebra/core';

// In-memory task store (replace with your database in production)
interface Task {
  id: string;
  title: string;
  assignee: string;
  priority: string;
  status: 'open' | 'completed';
  createdAt: string;
  completedAt: string | null;
}

export const tasks: Task[] = [];
export const notifications: Array<{ to: string; message: string; sentAt: string }> = [];

let nextTaskId = 1;

/**
 * Define the APIs that workflows can invoke.
 *
 * Each API has:
 * - description: Human-readable explanation (shown to LLM during generation)
 * - permission: Required permission name for access control
 * - riskLevel: 'normal', 'sensitive', or 'critical'
 * - input: JSON Schema describing the expected input
 * - handler: The function that executes when a workflow calls this API
 */
export const apiRegistry = defineAPIs({
  createTask: {
    description: 'Create a new task with a title, assignee, and priority level',
    permission: 'tasks:create',
    riskLevel: 'normal',
    input: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        assignee: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      },
      required: ['title', 'assignee'],
    },
    handler: async (input: unknown, _ctx: ApiContext) => {
      const { title, assignee, priority = 'medium' } = input as {
        title: string;
        assignee: string;
        priority?: string;
      };
      const task: Task = {
        id: `task-${nextTaskId++}`,
        title,
        assignee,
        priority,
        status: 'open',
        createdAt: new Date().toISOString(),
        completedAt: null,
      };
      tasks.push(task);
      console.log(`  [API] createTask: "${title}" assigned to ${assignee} (${task.id})`);
      return task;
    },
  },

  completeTask: {
    description: 'Mark a task as completed by its ID',
    permission: 'tasks:complete',
    riskLevel: 'normal',
    input: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
      },
      required: ['taskId'],
    },
    handler: async (input: unknown, _ctx: ApiContext) => {
      const { taskId } = input as { taskId: string };
      const task = tasks.find((t) => t.id === taskId);
      if (!task) {
        throw new Error(`Task not found: ${taskId}`);
      }
      task.status = 'completed';
      task.completedAt = new Date().toISOString();
      console.log(`  [API] completeTask: "${task.title}" (${taskId})`);
      return task;
    },
  },

  notifyUser: {
    description: 'Send a notification message to a user',
    permission: 'notifications:send',
    riskLevel: 'sensitive',
    input: {
      type: 'object',
      properties: {
        to: { type: 'string' },
        message: { type: 'string' },
      },
      required: ['to', 'message'],
    },
    handler: async (input: unknown, _ctx: ApiContext) => {
      const { to, message } = input as { to: string; message: string };
      const notification = { to, message, sentAt: new Date().toISOString() };
      notifications.push(notification);
      console.log(`  [API] notifyUser: to=${to}, message="${message}"`);
      return notification;
    },
  },
});
