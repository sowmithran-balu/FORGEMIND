const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const taskService = require('./taskService.cjs');

let ptyMod = null;
try {
  // Use node-pty when native module is present; falls back cleanly to child_process.spawn
  ptyMod = require('node-pty');
} catch {
  ptyMod = null;
}

function detectAvailableShellProfiles() {
  if (process.platform === 'win32') {
    const profiles = [
      { id: 'powershell', label: 'PowerShell', command: 'powershell.exe', args: ['-NoLogo'] },
      { id: 'cmd', label: 'Command Prompt (cmd)', command: 'cmd.exe', args: [] },
    ];
    const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe';
    if (fs.existsSync(gitBash)) {
      profiles.push({ id: 'git-bash', label: 'Git Bash', command: gitBash, args: ['--login', '-i'] });
    }
    const pwsh = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
    if (fs.existsSync(pwsh)) {
      profiles.push({ id: 'pwsh', label: 'PowerShell 7', command: pwsh, args: ['-NoLogo'] });
    }
    return profiles;
  }
  const bashPath = fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
  const profiles = [{ id: 'bash', label: 'Bash', command: bashPath, args: [] }];
  if (fs.existsSync('/bin/zsh') || fs.existsSync('/usr/bin/zsh')) {
    profiles.push({ id: 'zsh', label: 'Zsh', command: 'zsh', args: [] });
  }
  return profiles;
}

function resolveShellCommand(shellId) {
  const profiles = detectAvailableShellProfiles();
  const match = profiles.find((p) => p.id === shellId);
  if (match) return match;
  return profiles[0];
}

class TerminalManager {
  constructor(broadcastFn) {
    this.broadcast = broadcastFn;
    this.sessions = new Map();
    this.counter = 1;
    this.hasPty = Boolean(ptyMod);
  }

  getProcessIds() {
    const pids = [];
    for (const s of this.sessions.values()) {
      if (s.pid && s.status === 'running') {
        pids.push({ id: s.id, name: s.name, pid: s.pid, isTask: s.isTask });
      }
    }
    return pids;
  }

  listTasks() {
    const out = [];
    for (const s of this.sessions.values()) {
      if (s.isTask) {
        out.push({
          id: s.id,
          taskId: s.taskId,
          label: s.name,
          command: s.commandLine,
          cwd: s.cwd,
          status: s.status,
          exitCode: s.exitCode,
          pid: s.pid,
          startedAt: s.startedAt,
        });
      }
    }
    return out;
  }

  createSession(opts = {}) {
    const id = `term-${this.counter++}`;
    const cwd = opts.cwd && fs.existsSync(opts.cwd) ? opts.cwd : process.cwd();
    const isTask = Boolean(opts.isTask);
    const cols = Math.max(20, Number(opts.cols) || 100);
    const rows = Math.max(5, Number(opts.rows) || 26);

    let command;
    let args;
    let shellLabel = String(opts.shell || (process.platform === 'win32' ? 'powershell' : 'bash'));

    if (isTask && opts.command) {
      if (Array.isArray(opts.args) && opts.args.length > 0) {
        command = String(opts.command);
        args = opts.args.map(String);
      } else {
        const sh = process.platform === 'win32' ? 'powershell.exe' : '/bin/sh';
        const shArgs = process.platform === 'win32'
          ? ['-NoLogo', '-Command', String(opts.command)]
          : ['-c', String(opts.command)];
        command = sh;
        args = shArgs;
      }
    } else {
      const profile = resolveShellCommand(shellLabel);
      command = profile.command;
      args = profile.args;
      shellLabel = profile.id;
    }

    const session = {
      id,
      name: opts.name || (isTask ? String(opts.taskLabel || opts.command) : shellLabel),
      shell: shellLabel,
      cwd,
      isTask,
      taskId: opts.taskId || null,
      taskMeta: opts.taskMeta || null,
      commandLine: [command, ...args].join(' '),
      status: 'running',
      exitCode: null,
      pid: null,
      startedAt: Date.now(),
      backend: null,
      isPty: false,
      cols,
      rows,
      problemBuffer: '',
    };

    const emitData = (chunk) => {
      const str = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      this.broadcast('terminal:data', { id, data: str });
      if (session.isTask) {
        session.problemBuffer += str;
        if (session.problemBuffer.length > 16384) {
          session.problemBuffer = session.problemBuffer.slice(-8192);
        }
        const problems = taskService.parseProblemMatcherOutput(str, session.cwd);
        if (problems.length > 0) {
          this.broadcast('task:problems', { terminalId: id, taskId: session.taskId, problems });
        }
      }
    };

    const handleExit = (code) => {
      session.status = 'exited';
      session.exitCode = typeof code === 'number' ? code : 0;
      this.broadcast('terminal:exit', { id, code: session.exitCode });
      if (session.isTask) {
        this.broadcast('task:status', {
          id,
          taskId: session.taskId,
          label: session.name,
          status: session.exitCode === 0 ? 'completed' : 'failed',
          exitCode: session.exitCode,
        });
      } else {
        this.sessions.delete(id);
      }
    };

    if (ptyMod) {
      try {
        const ptyProc = ptyMod.spawn(command, args, {
          name: 'xterm-256color',
          cols,
          rows,
          cwd,
          env: process.env,
        });
        session.pid = ptyProc.pid;
        session.backend = ptyProc;
        session.isPty = true;
        ptyProc.onData(emitData);
        ptyProc.onExit(({ exitCode }) => handleExit(exitCode));
        this.sessions.set(id, session);
        if (isTask) {
          this.broadcast('task:status', {
            id,
            taskId: session.taskId,
            label: session.name,
            status: 'running',
            exitCode: null,
          });
        }
        return { id, cwd, shell: shellLabel, pid: session.pid, isTask };
      } catch {
        // Fallback to child_process.spawn
      }
    }

    const proc = spawn(command, args, {
      cwd,
      windowsHide: true,
      shell: isTask && !(Array.isArray(opts.args) && opts.args.length === 0 && /powershell|sh/.test(command)),
      detached: process.platform !== 'win32',
    });
    session.pid = proc.pid || null;
    session.backend = proc;
    session.isPty = false;
    proc.stdout?.on('data', emitData);
    proc.stderr?.on('data', emitData);
    proc.on('close', handleExit);
    proc.on('error', (err) => {
      emitData(`\r\n[terminal error] ${err.message}\r\n`);
      handleExit(1);
    });
    this.sessions.set(id, session);

    if (isTask) {
      this.broadcast('task:status', {
        id,
        taskId: session.taskId,
        label: session.name,
        status: 'running',
        exitCode: null,
      });
    }

    return { id, cwd, shell: shellLabel, pid: session.pid, isTask };
  }

  write(id, data) {
    const session = this.sessions.get(id);
    if (!session || session.status !== 'running' || !session.backend) return false;
    try {
      if (session.isPty) {
        session.backend.write(String(data));
      } else {
        session.backend.stdin?.write(String(data));
      }
      return true;
    } catch {
      return false;
    }
  }

  resize(id, cols, rows) {
    const session = this.sessions.get(id);
    if (!session || session.status !== 'running' || !session.backend) return false;
    const c = Math.max(10, Number(cols) || 80);
    const r = Math.max(4, Number(rows) || 24);
    session.cols = c;
    session.rows = r;
    if (session.isPty && typeof session.backend.resize === 'function') {
      try {
        session.backend.resize(c, r);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  async kill(id) {
    const session = this.sessions.get(id);
    if (!session) return false;
    if (session.status === 'running' && session.pid) {
      await taskService.killProcessTree(session.pid);
    } else if (session.backend && typeof session.backend.kill === 'function') {
      try { session.backend.kill(); } catch { /* ignore */ }
    }
    session.status = 'exited';
    this.sessions.delete(id);
    this.broadcast('terminal:exit', { id, code: -1 });
    return true;
  }

  async killAll() {
    const ids = Array.from(this.sessions.keys());
    for (const id of ids) {
      await this.kill(id);
    }
  }
}

module.exports = {
  TerminalManager,
  detectAvailableShellProfiles,
};
