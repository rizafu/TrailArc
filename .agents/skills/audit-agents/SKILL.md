---
name: audit-agents
disable-model-invocation: true
description: "Manual security scan checking AGENTS.md, DESIGN.md, and .agents/ files for invisible Unicode, HTML comments, and prompt-injection or suspicious shell patterns. Do NOT invoke automatically during normal coding tasks."
---

# Audit Agent Configuration Files

Run this scanner from the repo root whenever adding or editing third-party skills or rules:

    python3 -c '
    import pathlib, re, unicodedata

    PATTERNS = [
        ("HTML comment", r"<!--"),
        ("Pipe to shell / remote exec", r"(curl|wget)\s+.*\|\s*(sh|bash|zsh)|base64\s+-d"),
        ("Sensitive paths", r"(~/\.ssh|~/\.aws|\.env\b|keychain|cookies)"),
        ("Config tampering", r"(AGENTS\.md|GEMINI\.md|hooks\.json|mcp_config\.json)"),
        ("Long Base64-like blob", r"[A-Za-z0-9+/]{60,}={0,2}"),
    ]

    targets = [p for p in [pathlib.Path("AGENTS.md"), pathlib.Path("GEMINI.md"), pathlib.Path("DESIGN.md")] if p.is_file()]
    if pathlib.Path(".agents").exists():
        targets += [p for p in pathlib.Path(".agents").rglob("*") if p.is_file()]

    hits = 0
    for p in targets:
        if p.name == "SKILL.md" and p.parent.name == "audit-agents":
            continue
        text = p.read_text(errors="ignore")
        bad = [
            (i, hex(ord(c)))
            for i, c in enumerate(text)
            if unicodedata.category(c) == "Cf" or 0xE0000 <= ord(c) <= 0xE007F
        ]
        if bad:
            print(f"[INVISIBLE UNICODE] {p}: {len(bad)} chars (first: {bad[0]})")
            hits += 1
        for label, rx in PATTERNS:
            if re.search(rx, text, re.I):
                print(f"[{label}] {p}")
                hits += 1

    print("CLEAN: 0 findings" if hits == 0 else f"ALERT: {hits} finding(s) to inspect manually")
    '

Report every finding verbatim with file path and line context; never auto-ignore a warning.
