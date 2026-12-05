const DEFAULT_MODEL = 'gemini-3-flash-preview';
let runtimeApiKey = '';
const activeControllers = new Map();
const pendingApprovals = new Map();

function setApiKey(key) {
  runtimeApiKey = String(key || '').trim();
  return { configured: Boolean(runtimeApiKey || process.env.GEMINI_API_KEY) };
}

function getStatus() {
  const key = runtimeApiKey || process.env.GEMINI_API_KEY || '';
  return {
    configured: Boolean(key),
    defaultModel: DEFAULT_MODEL,
  };
}

function clearSession(_sessionId) {
  return { cleared: true };
}

function stopRequest(requestId) {
  const ctrl = activeControllers.get(requestId);
  if (!ctrl) return { stopped: false };
  ctrl.abort();
  activeControllers.delete(requestId);
  return { stopped: true };
}

function resolveApproval(approvalId, approved) {
  const entry = pendingApprovals.get(approvalId);
  if (!entry) return { resolved: false };
  pendingApprovals.delete(approvalId);
  entry.resolve(Boolean(approved));
  return { resolved: true, approved: Boolean(approved) };
}

async function runAgentTurn(req, emit = {}) {
  const key = runtimeApiKey || process.env.GEMINI_API_KEY || '';
  if (!key) {
    throw new Error('GEMINI_API_KEY is not configured. Add your Gemini API key first.');
  }
  const ctrl = new AbortController();
  activeControllers.set(req.id, ctrl);
  try {
    const model = req.model || DEFAULT_MODEL;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const body = {
      systemInstruction: req.systemPrompt ? { parts: [{ text: req.systemPrompt }] } : undefined,
      contents: [{ role: 'user', parts: [{ text: String(req.message || '') }] }],
    };
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      const txt = await resp.text();
      throw new Error(`Gemini API HTTP ${resp.status}: ${txt.slice(0, 300)}`);
    }
    const data = await resp.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p.text || '').join('');
    if (emit.onChunk && text) emit.onChunk({ id: req.id, text });
    if (emit.onDone) emit.onDone({ id: req.id, model });
    return { ok: true, model, text };
  } finally {
    activeControllers.delete(req.id);
  }
}

module.exports = {
  setApiKey,
  getStatus,
  clearSession,
  stopRequest,
  resolveApproval,
  runAgentTurn,
};
