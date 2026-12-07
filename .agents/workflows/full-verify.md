# Full Verification Workflow

1. Check Python & Node dependencies match lockfiles/manifests (`package.json`, `backend/pyproject.toml`, `backend/requirements.txt`).
2. Execute `npm test` and `npm run test:python`.
3. Execute `lm-from-scratch/.venv/Scripts/pytest.exe lm-from-scratch/tests -v`.
4. Execute `npm run build` and confirm zero errors.
