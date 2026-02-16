export type {
  PermissionLevel,
  PermissionRequest,
  PermissionCheck,
} from './types.js';

// Note: RiskLevel is intentionally not re-exported here to avoid
// conflicting with the identical RiskLevel already exported from
// the registry module. Import it from './types.js' directly if needed.

export { PermissionManager } from './manager.js';

export {
  PermissionEnforcer,
  PermissionDeniedError,
} from './enforcer.js';

export type { PermissionEnforcerOptions } from './enforcer.js';

export {
  RateLimiter,
  RateLimitExceededError,
} from './rate-limiter.js';

export type {
  RateLimitConfig,
  RateLimitResult,
  RateLimiterOptions,
} from './rate-limiter.js';
