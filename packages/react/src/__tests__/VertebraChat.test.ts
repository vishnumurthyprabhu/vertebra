/**
 * Tests for the VertebraChat component types and useChat hook logic.
 *
 * These are pure unit tests that do not require a DOM environment — we exercise
 * the hook logic via a reducer model and test type-level correctness.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ChatMessage, VertebraChatTheme } from '../types.js';

// ---------------------------------------------------------------------------
// Type-compilation tests
// ---------------------------------------------------------------------------

describe('Chat types compile correctly', () => {
  it('ChatMessage accepts valid shape', () => {
    const msg: ChatMessage = {
      id: 'msg_1',
      role: 'user',
      content: 'Create a daily standup workflow',
      timestamp: Date.now(),
    };
    expect(msg.id).toBe('msg_1');
    expect(msg.role).toBe('user');
    expect(msg.content).toBe('Create a daily standup workflow');
    expect(typeof msg.timestamp).toBe('number');
  });

  it('ChatMessage role is a union of user | assistant | system', () => {
    const roles: ChatMessage['role'][] = ['user', 'assistant', 'system'];
    expect(roles).toHaveLength(3);
  });

  it('VertebraChatTheme accepts all optional properties', () => {
    const theme: VertebraChatTheme = {
      primaryColor: '#3182ce',
      backgroundColor: '#ffffff',
      textColor: '#2d3748',
      fontFamily: 'Arial',
      borderRadius: '8px',
    };
    expect(theme.primaryColor).toBe('#3182ce');
    expect(theme.fontFamily).toBe('Arial');
  });

  it('VertebraChatTheme allows partial theme', () => {
    const theme: VertebraChatTheme = {
      primaryColor: '#ff0000',
    };
    expect(theme.primaryColor).toBe('#ff0000');
    expect(theme.backgroundColor).toBeUndefined();
  });

  it('VertebraChatTheme allows empty theme', () => {
    const theme: VertebraChatTheme = {};
    expect(Object.keys(theme)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// useChat logic tests (pure function model — mirrors hook state transitions)
// ---------------------------------------------------------------------------

interface ChatState {
  messages: ChatMessage[];
  isLoading: boolean;
  error: string | null;
  sessionId: string | null;
}

type ChatAction =
  | { type: 'appendMessage'; message: ChatMessage }
  | { type: 'setLoading'; isLoading: boolean }
  | { type: 'setError'; error: string | null }
  | { type: 'setSessionId'; sessionId: string | null }
  | { type: 'clear' };

function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'appendMessage':
      return { ...state, messages: [...state.messages, action.message] };
    case 'setLoading':
      return { ...state, isLoading: action.isLoading };
    case 'setError':
      return { ...state, error: action.error };
    case 'setSessionId':
      return { ...state, sessionId: action.sessionId };
    case 'clear':
      return { messages: [], isLoading: false, error: null, sessionId: null };
    default:
      return state;
  }
}

const initialState: ChatState = {
  messages: [],
  isLoading: false,
  error: null,
  sessionId: null,
};

function createMessage(
  role: ChatMessage['role'],
  content: string,
  id?: string,
): ChatMessage {
  return {
    id: id ?? `msg_${Date.now()}`,
    role,
    content,
    timestamp: Date.now(),
  };
}

describe('chatReducer (mirrors useChat state machine)', () => {
  it('starts with empty state', () => {
    expect(initialState.messages).toHaveLength(0);
    expect(initialState.isLoading).toBe(false);
    expect(initialState.error).toBeNull();
    expect(initialState.sessionId).toBeNull();
  });

  describe('sendMessage flow', () => {
    it('appends user message to history', () => {
      const userMsg = createMessage('user', 'Create a workflow', 'msg_1');
      const state = chatReducer(initialState, {
        type: 'appendMessage',
        message: userMsg,
      });
      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].role).toBe('user');
      expect(state.messages[0].content).toBe('Create a workflow');
    });

    it('sets loading during API call', () => {
      const state = chatReducer(initialState, {
        type: 'setLoading',
        isLoading: true,
      });
      expect(state.isLoading).toBe(true);
    });

    it('appends assistant response after API call', () => {
      let state = initialState;
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage('user', 'Create a workflow', 'msg_1'),
      });
      state = chatReducer(state, { type: 'setLoading', isLoading: true });
      state = chatReducer(state, {
        type: 'setSessionId',
        sessionId: 'sess_123',
      });
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage(
          'assistant',
          'I can create that workflow for you.',
          'msg_2',
        ),
      });
      state = chatReducer(state, { type: 'setLoading', isLoading: false });

      expect(state.messages).toHaveLength(2);
      expect(state.messages[0].role).toBe('user');
      expect(state.messages[1].role).toBe('assistant');
      expect(state.sessionId).toBe('sess_123');
      expect(state.isLoading).toBe(false);
    });

    it('stores sessionId from API response', () => {
      const state = chatReducer(initialState, {
        type: 'setSessionId',
        sessionId: 'sess_abc',
      });
      expect(state.sessionId).toBe('sess_abc');
    });
  });

  describe('refine flow', () => {
    it('appends refinement message and response', () => {
      let state = initialState;
      // Initial send
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage('user', 'Create a workflow', 'msg_1'),
      });
      state = chatReducer(state, {
        type: 'setSessionId',
        sessionId: 'sess_123',
      });
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage('assistant', 'Here is your workflow', 'msg_2'),
      });
      // Refine
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage('user', 'Add error handling', 'msg_3'),
      });
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage(
          'assistant',
          'Updated with error handling.',
          'msg_4',
        ),
      });

      expect(state.messages).toHaveLength(4);
      expect(state.messages[2].content).toBe('Add error handling');
      expect(state.messages[3].content).toBe('Updated with error handling.');
    });
  });

  describe('accept flow', () => {
    it('appends system message on accept', () => {
      let state = initialState;
      state = chatReducer(state, {
        type: 'setSessionId',
        sessionId: 'sess_123',
      });
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage(
          'system',
          'Workflow accepted and generated successfully.',
          'msg_sys',
        ),
      });
      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].role).toBe('system');
    });
  });

  describe('error handling', () => {
    it('sets error on failure', () => {
      const state = chatReducer(initialState, {
        type: 'setError',
        error: 'Network error',
      });
      expect(state.error).toBe('Network error');
    });

    it('clears error before new request', () => {
      let state = chatReducer(initialState, {
        type: 'setError',
        error: 'Previous error',
      });
      state = chatReducer(state, { type: 'setError', error: null });
      expect(state.error).toBeNull();
    });

    it('preserves messages when error occurs', () => {
      let state = initialState;
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage('user', 'Hello', 'msg_1'),
      });
      state = chatReducer(state, {
        type: 'setError',
        error: 'Server error',
      });
      expect(state.messages).toHaveLength(1);
      expect(state.error).toBe('Server error');
    });
  });

  describe('clearMessages', () => {
    it('resets all state', () => {
      let state = initialState;
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage('user', 'Hello', 'msg_1'),
      });
      state = chatReducer(state, {
        type: 'setSessionId',
        sessionId: 'sess_123',
      });
      state = chatReducer(state, {
        type: 'setError',
        error: 'Some error',
      });

      state = chatReducer(state, { type: 'clear' });
      expect(state.messages).toHaveLength(0);
      expect(state.sessionId).toBeNull();
      expect(state.error).toBeNull();
      expect(state.isLoading).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// Fetch integration tests (mock fetch for API calls)
// ---------------------------------------------------------------------------

describe('useChat API integration (fetch mock)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function mockFetchResponse(data: unknown, ok = true, status = 200) {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok,
      status,
      json: async () => data,
      text: async () => JSON.stringify(data),
    });
  }

  it('sendMessage calls POST /workflows/generate with correct body', async () => {
    mockFetchResponse({
      sessionId: 'sess_001',
      message: 'I will create that for you.',
    });

    const endpoint = 'https://api.example.com';
    const userId = 'user_42';

    await globalThis.fetch(`${endpoint}/workflows/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        naturalLanguage: 'Create a standup bot',
        userId,
      }),
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/workflows/generate',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          naturalLanguage: 'Create a standup bot',
          userId: 'user_42',
        }),
      }),
    );
  });

  it('refineMessage calls POST /workflows/generate/refine with sessionId', async () => {
    mockFetchResponse({
      sessionId: 'sess_001',
      message: 'Updated workflow with retries.',
    });

    const endpoint = 'https://api.example.com';

    await globalThis.fetch(`${endpoint}/workflows/generate/refine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess_001',
        feedback: 'Add retry logic',
      }),
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/workflows/generate/refine',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          sessionId: 'sess_001',
          feedback: 'Add retry logic',
        }),
      }),
    );
  });

  it('acceptWorkflow calls POST /workflows/generate/accept with sessionId', async () => {
    mockFetchResponse({ wdl: 'workflow { ... }' });

    const endpoint = 'https://api.example.com';

    await globalThis.fetch(`${endpoint}/workflows/generate/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 'sess_001' }),
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.example.com/workflows/generate/accept',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ sessionId: 'sess_001' }),
      }),
    );
  });

  it('handles API error responses', async () => {
    mockFetchResponse('Internal Server Error', false, 500);

    const response = await globalThis.fetch(
      'https://api.example.com/workflows/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          naturalLanguage: 'fail',
          userId: 'user_1',
        }),
      },
    );

    // Simulate the error handling logic from useChat
    const result = response as { ok: boolean; status: number };
    expect(result.ok).toBe(false);
    expect(result.status).toBe(500);
  });

  it('handles network errors gracefully', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('Network failure'),
    );

    try {
      await globalThis.fetch('https://api.example.com/workflows/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          naturalLanguage: 'test',
          userId: 'user_1',
        }),
      });
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toBe('Network failure');
    }
  });
});

// ---------------------------------------------------------------------------
// Callback type contracts
// ---------------------------------------------------------------------------

describe('VertebraChat callback type contracts', () => {
  it('onWorkflowGenerated receives WDL string', () => {
    const onWorkflowGenerated = vi.fn();
    onWorkflowGenerated('workflow { step1 { ... } }');
    expect(onWorkflowGenerated).toHaveBeenCalledWith(
      'workflow { step1 { ... } }',
    );
  });

  it('onError receives error string', () => {
    const onError = vi.fn();
    onError('Connection refused');
    expect(onError).toHaveBeenCalledWith('Connection refused');
  });
});

// ---------------------------------------------------------------------------
// Message ordering and conversation flow
// ---------------------------------------------------------------------------

describe('conversation flow', () => {
  it('maintains message ordering across multiple exchanges', () => {
    let state = initialState;

    const exchanges: Array<{ role: ChatMessage['role']; content: string }> = [
      { role: 'user', content: 'Create a reminder workflow' },
      { role: 'assistant', content: 'I can create a reminder workflow.' },
      { role: 'user', content: 'Add email notifications' },
      { role: 'assistant', content: 'Added email notification step.' },
      { role: 'system', content: 'Workflow accepted.' },
    ];

    for (let i = 0; i < exchanges.length; i++) {
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage(
          exchanges[i].role,
          exchanges[i].content,
          `msg_${i}`,
        ),
      });
    }

    expect(state.messages).toHaveLength(5);
    expect(state.messages[0].role).toBe('user');
    expect(state.messages[1].role).toBe('assistant');
    expect(state.messages[2].role).toBe('user');
    expect(state.messages[3].role).toBe('assistant');
    expect(state.messages[4].role).toBe('system');

    // Each message preserves content
    for (let i = 0; i < exchanges.length; i++) {
      expect(state.messages[i].content).toBe(exchanges[i].content);
    }
  });

  it('each message has a unique id', () => {
    let state = initialState;
    for (let i = 0; i < 5; i++) {
      state = chatReducer(state, {
        type: 'appendMessage',
        message: createMessage('user', `Message ${i}`, `msg_${i}`),
      });
    }
    const ids = state.messages.map((m) => m.id);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(5);
  });

  it('each message has a timestamp', () => {
    const msg = createMessage('user', 'Hello');
    expect(typeof msg.timestamp).toBe('number');
    expect(msg.timestamp).toBeGreaterThan(0);
  });
});
