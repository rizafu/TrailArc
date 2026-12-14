# Security Policy

## Architecture Note

TrailArc (`trailarc.run`) is a **100% static, client-side web application**. It has no backend servers, user accounts, or databases—GPX files and race plans stay locally in the user's browser (`localStorage`, `.trailarc.json` exports, or URL hash links).

## Reporting a Vulnerability

If you discover a security issue—such as XSS via crafted GPX metadata, unsafe URL handling, or a dependency/workflow vulnerability—please report it responsibly instead of opening a public issue:

- **Preferred:** Use [GitHub Private Vulnerability Reporting](https://github.com/rizafu/TrailArc/security/advisories/new) on this repository (if enabled).
- **Alternative:** Contact the repository maintainer via [github.com/rizafu](https://github.com/rizafu).

Please include:
- A clear description of the issue and potential impact.
- Reproduction steps or a minimal sample GPX / payload.
- Affected browser or environment details.

We will acknowledge reports as quickly as possible and coordinate a fix before public disclosure.
