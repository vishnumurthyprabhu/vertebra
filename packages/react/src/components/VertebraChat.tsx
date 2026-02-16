import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ChatMessage, VertebraChatTheme } from '../types.js';
import { useChat } from '../hooks/useChat.js';

/* -------------------------------------------------------------------------- */
/*  Props                                                                     */
/* -------------------------------------------------------------------------- */

export interface VertebraChatProps {
  endpoint: string;
  userId: string;
  theme?: VertebraChatTheme;
  onWorkflowGenerated?: (wdl: string) => void;
  onError?: (error: string) => void;
  className?: string;
  placeholder?: string;
}

/* -------------------------------------------------------------------------- */
/*  Default theme                                                             */
/* -------------------------------------------------------------------------- */

const defaultTheme: Required<VertebraChatTheme> = {
  primaryColor: '#3182ce',
  backgroundColor: '#ffffff',
  textColor: '#2d3748',
  fontFamily:
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  borderRadius: '8px',
};

function resolveTheme(theme?: VertebraChatTheme): Required<VertebraChatTheme> {
  return { ...defaultTheme, ...theme };
}

/* -------------------------------------------------------------------------- */
/*  Inline styles factory (driven by theme)                                   */
/* -------------------------------------------------------------------------- */

function buildStyles(t: Required<VertebraChatTheme>) {
  return {
    container: {
      fontFamily: t.fontFamily,
      border: '1px solid #e2e8f0',
      borderRadius: t.borderRadius,
      background: t.backgroundColor,
      color: t.textColor,
      display: 'flex',
      flexDirection: 'column',
      height: '500px',
      maxWidth: '640px',
      overflow: 'hidden',
    } satisfies CSSProperties,

    messageList: {
      flex: 1,
      overflowY: 'auto',
      padding: '16px',
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
    } satisfies CSSProperties,

    userMessage: {
      alignSelf: 'flex-end',
      background: t.primaryColor,
      color: '#ffffff',
      padding: '10px 14px',
      borderRadius: '16px 16px 4px 16px',
      maxWidth: '80%',
      fontSize: '14px',
      lineHeight: '1.5',
      wordBreak: 'break-word',
    } satisfies CSSProperties,

    assistantMessage: {
      alignSelf: 'flex-start',
      background: '#f7fafc',
      color: t.textColor,
      padding: '10px 14px',
      borderRadius: '16px 16px 16px 4px',
      maxWidth: '80%',
      fontSize: '14px',
      lineHeight: '1.5',
      wordBreak: 'break-word',
    } satisfies CSSProperties,

    systemMessage: {
      alignSelf: 'center',
      background: '#edf2f7',
      color: '#718096',
      padding: '6px 12px',
      borderRadius: '12px',
      fontSize: '12px',
      fontStyle: 'italic',
    } satisfies CSSProperties,

    inputArea: {
      display: 'flex',
      gap: '8px',
      padding: '12px 16px',
      borderTop: '1px solid #e2e8f0',
      background: t.backgroundColor,
    } satisfies CSSProperties,

    textarea: {
      flex: 1,
      padding: '8px 12px',
      borderRadius: '6px',
      border: '1px solid #cbd5e0',
      fontFamily: t.fontFamily,
      fontSize: '14px',
      resize: 'none',
      minHeight: '40px',
      maxHeight: '120px',
      lineHeight: '1.4',
      color: t.textColor,
      outline: 'none',
    } satisfies CSSProperties,

    sendButton: {
      padding: '8px 16px',
      borderRadius: '6px',
      border: 'none',
      background: t.primaryColor,
      color: '#ffffff',
      fontWeight: 600,
      fontSize: '14px',
      cursor: 'pointer',
      alignSelf: 'flex-end',
      whiteSpace: 'nowrap',
    } satisfies CSSProperties,

    sendButtonDisabled: {
      background: '#a0aec0',
      cursor: 'not-allowed',
    } satisfies CSSProperties,

    loading: {
      alignSelf: 'flex-start',
      color: '#718096',
      fontSize: '13px',
      fontStyle: 'italic',
      padding: '6px 14px',
    } satisfies CSSProperties,

    error: {
      padding: '8px 12px',
      margin: '0 16px',
      background: '#fff5f5',
      color: '#c53030',
      borderRadius: '6px',
      fontSize: '13px',
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
    } satisfies CSSProperties,

    dismissBtn: {
      background: 'none',
      border: 'none',
      cursor: 'pointer',
      fontSize: '16px',
      color: '#c53030',
      padding: '0 0 0 12px',
    } satisfies CSSProperties,

    emptyState: {
      flex: 1,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#a0aec0',
      fontSize: '14px',
      fontStyle: 'italic',
    } satisfies CSSProperties,
  } as const;
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export function VertebraChat({
  endpoint,
  userId,
  theme,
  onWorkflowGenerated,
  onError,
  className,
  placeholder = 'Describe a workflow...',
}: VertebraChatProps): ReactNode {
  const resolvedTheme = resolveTheme(theme);
  const styles = buildStyles(resolvedTheme);

  const { messages, isLoading, error, sessionId, sendMessage, refineMessage, acceptWorkflow, clearMessages } =
    useChat({ endpoint, userId });

  const [inputValue, setInputValue] = useState('');
  const [dismissedError, setDismissedError] = useState(false);
  const messageListRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (messageListRef.current) {
      messageListRef.current.scrollTop = messageListRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  // Propagate errors to onError callback
  useEffect(() => {
    if (error && onError) {
      onError(error);
    }
  }, [error, onError]);

  const handleSend = useCallback(async () => {
    const trimmed = inputValue.trim();
    if (!trimmed || isLoading) return;

    setInputValue('');
    setDismissedError(false);

    if (sessionId) {
      await refineMessage(trimmed);
    } else {
      await sendMessage(trimmed);
    }
  }, [inputValue, isLoading, sessionId, sendMessage, refineMessage]);

  const handleAccept = useCallback(async () => {
    const wdl = await acceptWorkflow();
    if (wdl && onWorkflowGenerated) {
      onWorkflowGenerated(wdl);
    }
  }, [acceptWorkflow, onWorkflowGenerated]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  const displayError = !dismissedError && error;

  const messageStyleMap: Record<ChatMessage['role'], CSSProperties> = {
    user: styles.userMessage,
    assistant: styles.assistantMessage,
    system: styles.systemMessage,
  };

  return (
    <div className={className} style={styles.container}>
      {/* Error banner */}
      {displayError && (
        <div style={styles.error}>
          <span>{error}</span>
          <button
            type="button"
            style={styles.dismissBtn}
            onClick={() => setDismissedError(true)}
            aria-label="Dismiss error"
          >
            x
          </button>
        </div>
      )}

      {/* Message list */}
      {messages.length === 0 && !isLoading ? (
        <div style={styles.emptyState}>
          Start by describing the workflow you want to create.
        </div>
      ) : (
        <div ref={messageListRef} style={styles.messageList}>
          {messages.map((msg) => (
            <div key={msg.id} style={messageStyleMap[msg.role]}>
              {msg.content}
            </div>
          ))}
          {isLoading && <div style={styles.loading}>Thinking...</div>}
        </div>
      )}

      {/* Accept button (shown when a session is active and not loading) */}
      {sessionId && !isLoading && (
        <div style={{ padding: '0 16px 8px 16px', display: 'flex', gap: '8px' }}>
          <button
            type="button"
            style={{
              ...styles.sendButton,
              background: '#38a169',
              flex: 1,
            }}
            onClick={handleAccept}
          >
            Accept Workflow
          </button>
          <button
            type="button"
            style={{
              ...styles.sendButton,
              background: '#e2e8f0',
              color: '#4a5568',
            }}
            onClick={clearMessages}
          >
            Clear
          </button>
        </div>
      )}

      {/* Input area */}
      <div style={styles.inputArea}>
        <textarea
          style={styles.textarea}
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          rows={1}
          disabled={isLoading}
        />
        <button
          type="button"
          style={{
            ...styles.sendButton,
            ...(isLoading || !inputValue.trim()
              ? styles.sendButtonDisabled
              : {}),
          }}
          onClick={handleSend}
          disabled={isLoading || !inputValue.trim()}
        >
          Send
        </button>
      </div>
    </div>
  );
}
