import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path

API_URL = "https://api.mistral.ai/v1/chat/completions"
MODEL = os.environ.get("MISTRAL_MODEL") or "mistral-large-latest"
CHUNK_CHARS = 60_000
FILE_CAP = 40_000
DIFF_CAP = 150_000
MAX_COMMENTS = 20
MAX_FINDINGS = 50
SCAN_SUFFIXES = {".ts", ".mts", ".js", ".mjs", ".html", ".json", ".sql", ".css"}
SKIP_FILES = {"package-lock.json"}
SKIP_DIRS = {".git", "node_modules", "dist", ".netlify"}
SEVERITY_ORDER = ["critique", "eleve", "moyen", "info"]
SEVERITY_LABELS = {
    "critique": "CRITIQUE",
    "eleve": "ÉLEVÉ",
    "moyen": "MOYEN",
    "info": "INFO",
}
ALIASES = {"élevé": "eleve", "elevé": "eleve", "high": "eleve", "critical": "critique", "medium": "moyen", "low": "info"}


def load_prompt():
    return (Path(__file__).with_name("prompt.md")).read_text(encoding="utf-8")


def ask(system, user):
    req = urllib.request.Request(
        API_URL,
        data=json.dumps(
            {
                "model": MODEL,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
            }
        ).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {os.environ['MISTRAL_API_KEY']}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=300) as res:
        data = json.loads(res.read().decode("utf-8"))
    content = data["choices"][0]["message"]["content"].strip()
    if content.startswith("```"):
        content = content.strip("`")
        if content.startswith("json"):
            content = content[4:]
    return json.loads(content)


def clean_findings(raw):
    if not isinstance(raw, dict):
        return []
    out = []
    for f in raw.get("findings", [])[:MAX_FINDINGS]:
        try:
            sev = str(f["severity"]).strip().lower()
            sev = ALIASES.get(sev, sev)
            if sev not in SEVERITY_ORDER:
                continue
            line = f.get("line")
            out.append(
                {
                    "severity": sev,
                    "file": str(f.get("file") or "?").lstrip("/"),
                    "line": int(line) if line is not None else None,
                    "title": str(f.get("title") or "Problème de sécurité").strip(),
                    "description": str(f.get("description") or "").strip(),
                }
            )
        except (KeyError, TypeError, ValueError):
            continue
    return out


def added_lines(diff_text):
    result = {}
    path = None
    line = None
    for raw in diff_text.splitlines():
        if raw.startswith("+++ b/"):
            path = raw[6:]
            result.setdefault(path, set())
        elif raw.startswith("@@"):
            try:
                line = int(raw.split("+")[1].split(",")[0].split(" ")[0])
            except (IndexError, ValueError):
                line = None
        elif raw.startswith("+") and path and line is not None:
            result.setdefault(path, set()).add(line)
            line += 1
        elif raw.startswith("-"):
            pass
        elif line is not None:
            line += 1
    return result


def write_review(out_dir, comments, body_only, notice):
    if notice:
        body = notice
    elif not comments and not body_only:
        body = "✅ **Revue de sécurité : aucun problème détecté.**\n\nRevue automatique (agent Mistral) ; elle ne bloque pas la fusion."
    else:
        counts = Counter(f["severity"] for f in comments + body_only)
        head = " | ".join(
            f"{SEVERITY_LABELS[s]} : {counts[s]}" for s in SEVERITY_ORDER if counts.get(s)
        )
        body = f"## 🔒 Revue de sécurité\n\n{head}\n"
        if body_only:
            body += "\n### Points hors lignes modifiées\n\n"
            for f in body_only:
                where = f"`{f['file']}:{f['line']}`" if f["line"] else f"`{f['file']}`"
                body += f"- **[{SEVERITY_LABELS[f['severity']]}] {f['title']}** — {where} : {f['description']}\n"
        body += "\nRevue automatique (agent Mistral) ; elle ne bloque pas la fusion. Chaque point est à vérifier avant correction."
    payload = {
        "event": "COMMENT",
        "body": body,
        "comments": [
            {
                "path": f["file"],
                "side": "RIGHT",
                "line": f["line"],
                "body": f"**[{SEVERITY_LABELS[f['severity']]}] {f['title']}**\n\n{f['description']}",
            }
            for f in comments
        ],
    }
    (out_dir / "review.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def write_findings(out_dir, findings):
    (out_dir / "findings.json").write_text(
        json.dumps(findings, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def write_report(out_dir, findings, lots):
    lines = [
        f"# Audit de sécurité du dépôt — {time.strftime('%d/%m/%Y %H:%M UTC', time.gmtime())}",
        "",
    ]
    if not findings:
        lines.append("✅ Aucun problème détecté dans les fichiers analysés.")
    else:
        counts = Counter(f["severity"] for f in findings)
        lines.append(
            " | ".join(
                f"{SEVERITY_LABELS[s]} : {counts[s]}" for s in SEVERITY_ORDER if counts.get(s)
            )
        )
        lines.append("")
        for sev in SEVERITY_ORDER:
            group = [f for f in findings if f["severity"] == sev]
            if not group:
                continue
            lines.append(f"## {SEVERITY_LABELS[sev]}")
            lines.append("")
            for f in group:
                where = f"`{f['file']}:{f['line']}`" if f["line"] else f"`{f['file']}`"
                lines.append(f"### {f['title']}")
                lines.append("")
                lines.append(f"{where}")
                lines.append("")
                lines.append(f["description"])
                lines.append("")
    lines += [
        "---",
        f"Analyse automatique par l'agent de sécurité (modèle `{MODEL}`, {lots} lot(s)).",
        "",
        "Non analysés : dépendances (`package-lock.json`) et images. L'audit ne bloque rien : chaque point est à vérifier avant correction.",
    ]
    (out_dir / "report.md").write_text("\n".join(lines), encoding="utf-8")


def run_pr(out_dir, diff_path):
    diff_text = Path(diff_path).read_text(encoding="utf-8", errors="replace")
    if not os.environ.get("MISTRAL_API_KEY"):
        write_review(
            out_dir,
            [],
            [],
            "⚠️ L'agent de sécurité n'a pas pu s'exécuter : le secret `MISTRAL_API_KEY` n'est pas défini dans **Settings › Secrets and variables › Actions** du dépôt.",
        )
        return 0
    if len(diff_text) > DIFF_CAP:
        diff_text = diff_text[:DIFF_CAP] + "\n... (diff tronqué)"
    try:
        raw = ask(
            load_prompt(),
            "Mode : revue de pull request.\n\nVoici le diff unifié de la PR (a = base, b = la PR). Analyse les lignes ajoutées ou modifiées :\n\n```diff\n"
            + diff_text
            + "\n```",
        )
        findings = clean_findings(raw)
    except (urllib.error.URLError, urllib.error.HTTPError, KeyError, IndexError, json.JSONDecodeError) as e:
        print(f"Appel Mistral échoué : {e}", file=sys.stderr)
        return 1
    added = added_lines(diff_text)
    comments, body_only = [], []
    for f in findings:
        if f["line"] is not None and f["line"] in added.get(f["file"], set()) and len(comments) < MAX_COMMENTS:
            comments.append(f)
        else:
            body_only.append(f)
    write_review(out_dir, comments, body_only, None)
    write_findings(out_dir, findings)
    return 0


def discover_files(root):
    selected = []
    for base, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for name in names:
            p = Path(base) / name
            rel = p.relative_to(root).as_posix()
            if p.suffix in SCAN_SUFFIXES and name not in SKIP_FILES:
                selected.append(rel)
    return sorted(selected)


def run_audit(out_dir, files):
    if not os.environ.get("MISTRAL_API_KEY"):
        print("Secret MISTRAL_API_KEY manquant", file=sys.stderr)
        return 1
    system = load_prompt()
    root = Path.cwd()
    selected = files or discover_files(root)
    selected = sorted(
        f for f in selected if (root / f).is_file() and (root / f).suffix in SCAN_SUFFIXES and Path(f).name not in SKIP_FILES
    )
    chunks, current, size = [], [], 0
    for rel in selected:
        text = (root / rel).read_text(encoding="utf-8", errors="replace")
        if len(text) > FILE_CAP:
            text = text[:FILE_CAP] + "\n... (fichier tronqué)"
        block = f"### Fichier : {rel}\n```\n{text}\n```\n"
        if size + len(block) > CHUNK_CHARS and current:
            chunks.append("\n".join(current))
            current, size = [], 0
        current.append(block)
        size += len(block)
    if current:
        chunks.append("\n".join(current))
    findings = []
    for i, chunk in enumerate(chunks, 1):
        print(f"lot {i}/{len(chunks)}", file=sys.stderr)
        try:
            raw = ask(
                system,
                f"Mode : audit complet du dépôt (lot {i}/{len(chunks)}). Voici des fichiers du dépôt :\n\n{chunk}",
            )
            findings.extend(clean_findings(raw))
        except (urllib.error.URLError, urllib.error.HTTPError, KeyError, IndexError, json.JSONDecodeError) as e:
            print(f"lot {i} échoué : {e}", file=sys.stderr)
        time.sleep(1)
    seen, unique = set(), []
    for f in sorted(findings, key=lambda f: (SEVERITY_ORDER.index(f["severity"]), f["file"])):
        key = (f["file"], f["title"].lower())
        if key in seen:
            continue
        seen.add(key)
        unique.append(f)
    write_report(out_dir, unique, len(chunks))
    write_findings(out_dir, unique)
    return 0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["pr", "audit"], required=True)
    parser.add_argument("--diff")
    parser.add_argument("--out", default="/tmp")
    parser.add_argument("files", nargs="*")
    args = parser.parse_args()
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    if args.mode == "pr":
        if not args.diff:
            print("--diff requis en mode pr", file=sys.stderr)
            return 1
        return run_pr(out_dir, args.diff)
    return run_audit(out_dir, args.files)


if __name__ == "__main__":
    sys.exit(main())
