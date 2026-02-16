/**
 * Vertebra REST API router — framework-agnostic middleware.
 *
 * @module router
 */

export { VertebraRouter } from './router.js';
export { WorkflowAPIRouter } from './api-routes.js';
export {
  createExpressMiddleware,
  createFastifyPlugin,
} from './adapters.js';
export type {
  VertebraRequest,
  VertebraResponse,
  VertebraHandler,
  RouterOptions,
  WorkflowAPIRouterOptions,
} from './types.js';
