# @vertebra/react

React components and hooks for embedding the Vertebra workflow platform in your UI.

## Components

```tsx
import {
  VertebraChat,
  WorkflowDashboard,
  WorkflowReview,
  PermissionGrant,
} from '@vertebra/react';

// Chat interface for NL workflow creation
<VertebraChat endpoint="/api" onWorkflowAccepted={(wdl) => save(wdl)} />

// Workflow description review (accept/reject/refine)
<WorkflowReview
  workflow={workflow}
  onAccept={(wdl) => activate(wdl)}
  onRefine={(feedback) => refine(feedback)}
/>

// Android-style permission prompt
<PermissionGrant
  permissions={requested}
  onDecision={(decisions) => apply(decisions)}
/>

// Workflow management dashboard
<WorkflowDashboard endpoint="/api" />
```
