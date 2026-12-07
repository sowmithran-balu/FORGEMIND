---
name: forgemind-audit
description: Verify FORGEMIND frontend, Electron security/extensions, Python FastAPI backend, and lm-from-scratch ML pipeline integrity.
---

# FORGEMIND Full-Stack Audit Skill

1. Run JS/TS unit tests: `npm test`
2. Run TypeScript + Vite build: `npm run build`
3. Run FastAPI backend suite: `npm run test:python`
4. Run ML/PyTorch SFT & training suite: `lm-from-scratch/.venv/Scripts/pytest.exe lm-from-scratch/tests -v`
5. Verify Electron desktop IPC bridge: `node electron/launch.cjs --prod --smoke-test`
