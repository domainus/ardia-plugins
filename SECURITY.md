# Security Policy

## Privacy & Local-First Design
- **Local LLM only by default:** Both `tidy-downloads` and `topic-tidy-tabs` talk exclusively to `http://127.0.0.1:18434/v1/chat/completions` unless you explicitly override `llmUrl` in plugin storage.
- **No private tabs or sensitive fields:** Page content snapshots via Ardia's `tabs.snapshot` automatically skip private windows/tabs and strip `redacted: true` fields (passwords, credit cards, OTP inputs) plus UI chrome before any text is sent to the local LLM.
- **Minimal blast radius:** Every plugin declares only the capabilities it uses in `plugin.json`.

## Reporting a Vulnerability
Please open a GitHub Security Advisory (or private report) on `domainus/ardia-plugins` rather than filing a public issue with exploit details.
