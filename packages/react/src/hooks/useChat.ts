import { useCallback, useRef, useState } from 'react';
import type { ChatMessage } from '../types.js';

/**
 * Options for the {@link useChat} hook.
 */
export interface UseChatOptions {
  endpoint: string;
  userId: string;
}

export interface UseChatReturn {
  messages: ChatMessage[];
  isLoading: boolean;
  error: string | null;
  sessionId: string | null;
  sendMessage: (content: string) => Promise<void>;
  refineMessage: (feedback: string) => Promise<void>;
  acceptWorkflow: () => Promise<string | null>;
  clearMessages: () => void;
}

/** Generate a simple unique id for messages. */
function generateId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Hook for managing a chat conversation with the Vertebra workflow generation API.
 *
 * Handles sending messages, refining workflows, and accepting generated workflows.
 * All API communication uses `fetch` — no external dependencies.
 */
export function useChat(options: UseChatOptions): UseChatReturn {
  const { endpoint, userId } = options;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  const appendMessage = useCallback(
    (role: ChatMessage['role'], content: string): ChatMessage => {
      const message: ChatMessage = {
        id: generateId(),
        role,
        content,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, message]);
      return message;
    },
    [],
  );

  const sendMessage = useCallback(
    async (content: string) => {
      if (!content.trim()) return;

      setError(null);
      appendMessage('user', content);
      setIsLoading(true);

      try {
        const response = await fetch(`${endpoint}/workflows/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ naturalLanguage: content, userId }),
        });

        if (!response.ok) {
          const errorText = await response.text().catch(() => 'Request failed');
          throw new Error(errorText || `HTTP ${response.status}`);
        }

        const data = await response.json();

        if (data.sessionId) {
          sessionIdRef.current = data.sessionId;
        }

        const assistantContent =
          data.message ?? data.description ?? JSON.stringify(data);
        appendMessage('assistant', assistantContent);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [endpoint, userId, appendMessage],
  );

  const refineMessage = useCallback(
    async (feedback: string) => {
      if (!feedback.trim() || !sessionIdRef.current) return;

      setError(null);
      appendMessage('user', feedback);
      setIsLoading(true);

      try {
        const response = await fetch(`${endpoint}/workflows/generate/refine`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: sessionIdRef.current,
            feedback,
          }),
        });

        if (!response.ok) {
          const errorText = await response.text().catch(() => 'Request failed');
          throw new Error(errorText || `HTTP ${response.status}`);
        }

        const data = await response.json();

        if (data.sessionId) {
          sessionIdRef.current = data.sessionId;
        }

        const assistantContent =
          data.message ?? data.description ?? JSON.stringify(data);
        appendMessage('assistant', assistantContent);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [endpoint, appendMessage],
  );

  const acceptWorkflow = useCallback(async (): Promise<string | null> => {
    if (!sessionIdRef.current) return null;

    setError(null);
    setIsLoading(true);

    try {
      const response = await fetch(`${endpoint}/workflows/generate/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: sessionIdRef.current }),
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'Request failed');
        throw new Error(errorText || `HTTP ${response.status}`);
      }

      const data = await response.json();
      const wdl = data.wdl ?? null;

      if (wdl) {
        appendMessage('system', 'Workflow accepted and generated successfully.');
      }

      return wdl;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [endpoint, appendMessage]);

  const clearMessages = useCallback(() => {
    setMessages([]);
    setError(null);
    sessionIdRef.current = null;
  }, []);

  return {
    messages,
    isLoading,
    error,
    sessionId: sessionIdRef.current,
    sendMessage,
    refineMessage,
    acceptWorkflow,
    clearMessages,
  };
}
