# FORGEMIND Engineering Rules

1. **Python Dependency Management**: Never run global `pip install`; always detect `uv`, `poetry`, `pipenv`, `conda`, or workspace `.venv` first via `detect_python_package_manager`.
2. **ML & Data Quality**: Always deduplicate records and perform group/temporal splits before training upsampling so zero leakage crosses into validation/test splits.
3. **Destructive Safeguards**: Halt and require human approval on irreversible SQL (`DROP`, `TRUNCATE`, broad `DELETE`) and GCP CLI storage/infra deletion commands.
4. **Build & Bundle Discipline**: Keep Monaco, xterm, React, and icons split cleanly in `vite.config.ts` and preserve strict TypeScript (`tsc --noEmit`).
