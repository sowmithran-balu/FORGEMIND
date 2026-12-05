import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const gemini = require('../electron/geminiService.cjs');

describe('electron geminiService controls', () => {
  it('tracks API key configuration state without exposing secret values', () => {
    gemini.setApiKey('AIzaDummyTestKeyValue1234567890');
    const st = gemini.getStatus();
    expect(st.configured).toBe(true);
    expect(typeof st.defaultModel).toBe('string');
    expect(JSON.stringify(st)).not.toContain('AIzaDummyTestKeyValue1234567890');
    gemini.setApiKey('');
    delete process.env.GEMINI_API_KEY;
    expect(gemini.getStatus().configured).toBe(false);
  });

  it('rejects missing GEMINI_API_KEY instead of faking responses', async () => {
    gemini.setApiKey('');
    delete process.env.GEMINI_API_KEY;
    await expect(
      gemini.runAgentTurn({
        id: 'test-missing-key',
        sessionId: 's1',
        message: 'hello',
      })
    ).rejects.toThrow(/GEMINI_API_KEY/);
  });

  it('handles session clearing and missing stop/approval safely', () => {
    expect(gemini.clearSession('s-temp')).toEqual({ cleared: true });
    expect(gemini.stopRequest('non-existent')).toEqual({ stopped: false });
    expect(gemini.resolveApproval('non-existent', true)).toEqual({ resolved: false });
  });
});
