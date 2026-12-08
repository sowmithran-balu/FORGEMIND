import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, PlugZap, ShieldCheck, Unplug, XCircle } from 'lucide-react';
import { engineClient, type OpenAIConnectionStatus } from '../../services/engineClient';

interface OpenAIConnectionCardProps {
  compact?: boolean;
  onStatusChange?: (status: OpenAIConnectionStatus) => void;
  onClose?: () => void;
}

export const OpenAIConnectionCard: React.FC<OpenAIConnectionCardProps> = ({
  compact = false,
  onStatusChange,
  onClose,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);
  const [status, setStatus] = useState<OpenAIConnectionStatus>({
    provider: 'openai',
    model: 'gpt-4o-mini',
    provider_type: 'Cloud AI',
    connected: false,
    status: 'Disconnected',
    credential_storage: 'Python backend RAM only',
    model_available: false,
    session_id: null,
    expires_at: null,
    idle_ttl_seconds: 1800,
    error: null,
  });
  const [connecting, setConnecting] = useState<boolean>(false);
  const [testing, setTesting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const attemptIdRef = useRef<string | null>(null);

  const syncStatus = useCallback(async () => {
    try {
      const next = await engineClient.openAiStatus();
      setStatus(next);
      onStatusChange?.(next);
    } catch {
      // backend offline
    }
  }, [onStatusChange]);

  useEffect(() => {
    syncStatus();
  }, [syncStatus]);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (!trimmed.startsWith('sk-') || trimmed.length < 15) {
      setErrorMsg("Enter a valid OpenAI API key starting with 'sk-'.");
      return;
    }
    setErrorMsg(null);
    setConnecting(true);
    const attemptId = `att-${Date.now()}`;
    attemptIdRef.current = attemptId;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStatus((prev) => ({ ...prev, status: 'Connecting', error: null }));

    try {
      const next = await engineClient.openAiConnect(trimmed, {
        attemptId,
        signal: ctrl.signal,
      });
      setApiKeyInput('');
      setShowKey(false);
      setStatus(next);
      onStatusChange?.(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OpenAI connection validation failed.';
      setErrorMsg(msg);
      await syncStatus();
    } finally {
      setConnecting(false);
      abortRef.current = null;
      attemptIdRef.current = null;
    }
  };

  const handleCancel = async () => {
    abortRef.current?.abort();
    const pendingAttempt = attemptIdRef.current || undefined;
    setApiKeyInput('');
    setShowKey(false);
    setErrorMsg(null);
    setConnecting(false);
    try {
      await engineClient.openAiCancel(pendingAttempt);
    } catch {
      // ignore if engine offline
    }
    const disconnected: OpenAIConnectionStatus = {
      ...status,
      connected: false,
      status: 'Disconnected',
      model_available: false,
      session_id: null,
      expires_at: null,
      error: null,
    };
    setStatus(disconnected);
    onStatusChange?.(disconnected);
  };

  const handleDisconnect = async () => {
    setApiKeyInput('');
    setErrorMsg(null);
    try {
      await engineClient.openAiDisconnect();
    } catch {
      // ignore
    }
    await syncStatus();
  };

  const handleTest = async () => {
    setTesting(true);
    setErrorMsg(null);
    try {
      const next = await engineClient.openAiTest();
      setStatus(next);
      onStatusChange?.(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setTesting(false);
    }
  };

  const statusBadgeClass = status.connected
    ? 'border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--lime)]'
    : connecting || status.status === 'Connecting'
      ? 'border-[var(--cobalt-border)] bg-[var(--cobalt-soft)] text-[var(--cobalt-text)]'
      : 'border-[var(--glass-border-subtle)] bg-[var(--bg-deep)] text-[var(--text-2)]';

  return (
    <div
      className={`rounded-[16px] border border-[var(--glass-border-subtle)] bg-[var(--surface-subtle)] text-xs text-[var(--text-1)] ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-1)]">
            <KeyRound className="h-3.5 w-3.5 text-[var(--cobalt-text)]" />
            <span>OpenAI — GPT-4o Mini</span>
          </div>
          <div className="text-[11.5px] text-[var(--text-2)]">
            Cloud AI · Connection mode: RAM-only credentials
          </div>
        </div>
        <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] ${statusBadgeClass}`}>
          {connecting ? 'Connecting' : status.status}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5 rounded-[14px] border border-[var(--glass-border-subtle)] bg-[var(--bg-deep)] p-2.5 text-[11px]">
        <div>
          <span className="text-[var(--text-2)]">Provider:</span>{' '}
          <span className="text-[var(--text-1)]">OpenAI</span>
        </div>
        <div>
          <span className="text-[var(--text-2)]">Model:</span>{' '}
          <span className="font-mono text-[var(--text-1)]">GPT-4o Mini</span>
        </div>
        <div>
          <span className="text-[var(--text-2)]">Availability:</span>{' '}
          <span className={status.model_available ? 'text-[var(--lime)]' : 'text-[var(--text-2)]'}>
            {status.model_available ? 'Available' : 'Unavailable'}
          </span>
        </div>
        <div>
          <span className="text-[var(--text-2)]">Storage:</span>{' '}
          <span className="text-[var(--cobalt-text)]">Python backend RAM only</span>
        </div>
      </div>

      {status.connected ? (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--lime)]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>
              Credential stored exclusively in Python backend RAM (never disk, DB, or browser storage).
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="lg-btn-secondary inline-flex items-center gap-1 px-3 py-1 text-[11px] disabled:opacity-50"
            >
              <ShieldCheck className="h-3 w-3 text-[var(--cobalt-text)]" />
              {testing ? 'Testing...' : 'Test connection'}
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="lg-btn-secondary inline-flex items-center gap-1 px-3 py-1 text-[11px] text-[var(--text-1)]"
            >
              <Unplug className="h-3 w-3" />
              Disconnect
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="ml-auto rounded-full px-2 py-1 text-[11px] text-[var(--text-2)] hover:text-[var(--text-1)]"
              >
                Done
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleConnect} autoComplete="off" className="space-y-2">
          <div className="flex items-center gap-1 rounded-full border border-[var(--glass-border)] bg-[var(--bg-deep)] px-3 py-1 focus-within:border-[var(--cobalt-text)]">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Paste OpenAI API key (sk-...) — RAM only"
              autoComplete="new-password"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent font-mono text-[11.5px] text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none"
            />
            <button
              type="button"
              aria-label={showKey ? 'Hide key' : 'Show key'}
              onClick={() => setShowKey((v) => !v)}
              title={showKey ? 'Hide key' : 'Show key'}
              className="rounded-full p-1 text-[var(--text-2)] hover:text-[var(--text-1)]"
            >
              {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCancel}
              className="lg-btn-secondary px-3 py-1 text-[11px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={connecting || !apiKeyInput.trim()}
              className="lg-btn-cobalt inline-flex items-center gap-1 px-3 py-1 text-[11px] disabled:opacity-50"
            >
              {connecting ? <Loader2 className="h-3 w-3 animate-spin" /> : <PlugZap className="h-3 w-3" />}
              {connecting ? 'Validating...' : 'Connect'}
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-full px-2 py-1 text-[11px] text-[var(--text-2)] hover:text-[var(--text-1)]"
              >
                Close
              </button>
            )}
          </div>
        </form>
      )}

      {(errorMsg || status.error) && (
        <div className="flex items-start gap-1.5 rounded-[14px] border border-[var(--lime-border)] bg-[var(--lime-soft)] p-2.5 text-[11px] text-[var(--lime)]">
          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{errorMsg || status.error}</span>
        </div>
      )}
    </div>
  );
};
