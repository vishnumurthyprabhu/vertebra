// NL-to-Description prompt for Phase 1 of the Vertebra pipeline.

/**
 * Contextual information about available APIs, triggers, and integrations
 * that the LLM uses to ground its output in reality.
 */
export interface PromptContext {
  /** Available API names and their descriptions. */
  apis: Array<{
    name: string;
    description: string;
    permission: string;
    riskLevel: string;
  }>;
  /** Available trigger events. */
  triggers: Array<{ name: string; description: string }>;
  /** Available integrations (e.g. "slack", "email", "github"). */
  integrations?: string[];
}

/**
 * Shape returned by {@link createNLToDescriptionPrompt}.
 *
 * - `system` — the system prompt sent to the LLM.
 * - `buildUserMessage` — builds the user-turn content from the raw natural
 *    language input and the current {@link PromptContext}.
 */
export interface NLToDescriptionPrompt {
  /** System prompt containing instructions and few-shot examples. */
  system: string;
  /**
   * Build the user message that pairs with the system prompt.
   *
   * @param naturalLanguage - The user's free-form workflow description.
   * @param context - Available APIs, triggers, and integrations.
   * @returns A formatted string ready to be sent as the user message.
   */
  buildUserMessage(naturalLanguage: string, context: PromptContext): string;
}

// ---------------------------------------------------------------------------
// Few-shot examples
// ---------------------------------------------------------------------------

const FEW_SHOT_EXAMPLES = `
### Example 1 — Simple linear workflow (3 steps)

**User input:** "When a new issue is created in the project tracker, add a label and assign it to the on-call engineer."

**Output:**

**Workflow name:** Auto-triage new issues
**Trigger:** project_tracker.issue_created — fires when a new issue is created.

**Steps:**
1. Call \`project_tracker.addLabel\` with label "needs-triage" on the new issue.
2. Call \`project_tracker.getOnCallEngineer\` to look up the current on-call engineer.
3. Call \`project_tracker.assignIssue\` to assign the issue to the engineer returned in step 2.

**APIs used:**
- project_tracker.addLabel (permission: issues:write)
- project_tracker.getOnCallEngineer (permission: team:read)
- project_tracker.assignIssue (permission: issues:write)

**Integrations needed:**
- project_tracker

**Permissions required:**
- issues:write — Modify issues (normal)
- team:read — Read team membership (normal)

---

### Example 2 — Conditional branching workflow

**User input:** "When a pull request is opened, run linting. If it fails, post a comment asking the author to fix it; otherwise approve the PR."

**Output:**

**Workflow name:** Auto-lint pull requests
**Trigger:** code_repo.pull_request_opened — fires when a pull request is opened.

**Steps:**
1. Call \`code_repo.runLinter\` on the pull request's head commit.
2. **If** the linter result status is "failed":
   2a. Call \`code_repo.postComment\` on the PR with a message asking the author to fix lint errors.
**Else:**
   2b. Call \`code_repo.approvePullRequest\` to approve the PR.

**APIs used:**
- code_repo.runLinter (permission: checks:write)
- code_repo.postComment (permission: pull_requests:write)
- code_repo.approvePullRequest (permission: pull_requests:write)

**Integrations needed:**
- code_repo

**Permissions required:**
- checks:write — Run and report check results (normal)
- pull_requests:write — Comment on and approve pull requests (normal)

---

### Example 3 — Multi-integration workflow (API + Slack + email)

**User input:** "Every day at 9 AM, pull yesterday's sales numbers from our analytics API, post a summary to the #sales Slack channel, and email the VP of Sales if revenue dropped more than 10%."

**Output:**

**Workflow name:** Daily sales report with alerts
**Trigger:** schedule.cron — runs daily at 09:00 UTC.

**Steps:**
1. Call \`analytics.getSalesReport\` for yesterday's date range.
2. Call \`slack.postMessage\` to send a formatted summary to #sales.
3. **If** revenue change is less than -10%:
   3a. Call \`email.send\` to the VP of Sales with subject "⚠️ Revenue drop alert" containing the report details.

**APIs used:**
- analytics.getSalesReport (permission: reports:read)
- slack.postMessage (permission: chat:write)
- email.send (permission: email:send)

**Integrations needed:**
- analytics
- slack
- email

**Permissions required:**
- reports:read — Read analytics reports (normal)
- chat:write — Post messages to Slack channels (normal)
- email:send — Send emails on behalf of the user ⚠️ Critical
`.trim();

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are Vertebra's workflow-description generator. Your job is to take a
user's natural language description of an automation workflow and produce a
structured, human-readable workflow description.

## Output format

Your response MUST include ALL of the following sections, in order:

1. **Workflow name** — a concise name for the workflow.
2. **Trigger** — which trigger event starts the workflow, with a brief note.
3. **Steps** — numbered steps. Use sub-steps (2a, 2b …) for conditional
   branches (if/else). Each step must reference an API call from the available
   registry or a built-in operation (wait, condition check).
4. **APIs used** — list every API referenced in the steps, with its permission
   level in parentheses.
5. **Integrations needed** — the distinct integrations involved.
6. **Permissions required** — every permission, with a short description and a
   risk-level marker. Use these markers:
   - (normal) — no marker needed, just the word "normal".
   - (sensitive) — mark with "⚠️ Sensitive".
   - (critical) — mark with "⚠️ Critical".

## Rules

- **Only** use APIs and triggers that appear in the provided context. Never
  invent APIs or triggers that are not listed.
- If the user's intent is ambiguous or you cannot map it to available APIs /
  triggers, respond with clarifying questions instead of guessing.
- Keep step descriptions concise but precise.
- When a workflow involves conditions, always use the if/else sub-step format.
- Reference outputs of earlier steps by step number (e.g. "the result from
  step 2").

## Few-shot examples

${FEW_SHOT_EXAMPLES}
`.trim();

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

/**
 * Create the Phase 1 prompt pair (system + user-message builder) that
 * converts free-form natural language into a structured workflow description.
 *
 * @returns An {@link NLToDescriptionPrompt} containing the system prompt and
 *   a helper to build the user message.
 *
 * @example
 * ```ts
 * import { createNLToDescriptionPrompt } from '@vertebra/core';
 *
 * const prompt = createNLToDescriptionPrompt();
 *
 * const userMsg = prompt.buildUserMessage(
 *   'When a customer signs up, send them a welcome email.',
 *   {
 *     apis: [
 *       { name: 'email.send', description: 'Send an email', permission: 'email:send', riskLevel: 'critical' },
 *     ],
 *     triggers: [
 *       { name: 'auth.user_created', description: 'Fires when a new user signs up' },
 *     ],
 *     integrations: ['email', 'auth'],
 *   },
 * );
 *
 * // Send prompt.system as the system message and userMsg as the user message
 * // to your LLM of choice.
 * ```
 */
export function createNLToDescriptionPrompt(): NLToDescriptionPrompt {
  return {
    system: SYSTEM_PROMPT,
    buildUserMessage,
  };
}

// ---------------------------------------------------------------------------
// Phase 2: Description → WDL
// ---------------------------------------------------------------------------

/**
 * Shape returned by {@link createDescriptionToWDLPrompt}.
 *
 * - `system` — the system prompt sent to the LLM.
 * - `buildUserMessage` — builds the user-turn content from a structured
 *    workflow description (Phase 1 output) and the current context including
 *    the WDL schema.
 */
export interface DescriptionToWDLPrompt {
  /** System prompt containing instructions and few-shot examples. */
  system: string;
  /**
   * Build the user message that pairs with the system prompt.
   *
   * @param description - The structured workflow description from Phase 1.
   * @param context - Available APIs, triggers, integrations, and the WDL schema.
   * @returns A formatted string ready to be sent as the user message.
   */
  buildUserMessage(
    description: string,
    context: PromptContext & { wdlSchema: string },
  ): string;
}

// ---------------------------------------------------------------------------
// Phase 2 few-shot examples
// ---------------------------------------------------------------------------

const WDL_FEW_SHOT_EXAMPLES = `
### Example 1 — Simple 3-step linear workflow

**Structured description (input):**

**Workflow name:** Auto-triage new issues
**Trigger:** project_tracker.issue_created — fires when a new issue is created.

**Steps:**
1. Call \`project_tracker.addLabel\` with label "needs-triage" on the new issue.
2. Call \`project_tracker.getOnCallEngineer\` to look up the current on-call engineer.
3. Call \`project_tracker.assignIssue\` to assign the issue to the engineer returned in step 2.

**APIs used:**
- project_tracker.addLabel (permission: issues:write)
- project_tracker.getOnCallEngineer (permission: team:read)
- project_tracker.assignIssue (permission: issues:write)

**Integrations needed:**
- project_tracker

**Permissions required:**
- issues:write — Modify issues (normal)
- team:read — Read team membership (normal)

**WDL JSON (output):**

\`\`\`json
{
  "version": "1",
  "id": "auto-triage-new-issues",
  "name": "Auto-triage new issues",
  "trigger": {
    "type": "event",
    "event": "project_tracker.issue_created"
  },
  "permissions": ["issues:write", "team:read"],
  "integrations": ["project_tracker"],
  "steps": [
    {
      "id": "add-label",
      "name": "Add triage label",
      "type": "api_call",
      "api": "project_tracker.addLabel",
      "input": {
        "issue_id": "{{ trigger.issue.id }}",
        "label": "needs-triage"
      },
      "output": {
        "label_result": "$.result"
      }
    },
    {
      "id": "get-oncall",
      "name": "Look up on-call engineer",
      "type": "api_call",
      "api": "project_tracker.getOnCallEngineer",
      "depends_on": ["add-label"],
      "output": {
        "engineer_id": "$.engineer.id"
      }
    },
    {
      "id": "assign-issue",
      "name": "Assign issue to on-call engineer",
      "type": "api_call",
      "api": "project_tracker.assignIssue",
      "depends_on": ["get-oncall"],
      "input": {
        "issue_id": "{{ trigger.issue.id }}",
        "assignee_id": "{{ steps.get-oncall.engineer_id }}"
      },
      "output": {
        "assignment_result": "$.result"
      }
    }
  ]
}
\`\`\`

---

### Example 2 — Conditional branching workflow

**Structured description (input):**

**Workflow name:** Auto-lint pull requests
**Trigger:** code_repo.pull_request_opened — fires when a pull request is opened.

**Steps:**
1. Call \`code_repo.runLinter\` on the pull request's head commit.
2. **If** the linter result status is "failed":
   2a. Call \`code_repo.postComment\` on the PR with a message asking the author to fix lint errors.
**Else:**
   2b. Call \`code_repo.approvePullRequest\` to approve the PR.

**APIs used:**
- code_repo.runLinter (permission: checks:write)
- code_repo.postComment (permission: pull_requests:write)
- code_repo.approvePullRequest (permission: pull_requests:write)

**Integrations needed:**
- code_repo

**Permissions required:**
- checks:write — Run and report check results (normal)
- pull_requests:write — Comment on and approve pull requests (normal)

**WDL JSON (output):**

\`\`\`json
{
  "version": "1",
  "id": "auto-lint-pull-requests",
  "name": "Auto-lint pull requests",
  "trigger": {
    "type": "event",
    "event": "code_repo.pull_request_opened"
  },
  "permissions": ["checks:write", "pull_requests:write"],
  "integrations": ["code_repo"],
  "steps": [
    {
      "id": "run-linter",
      "name": "Run linter on PR head commit",
      "type": "api_call",
      "api": "code_repo.runLinter",
      "input": {
        "commit_sha": "{{ trigger.pull_request.head_sha }}"
      },
      "output": {
        "lint_status": "$.status",
        "lint_errors": "$.errors"
      }
    },
    {
      "id": "check-lint-result",
      "name": "Check if linting failed",
      "type": "condition",
      "depends_on": ["run-linter"],
      "condition": "{{ steps.run-linter.lint_status == 'failed' }}",
      "if_true": "post-comment",
      "if_false": "approve-pr"
    },
    {
      "id": "post-comment",
      "name": "Post comment asking author to fix lint errors",
      "type": "api_call",
      "api": "code_repo.postComment",
      "depends_on": ["check-lint-result"],
      "input": {
        "pr_id": "{{ trigger.pull_request.id }}",
        "body": "Lint errors found. Please fix the following issues:\\n{{ steps.run-linter.lint_errors }}"
      },
      "output": {
        "comment_id": "$.id"
      }
    },
    {
      "id": "approve-pr",
      "name": "Approve the pull request",
      "type": "api_call",
      "api": "code_repo.approvePullRequest",
      "depends_on": ["check-lint-result"],
      "input": {
        "pr_id": "{{ trigger.pull_request.id }}"
      },
      "output": {
        "approval_result": "$.result"
      }
    }
  ]
}
\`\`\`
`.trim();

// ---------------------------------------------------------------------------
// Phase 2 system prompt
// ---------------------------------------------------------------------------

const WDL_SYSTEM_PROMPT = `You are Vertebra's WDL generator. Your job is to take a structured workflow
description (produced by Phase 1) and generate a valid WDL (Workflow Definition
Language) v1 JSON document.

## CRITICAL RULES

- Your output MUST be **valid JSON only**. No markdown fences, no commentary,
  no explanation — just the raw JSON object.
- The JSON MUST conform to the WDL v1 schema provided in the user message.
- Every workflow MUST include these required top-level fields:
  \`version\` (always "1"), \`id\`, \`name\`, \`trigger\`, \`steps\`.

## Step IDs

- Step IDs must be lowercase, using only alphanumeric characters, hyphens, and
  underscores (regex: \`^[a-z][a-z0-9_-]*$\`).
- Each step ID must be unique within the workflow.

## Dependencies

- Use the \`depends_on\` array to express ordering between steps.
- The first step has no \`depends_on\`. Each subsequent step in a linear chain
  depends on the previous step.

## Conditional branching

- For if/else branches, use a step with \`"type": "condition"\`.
- Set \`condition\` to a \`{{ }}\` template expression that evaluates to a boolean.
- Set \`if_true\` and/or \`if_false\` to the IDs of the branch target steps.
- Both branch targets must have \`depends_on\` pointing to the condition step.

## Template expressions

- Use \`{{ trigger.<field> }}\` to reference trigger event data.
- Use \`{{ steps.<step-id>.<output-var> }}\` to reference outputs from earlier steps.

## Permissions and integrations

- Include ALL permissions referenced by the APIs used in a top-level
  \`permissions\` array (deduplicated).
- Include ALL integration identifiers in a top-level \`integrations\` array
  (deduplicated).

## Workflow ID

- Derive the workflow ID from the workflow name by lowercasing, replacing
  spaces with hyphens, and removing special characters.

## Few-shot examples

${WDL_FEW_SHOT_EXAMPLES}
`.trim();

// ---------------------------------------------------------------------------
// Phase 2 public factory
// ---------------------------------------------------------------------------

/**
 * Create the Phase 2 prompt pair (system + user-message builder) that
 * converts a structured workflow description into valid WDL v1 JSON.
 *
 * The system prompt instructs the LLM to output **only** valid JSON conforming
 * to the WDL v1 schema. Two few-shot examples are embedded: one for a simple
 * linear workflow and one for a conditional branching workflow.
 *
 * @returns A {@link DescriptionToWDLPrompt} containing the system prompt and
 *   a helper to build the user message.
 *
 * @example
 * ```ts
 * import { createDescriptionToWDLPrompt } from '@vertebra/core';
 *
 * const prompt = createDescriptionToWDLPrompt();
 *
 * const userMsg = prompt.buildUserMessage(
 *   phase1Output, // structured description string from Phase 1
 *   {
 *     apis: [
 *       { name: 'email.send', description: 'Send an email', permission: 'email:send', riskLevel: 'critical' },
 *     ],
 *     triggers: [
 *       { name: 'auth.user_created', description: 'Fires when a new user signs up' },
 *     ],
 *     integrations: ['email', 'auth'],
 *     wdlSchema: '{ ... }', // compact JSON representation of the WDL v1 schema
 *   },
 * );
 *
 * // Send prompt.system as the system message and userMsg as the user message
 * // to your LLM of choice. The response will be raw WDL JSON.
 * ```
 */
export function createDescriptionToWDLPrompt(): DescriptionToWDLPrompt {
  return {
    system: WDL_SYSTEM_PROMPT,
    buildUserMessage: buildWDLUserMessage,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Format the user message including the NL input and available context.
 *
 * @internal
 */
function buildUserMessage(
  naturalLanguage: string,
  context: PromptContext,
): string {
  const sections: string[] = [];

  // --- User request ---
  sections.push(`## User request\n\n${naturalLanguage}`);

  // --- Available APIs ---
  if (context.apis.length > 0) {
    const rows = context.apis
      .map(
        (a) =>
          `- \`${a.name}\` — ${a.description} (permission: ${a.permission}, risk: ${a.riskLevel})`,
      )
      .join('\n');
    sections.push(`## Available APIs\n\n${rows}`);
  }

  // --- Available triggers ---
  if (context.triggers.length > 0) {
    const rows = context.triggers
      .map((t) => `- \`${t.name}\` — ${t.description}`)
      .join('\n');
    sections.push(`## Available triggers\n\n${rows}`);
  }

  // --- Available integrations ---
  if (context.integrations && context.integrations.length > 0) {
    const rows = context.integrations.map((i) => `- ${i}`).join('\n');
    sections.push(`## Available integrations\n\n${rows}`);
  }

  return sections.join('\n\n');
}

/**
 * Build the user message for Phase 2 (Description -> WDL).
 *
 * Includes the structured description, WDL schema, available APIs with their
 * schemas, available triggers with their schemas, and available integrations.
 *
 * @internal
 */
function buildWDLUserMessage(
  description: string,
  context: PromptContext & { wdlSchema: string },
): string {
  const sections: string[] = [];

  // --- Structured description from Phase 1 ---
  sections.push(`## Structured workflow description\n\n${description}`);

  // --- WDL schema ---
  sections.push(`## WDL v1 schema\n\n\`\`\`json\n${context.wdlSchema}\n\`\`\``);

  // --- Available APIs ---
  if (context.apis.length > 0) {
    const rows = context.apis
      .map(
        (a) =>
          `- \`${a.name}\` — ${a.description} (permission: ${a.permission}, risk: ${a.riskLevel})`,
      )
      .join('\n');
    sections.push(`## Available APIs\n\n${rows}`);
  }

  // --- Available triggers ---
  if (context.triggers.length > 0) {
    const rows = context.triggers
      .map((t) => `- \`${t.name}\` — ${t.description}`)
      .join('\n');
    sections.push(`## Available triggers\n\n${rows}`);
  }

  // --- Available integrations ---
  if (context.integrations && context.integrations.length > 0) {
    const rows = context.integrations.map((i) => `- ${i}`).join('\n');
    sections.push(`## Available integrations\n\n${rows}`);
  }

  return sections.join('\n\n');
}
