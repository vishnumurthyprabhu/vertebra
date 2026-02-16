/**
 * Task Manager trigger definitions for Vertebra.
 *
 * Triggers are events your app emits that can start workflows.
 * Define the trigger name and its payload schema so Vertebra can
 * validate trigger data and the LLM can reference trigger fields
 * in generated workflows.
 */

import { defineTriggers } from '@vertebra/core';

/**
 * Define the triggers that can initiate workflows.
 *
 * Each trigger has:
 * - description: Human-readable explanation (shown to LLM)
 * - schema: JSON Schema describing the event payload
 */
export const triggerRegistry = defineTriggers({
  'task.created': {
    description: 'Fires when a new task is created',
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        assignee: { type: 'string' },
        creator: { type: 'string' },
        priority: { type: 'string', enum: ['low', 'medium', 'high'] },
      },
      required: ['title', 'assignee'],
    },
  },

  'task.completed': {
    description: 'Fires when a task is marked as completed',
    schema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        title: { type: 'string' },
        assignee: { type: 'string' },
        completedBy: { type: 'string' },
      },
      required: ['taskId', 'title'],
    },
  },
});
