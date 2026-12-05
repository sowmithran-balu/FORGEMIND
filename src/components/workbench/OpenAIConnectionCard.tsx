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
    ? 'border-emerald-700/50 bg-emerald-950/40 text-emerald-300'
    : connecting || status.status === 'Connecting'
      ? 'border-amber-700/50 bg-amber-950/40 text-amber-300'
      : 'border-[#2E323B] bg-[#141518] text-[#9CA3AF]';

  return (
    <div
      className={`rounded border border-[#2A2D34] bg-[#18191D] text-xs text-[#CCCCCC] ${
        compact ? 'p-3 space-y-2' : 'p-4 space-y-3'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 font-semibold text-[#F4F4F5]">
            <KeyRound className="h-3.5 w-3.5 text-[#3B82F6]" />
            <span>OpenAI — GPT-4o Mini</span>
          </div>
          <div className="text-[11px] text-[#8A8F98]">
            Cloud AI · Connection mode: RAM-only credentials
          </div>
        </div>
        <span className={`rounded border px-2 py-0.5 font-mono text-[10.5px] ${statusBadgeClass}`}>
          {connecting ? 'Connecting' : status.status}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5 rounded border border-[#25272D] bg-[#131417] p-2 text-[11px]">
        <div>
          <span className="text-[#8A8F98]">Provider:</span>{' '}
          <span className="text-[#E4E4E7]">OpenAI</span>
        </div>
        <div>
          <span className="text-[#8A8F98]">Model:</span>{' '}
          <span className="font-mono text-[#E4E4E7]">GPT-4o Mini</span>
        </div>
        <div>
          <span className="text-[#8A8F98]">Availability:</span>{' '}
          <span className={status.model_available ? 'text-emerald-300' : 'text-[#9CA3AF]'}>
            {status.model_available ? 'Available' : 'Unavailable'}
          </span>
        </div>
        <div>
          <span className="text-[#8A8F98]">Storage:</span>{' '}
          <span className="text-[#93C5FD]">Python backend RAM only</span>
        </div>
      </div>

      {status.connected ? (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] text-emerald-300">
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
              className="inline-flex items-center gap-1 rounded border border-[#2E323B] bg-[#202127] px-2.5 py-1 text-[11px] text-[#E4E4E7] hover:bg-[#2A2D34] disabled:opacity-50"
            >
              <ShieldCheck className="h-3 w-3 text-[#3B82F6]" />
              {testing ? 'Testing...' : 'Test Connection'}
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1 rounded border border-rose-800/50 bg-rose-950/30 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-950/60"
            >
              <Unplug className="h-3 w-3" />
              Disconnect
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="ml-auto text-[11px] text-[#8A8F98] hover:text-white"
              >
                Done
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleConnect} autoComplete="off" className="space-y-2">
          <div className="flex items-center gap-1 rounded border border-[#2E323B] bg-[#121316] px-2 py-1 focus-within:border-[#3B82F6]">
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="Paste OpenAI API key (sk-...) — RAM only"
              autoComplete="new-password"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent font-mono text-[11.5px] text-[#E4E4E7] outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              title={showKey ? 'Hide key' : 'Show key'}
              className="p-1 text-[#8A8F98] hover:text-[#E4E4E7]"
            >
              {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCancel}
              className="rounded border border-[#2E323B] px-2.5 py-1 text-[11px] text-[#9CA3AF] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={connecting || !apiKeyInput.trim()}
              className="inline-flex items-center gap-1 rounded bg-[#2563EB] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50"
            >
              {connecting ? <Loader2 className="h-3 w-3 animate-spin" /> : <PlugZap className="h-3 w-3" />}
              {connecting ? 'Validating...' : 'Connect'}
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="text-[11px] text-[#8A8F98] hover:text-white"
              >
                Close
              </button>
            )}
          </div>
        </form>
      )}

      {(errorMsg || status.error) && (
        <div className="flex items-start gap-1.5 rounded border border-rose-800/40 bg-rose-950/30 p-2 text-[11px] text-rose-300">
          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{errorMsg || status.error}</span>
        </div>
      )}
    </div>
  );
};
