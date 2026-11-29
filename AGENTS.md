# Repository Notes

- `go.mod` is the root module (`go 1.27.4`); the CLI entrypoint is `cmd/capybara`, with implementation packages under `internal/`.
- For product-facing work, trace the relevant code and user workflow first; compare relevant workflows in established tools such as Langfuse, LangSmith, or Arize Phoenix, and adapt only what fits. Avoid generic filler and speculative features.
- Core verification: `go test ./...`; focused Go tests: `go test ./internal/store` or `go test ./cmd/capybara -run TestName`.
- HTTP/gRPC receiver tests bind localhost; run them in an environment that permits local listeners. Web behavior tests: `node --test internal/web/app_behavior_test.mjs`.
- The Web UI is embedded from `internal/web/assets/` with no frontend build. Keep UI copy in English with Vietnamese entries in `i18n.js`; translate interface labels, not recorded names or payloads.
- The labeled detector regression is `sh corpus/run.sh`; it builds the CLI and imports fixtures into a temporary SQLite database.
- Python SDK is a separate project in `sdk/`: `cd sdk && uv run --extra dev pytest` (focused: `uv run --extra dev pytest tests/test_trace.py`).
- Node SDK is separate in `sdk-js/`: `npm ci`, then `npm test` or `npm run typecheck`; run `npm run build` when changing package output.
- Landing page is separate in `site/` and needs Node 22+: `cd site && npm ci && npm run build && npm run test:smoke` (smoke test also needs Playwright Chromium).
- Follow `CLAUDE.md` for the project style charter. Go lint/format configuration is `.golangci.yml`; use the linter version pinned in `.github/workflows/ci.yml` (older binaries built with Go 1.26 reject this module).
- See `docs/verification.md` for the optional real-browser check and its isolated Playwright setup.
