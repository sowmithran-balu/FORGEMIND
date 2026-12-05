const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const taskService = require('./taskService.cjs');

const LAUNCH_SNIPPETS = {
  'node-launch': {
    label: 'Node.js: Launch Program',
    config: {
      name: 'Launch Program',
      type: 'node',
      request: 'launch',
      program: '${workspaceFolder}/index.js',
      cwd: '${workspaceFolder}',
      console: 'internalConsole',
    },
  },
  'node-attach': {
    label: 'Node.js: Attach by Port',
    config: {
      name: 'Attach to Node Process',
      type: 'node',
      request: 'attach',
      port: 9229,
      restart: false,
    },
  },
  'chrome-launch': {
    label: 'Chrome / Edge: Launch against localhost',
    config: {
      name: 'Launch Chrome against localhost',
      type: 'chrome',
      request: 'launch',
      url: 'http://localhost:5173',
      webRoot: '${workspaceFolder}',
    },
  },
  'python-file': {
    label: 'Python: Current File',
    config: {
      name: 'Python: Current File',
      type: 'python',
      request: 'launch',
      program: '${file}',
      cwd: '${workspaceFolder}',
    },
  },
  'electron-main': {
    label: 'Electron: Main Process',
    config: {
      name: 'Debug Electron Main',
      type: 'node',
      request: 'launch',
      program: '${workspaceFolder}/electron/main.cjs',
      cwd: '${workspaceFolder}',
    },
  },
};

function findLaunchJsonPath(rootPath) {
  const cleanRoot = path.resolve(rootPath || process.cwd());
  const fg = path.join(cleanRoot, '.forgemind', 'launch.json');
  if (fs.existsSync(fg)) return fg;
  const vs = path.join(cleanRoot, '.vscode', 'launch.json');
  if (fs.existsSync(vs)) return vs;
  return null;
}

function parseLaunchConfigurations(rootPath) {
  const cleanRoot = path.resolve(rootPath || process.cwd());
  const filePath = findLaunchJsonPath(cleanRoot);
  if (!filePath) {
    return {
      exists: false,
      filePath: path.join(cleanRoot, '.forgemind', 'launch.json'),
      configurations: [],
    };
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(taskService.stripJsonCommentsAndTrailingCommas(raw));
    const configurations = Array.isArray(parsed?.configurations) ? parsed.configurations : [];
    return { exists: true, filePath, configurations };
  } catch {
    return { exists: true, filePath, configurations: [] };
  }
}

function addLaunchConfiguration(rootPath, presetId) {
  const cleanRoot = path.resolve(rootPath || process.cwd());
  const existingPath = findLaunchJsonPath(cleanRoot);
  const filePath = existingPath || path.join(cleanRoot, '.forgemind', 'launch.json');
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  let doc = { version: '0.2.0', configurations: [] };
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(
        taskService.stripJsonCommentsAndTrailingCommas(fs.readFileSync(filePath, 'utf8'))
      );
      if (parsed && typeof parsed === 'object') {
        doc = parsed;
      }
      if (!Array.isArray(doc.configurations)) doc.configurations = [];
    } catch {
      doc = { version: '0.2.0', configurations: [] };
    }
  }

  const preset = LAUNCH_SNIPPETS[presetId] || LAUNCH_SNIPPETS['node-launch'];
  doc.configurations.push({ ...preset.config });
  fs.writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return { filePath, configurations: doc.configurations };
}

function resolveLaunchVariables(value, context) {
  if (typeof value !== 'string') return value;
  const wsFolder = path.resolve(context.workspaceFolder || process.cwd());
  const activeFile = context.filePath || '';
  return value
    .replace(/\$\{workspaceFolder\}/g, wsFolder)
    .replace(/\$\{file\}/g, activeFile)
    .replace(/\$\{fileBasename\}/g, activeFile ? path.basename(activeFile) : '')
    .replace(/\$\{fileDirname\}/g, activeFile ? path.dirname(activeFile) : wsFolder);
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

class DebugSessionManager {
  constructor(broadcastFn) {
    this.broadcast = broadcastFn;
    this.activeSession = null;
    this.seq = 1;
  }

  getProcessIds() {
    if (!this.activeSession?.proc?.pid) return [];
    return [
      {
        id: this.activeSession.id,
        name: `Debug: ${this.activeSession.name}`,
        pid: this.activeSession.proc.pid,
        isTask: true,
      },
    ];
  }

  getState() {
    if (!this.activeSession) {
      return { active: false, paused: false, sessionId: null, name: null, noDebug: false };
    }
    return {
      active: true,
      paused: Boolean(this.activeSession.paused),
      sessionId: this.activeSession.id,
      name: this.activeSession.name,
      noDebug: Boolean(this.activeSession.noDebug),
    };
  }

  emitEvent(event, body = {}) {
    this.broadcast('debug:event', { event, body, sessionId: this.activeSession?.id || null });
  }

  async sendCdp(method, params = {}) {
    const sess = this.activeSession;
    if (!sess || !sess.ws || sess.ws.readyState !== 1) {
      throw new Error('Debugger WebSocket is not connected');
    }
    const id = sess.cdpId++;
    return new Promise((resolve, reject) => {
      sess.pendingCdp.set(id, { resolve, reject });
      sess.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async applyBreakpointsToSession(breakpoints = []) {
    const sess = this.activeSession;
    if (!sess || sess.noDebug || !sess.ws || sess.ws.readyState !== 1) return [];

    // Remove previously registered CDP breakpoints cleanly
    for (const bpId of sess.cdpBreakpointIds) {
      try {
        await this.sendCdp('Debugger.removeBreakpoint', { breakpointId: bpId });
      } catch {
        // ignore stale breakpoint
      }
    }
    sess.cdpBreakpointIds = [];
    sess.logpoints.clear();

    const results = [];
    for (const bp of breakpoints) {
      if (!bp.enabled || !bp.filePath) continue;
      if (bp.kind === 'function') continue;
      const lineNum = Math.max(0, Number(bp.line) - 1);
      const colNum = bp.column ? Math.max(0, Number(bp.column) - 1) : undefined;
      const fileUrl = pathToFileURL(path.resolve(bp.filePath)).href;
      const urlRegex = `${escapeRegExp(fileUrl)}|${escapeRegExp(path.resolve(bp.filePath))}`;

      let condition = bp.condition || undefined;
      if (bp.kind === 'logpoint' && bp.logMessage) {
        // Logpoint evaluates an expression returning false after logging cleanly
        const escaped = JSON.stringify(String(bp.logMessage));
        condition = `(console.log(${escaped}), false)`;
      }

      try {
        const res = await this.sendCdp('Debugger.setBreakpointByUrl', {
          lineNumber: lineNum,
          columnNumber: colNum,
          urlRegex,
          condition,
        });
        if (res?.breakpointId) {
          sess.cdpBreakpointIds.push(res.breakpointId);
          results.push({ id: bp.id, verified: (res.locations?.length ?? 0) > 0 });
        } else {
          results.push({ id: bp.id, verified: false });
        }
      } catch {
        results.push({ id: bp.id, verified: false });
      }
    }

    this.emitEvent('breakpoints', { results });
    return results;
  }

  async resolveVariablesForFrame(callFrame) {
    const out = [];
    if (!callFrame || !Array.isArray(callFrame.scopeChain)) return out;
    for (const scope of callFrame.scopeChain.slice(0, 3)) {
      if (scope.type === 'global') continue;
      const objectId = scope.object?.objectId;
      if (!objectId) continue;
      try {
        const props = await this.sendCdp('Runtime.getProperties', {
          objectId,
          ownProperties: true,
          generatePreview: true,
        });
        const vars = (props?.result || [])
          .filter((p) => p.name && p.name !== 'this' && p.value)
          .slice(0, 30)
          .map((p) => ({
            name: p.name,
            value:
              p.value.value !== undefined
                ? JSON.stringify(p.value.value)
                : p.value.description || p.value.type,
            type: p.value.type || 'unknown',
          }));
        out.push({
          scopeName: scope.name ? `${scope.type} (${scope.name})` : scope.type,
          variables: vars,
        });
      } catch {
        // ignore scope error
      }
    }
    return out;
  }

  async handleCdpMessage(raw) {
    const sess = this.activeSession;
    if (!sess) return;
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    if (typeof msg.id === 'number') {
      const pending = sess.pendingCdp.get(msg.id);
      if (pending) {
        sess.pendingCdp.delete(msg.id);
        if (msg.error) pending.reject(new Error(msg.error.message || 'CDP Error'));
        else pending.resolve(msg.result);
      }
      return;
    }

    if (msg.method === 'Debugger.scriptParsed' && msg.params?.scriptId && msg.params?.url) {
      sess.scripts.set(msg.params.scriptId, msg.params.url);
    } else if (msg.method === 'Debugger.paused') {
      const frames = Array.isArray(msg.params?.callFrames) ? msg.params.callFrames : [];
      if (!sess.configuredDone) {
        // Initial --inspect-brk pause before configurationDone: apply breakpoints then resume!
        sess.configuredDone = true;
        await this.applyBreakpointsToSession(sess.initialBreakpoints || []);
        await this.sendCdp('Debugger.resume').catch(() => {});
        return;
      }

      sess.paused = true;
      sess.callFrames = frames.map((cf, idx) => {
        const url = sess.scripts.get(cf.location?.scriptId) || cf.url || '';
        let filePath = url;
        if (url.startsWith('file:///')) {
          try {
            filePath = decodeURIComponent(url.replace(/^file:\/\/\/?/, ''));
            if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(filePath)) {
              filePath = filePath.slice(1);
            }
          } catch {
            // keep url
          }
        }
        return {
          id: idx,
          callFrameId: cf.callFrameId,
          name: cf.functionName || '(anonymous)',
          filePath,
          line: (cf.location?.lineNumber ?? 0) + 1,
          column: (cf.location?.columnNumber ?? 0) + 1,
          _raw: cf,
        };
      });

      const topFrame = sess.callFrames[0];
      const scopes = topFrame ? await this.resolveVariablesForFrame(topFrame._raw) : [];
      this.emitEvent('stopped', {
        reason: msg.params?.reason || 'breakpoint',
        frames: sess.callFrames.map(({ _raw, ...rest }) => rest),
        scopes,
        activeFrameIndex: 0,
      });
    } else if (msg.method === 'Debugger.resumed') {
      sess.paused = false;
      this.emitEvent('continued', {});
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params?.args || [])
        .map((a) => (a.value !== undefined ? String(a.value) : a.description || a.type))
        .join(' ');
      this.emitEvent('output', { category: msg.params?.type || 'console', output: `${text}\n` });
    }
  }

  async connectInspectorWs(wsUrl, initialBreakpoints) {
    const sess = this.activeSession;
    if (!sess) return;
    if (typeof globalThis.WebSocket !== 'function') {
      throw new Error('WebSocket client unavailable in this Electron runtime.');
    }

    await new Promise((resolve, reject) => {
      const ws = new globalThis.WebSocket(wsUrl);
      sess.ws = ws;
      ws.addEventListener('open', async () => {
        try {
          await this.sendCdp('Runtime.enable');
          await this.sendCdp('Debugger.enable');
          await this.sendCdp('Runtime.runIfWaitingForDebugger').catch(() => {});
          resolve();
        } catch (err) {
          reject(err);
        }
      });
      ws.addEventListener('message', (ev) => {
        void this.handleCdpMessage(ev.data);
      });
      ws.addEventListener('error', (err) => {
        reject(new Error(err?.message || 'Inspector WebSocket error'));
      });
      ws.addEventListener('close', () => {
        if (this.activeSession === sess) {
          sess.paused = false;
        }
      });
    });

    sess.initialBreakpoints = initialBreakpoints;
  }

  async startSession({ workspaceFolder, filePath, config = {}, noDebug = false, breakpoints = [] }) {
    if (this.activeSession) {
      await this.terminateSession();
    }

    const sessionId = `dbg-${Date.now()}-${this.seq++}`;
    const type = String(config.type || (filePath?.endsWith('.py') ? 'python' : 'node'));
    const rawProgram = config.program || filePath || '${workspaceFolder}/index.js';
    const program = resolveLaunchVariables(rawProgram, { workspaceFolder, filePath });
    const cwd = resolveLaunchVariables(config.cwd || '${workspaceFolder}', { workspaceFolder, filePath });
    const args = Array.isArray(config.args) ? config.args.map((a) => resolveLaunchVariables(String(a), { workspaceFolder, filePath })) : [];
    const sessionName = config.name || `${type}: ${path.basename(program || 'program')}`;

    const session = {
      id: sessionId,
      name: sessionName,
      type,
      noDebug: Boolean(noDebug),
      paused: false,
      proc: null,
      ws: null,
      cdpId: 1,
      pendingCdp: new Map(),
      scripts: new Map(),
      cdpBreakpointIds: [],
      logpoints: new Map(),
      callFrames: [],
      initialBreakpoints: breakpoints,
      configuredDone: false,
      lastStartPayload: { workspaceFolder, filePath, config, noDebug, breakpoints },
    };
    this.activeSession = session;

    if (type === 'python') {
      const cmd = noDebug
        ? [program, ...args]
        : ['-m', 'debugpy', '--listen', '127.0.0.1:5678', '--wait-for-client', program, ...args];
      const proc = spawn('python', cmd, { cwd, windowsHide: true });
      session.proc = proc;
      proc.stdout?.on('data', (d) => this.emitEvent('output', { category: 'stdout', output: d.toString('utf8') }));
      proc.stderr?.on('data', (d) => {
        const text = d.toString('utf8');
        this.emitEvent('output', { category: 'stderr', output: text });
      });
      proc.on('close', (code) => {
        if (this.activeSession === session) {
          this.activeSession = null;
          this.emitEvent('terminated', { exitCode: code ?? 0 });
        }
      });
      this.emitEvent('initialized', { sessionId, name: sessionName, noDebug });
      return this.getState();
    }

    if (config.request === 'attach' && !noDebug) {
      const port = Number(config.port) || 9229;
      const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await listRes.json();
      const wsUrl = targets?.[0]?.webSocketDebuggerUrl;
      if (!wsUrl) throw new Error(`No inspectable Node target found on port ${port}`);
      await this.connectInspectorWs(wsUrl, breakpoints);
      this.emitEvent('initialized', { sessionId, name: sessionName, noDebug: false });
      return this.getState();
    }

    if (!program || !fs.existsSync(program)) {
      this.activeSession = null;
      throw new Error(`Program file does not exist: ${program}`);
    }

    const nodeArgs = noDebug ? [program, ...args] : ['--inspect-brk=0', program, ...args];
    const proc = spawn('node', nodeArgs, { cwd, windowsHide: true });
    session.proc = proc;

    proc.stdout?.on('data', (d) => {
      this.emitEvent('output', { category: 'stdout', output: d.toString('utf8') });
    });

    let wsConnected = false;
    proc.stderr?.on('data', (d) => {
      const text = d.toString('utf8');
      this.emitEvent('output', { category: 'stderr', output: text });
      if (!noDebug && !wsConnected) {
        const m = text.match(/ws:\/\/127\.0\.0\.1:\d+\/[^\s]+/);
        if (m) {
          wsConnected = true;
          void this.connectInspectorWs(m[0], session.initialBreakpoints).catch((err) => {
            this.emitEvent('output', { category: 'stderr', output: `${err.message}\n` });
          });
        }
      }
      if (text.includes('Waiting for the debugger to disconnect')) {
        try { session.ws?.close(); } catch { /* ignore */ }
      }
    });

    proc.on('error', (err) => {
      this.emitEvent('output', { category: 'stderr', output: `Failed to start debugger: ${err.message}\n` });
    });

    proc.on('close', (code) => {
      if (this.activeSession === session) {
        try { session.ws?.close(); } catch { /* ignore */ }
        this.activeSession = null;
        this.emitEvent('terminated', { exitCode: code ?? 0 });
      }
    });

    this.emitEvent('initialized', { sessionId, name: sessionName, noDebug });
    return this.getState();
  }

  async continue() {
    if (!this.activeSession?.paused) return false;
    await this.sendCdp('Debugger.resume');
    return true;
  }

  async stepOver() {
    if (!this.activeSession?.paused) return false;
    await this.sendCdp('Debugger.stepOver');
    return true;
  }

  async stepInto() {
    if (!this.activeSession?.paused) return false;
    await this.sendCdp('Debugger.stepInto');
    return true;
  }

  async stepOut() {
    if (!this.activeSession?.paused) return false;
    await this.sendCdp('Debugger.stepOut');
    return true;
  }

  async selectFrame(frameIndex) {
    const sess = this.activeSession;
    if (!sess || !sess.paused) return [];
    const frame = sess.callFrames[Number(frameIndex)] || sess.callFrames[0];
    if (!frame) return [];
    return this.resolveVariablesForFrame(frame._raw);
  }

  async evaluate(expression, frameIndex = 0) {
    const sess = this.activeSession;
    if (!sess) return { result: 'No active debug session', isError: true };
    if (sess.paused && sess.callFrames.length > 0) {
      const frame = sess.callFrames[frameIndex] || sess.callFrames[0];
      try {
        const res = await this.sendCdp('Debugger.evaluateOnCallFrame', {
          callFrameId: frame.callFrameId,
          expression: String(expression),
          returnByValue: false,
          generatePreview: true,
        });
        if (res?.exceptionDetails) {
          return {
            result: res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation error',
            isError: true,
          };
        }
        const val = res?.result;
        return {
          result: val?.value !== undefined ? JSON.stringify(val.value) : val?.description || String(val?.type || 'undefined'),
          isError: false,
        };
      } catch (err) {
        return { result: err instanceof Error ? err.message : String(err), isError: true };
      }
    }
    if (sess.ws && sess.ws.readyState === 1) {
      try {
        const res = await this.sendCdp('Runtime.evaluate', {
          expression: String(expression),
          generatePreview: true,
        });
        const val = res?.result;
        return {
          result: val?.value !== undefined ? JSON.stringify(val.value) : val?.description || String(val?.type || 'undefined'),
          isError: Boolean(res?.exceptionDetails),
        };
      } catch (err) {
        return { result: err instanceof Error ? err.message : String(err), isError: true };
      }
    }
    return { result: 'Target is not inspectable in Run Without Debugging mode', isError: true };
  }

  async terminateSession() {
    const sess = this.activeSession;
    if (!sess) return false;
    this.activeSession = null;
    try { sess.ws?.close(); } catch { /* ignore */ }
    if (sess.proc?.pid) {
      await taskService.killProcessTree(sess.proc.pid);
    }
    this.emitEvent('terminated', { exitCode: -1 });
    return true;
  }

  async restartSession(freshBreakpoints) {
    const prev = this.activeSession?.lastStartPayload;
    if (!prev) return false;
    await this.terminateSession();
    return this.startSession({
      ...prev,
      breakpoints: freshBreakpoints || prev.breakpoints,
    });
  }
}

module.exports = {
  LAUNCH_SNIPPETS,
  parseLaunchConfigurations,
  addLaunchConfiguration,
  resolveLaunchVariables,
  DebugSessionManager,
};
