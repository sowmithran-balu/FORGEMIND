export interface DocumentSymbolItem {
  name: string;
  kind: 'function' | 'class' | 'interface' | 'type' | 'enum' | 'variable' | 'tag';
  line: number;
}

export function extractDocumentSymbols(content: string, language: string): DocumentSymbolItem[] {
  if (!content) return [];
  const lines = content.split(/\r?\n/);
  const symbols: DocumentSymbolItem[] = [];
  const seen = new Set<string>();

  const pushSymbol = (name: string, kind: DocumentSymbolItem['kind'], line: number) => {
    const key = `${kind}:${name}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    symbols.push({ name, kind, line });
  };

  for (let i = 0; i < lines.length && symbols.length < 150; i++) {
    const line = lines[i];
    const ln = i + 1;

    if (language === 'python') {
      const cls = line.match(/^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (cls) {
        pushSymbol(cls[1], 'class', ln);
        continue;
      }
      const fn = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      if (fn) {
        pushSymbol(fn[1], 'function', ln);
      }
      continue;
    }

    if (language === 'html') {
      const idMatch = line.match(/<(section|header|main|footer|nav|div|h1|h2)\b[^>]*id=["']([^"']+)["']/i);
      if (idMatch) {
        pushSymbol(`${idMatch[1]}#${idMatch[2]}`, 'tag', ln);
        continue;
      }
      const titleMatch = line.match(/<title>([^<]+)<\/title>/i);
      if (titleMatch) pushSymbol(titleMatch[1].trim(), 'tag', ln);
      continue;
    }

    if (language === 'css' || language === 'scss' || language === 'less') {
      const sel = line.match(/^\s*([.#]?[A-Za-z_][A-Za-z0-9_-]*)\s*\{/);
      if (sel) pushSymbol(sel[1], 'tag', ln);
      continue;
    }

    const enumMatch = line.match(/^\s*(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (enumMatch) {
      pushSymbol(enumMatch[1], 'enum', ln);
      continue;
    }

    const ifaceMatch = line.match(/^\s*(?:export\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (ifaceMatch) {
      pushSymbol(ifaceMatch[1], 'interface', ln);
      continue;
    }

    const typeMatch = line.match(/^\s*(?:export\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (typeMatch) {
      pushSymbol(typeMatch[1], 'type', ln);
      continue;
    }

    const cls = line.match(/^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (cls) {
      pushSymbol(cls[1], 'class', ln);
      continue;
    }

    const fn = line.match(/^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (fn) {
      pushSymbol(fn[1], 'function', ln);
      continue;
    }

    const constFn = line.match(
      /^\s*(?:export\s+)?const\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|React\.FC|[A-Za-z0-9_$.]*\s*=>)/
    );
    if (constFn) {
      pushSymbol(constFn[1], 'function', ln);
      continue;
    }

    const constVal = line.match(/^\s*(?:export\s+)?const\s+([A-Z][A-Z0-9_]{2,})\s*=/);
    if (constVal) {
      pushSymbol(constVal[1], 'variable', ln);
    }
  }

  return symbols;
}
