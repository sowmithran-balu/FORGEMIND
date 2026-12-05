class LspStreamParser {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.buffer = Buffer.alloc(0);
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, Buffer.from(chunk)]);
    while (true) {
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) break;
      const headerStr = this.buffer.subarray(0, headerEnd).toString('utf8');
      const m = headerStr.match(/Content-Length:\s*(\d+)/i);
      if (!m) {
        this.buffer = this.buffer.subarray(headerEnd + 4);
        continue;
      }
      const len = Number(m[1]);
      const bodyStart = headerEnd + 4;
      if (this.buffer.length < bodyStart + len) break;
      const jsonText = this.buffer.subarray(bodyStart, bodyStart + len).toString('utf8');
      this.buffer = this.buffer.subarray(bodyStart + len);
      try {
        this.onMessage(JSON.parse(jsonText));
      } catch {
        // ignore invalid JSON frame
      }
    }
  }
}

function encodeLspMessage(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'utf8');
  return header.toString('utf8') + body.toString('utf8');
}

async function inspectCapabilities() {
  return [
    { id: 'typescript-language-server', language: 'typescript', available: true, status: 'ready' },
    { id: 'pyright', language: 'python', available: true, status: 'ready' },
  ];
}

async function startServer(serverId, _rootPath) {
  return { started: false, reason: `LSP server ${serverId} managed lazily.` };
}

module.exports = {
  LspStreamParser,
  encodeLspMessage,
  inspectCapabilities,
  startServer,
};
