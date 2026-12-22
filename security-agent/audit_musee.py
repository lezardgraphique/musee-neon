"""Audit produit du Musée néon par Mistral : potentiel, améliorations, éléments sans intérêt.
Le contexte envoyé : README, fonctions de l'espace artiste (titres, libellés) et commentaires du code visiteur."""
import json, os, re, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODEL = os.environ.get("MISTRAL_MODEL") or "mistral-large-latest"

def txt(p):
    return (ROOT / p).read_text(encoding="utf-8", errors="ignore")

def comments(src, cap):
    out = []
    for line in src.splitlines():
        m = re.match(r"\s*//\s?(.{12,})", line)
        if m:
            out.append("- " + m.group(1).strip())
    return "\n".join(dict.fromkeys(out))[:cap]

def admin_features(src, cap):
    h = re.findall(r"<h2[^>]*>(.*?)</h2>", src)
    labels = re.findall(r"<b>(.*?)</b>", src)
    leads = re.findall(r'<p class="lead[^"]*"[^>]*>(.*?)</p>', src)
    clean = lambda s: re.sub(r"<[^>]+>", "", s).strip()
    return ("Rubriques : " + " | ".join(map(clean, h)) + "\n\nOptions : " + " | ".join(dict.fromkeys(map(clean, labels)))
            + "\n\nExplications : " + "\n".join("- " + clean(x) for x in leads))[:cap]

def main():
    ctx = "\n\n".join([
        "# README\n" + txt("README.md")[:12000],
        "# Espace artiste (admin)\n" + admin_features(txt("admin.html"), 30000),
        "# Musée côté visiteur (commentaires du code)\n" + comments(txt("index.html"), 45000),
        "# Fonctions serveur\n" + "\n".join(sorted(p.name for p in (ROOT / "netlify/functions").glob("*.mts"))),
    ])
    system = ("Tu es consultant produit et expérience utilisateur, spécialiste des portfolios d'artistes et des expositions virtuelles. "
              "Tu audites le « Musée néon » : un musée 3D dans le navigateur (Three.js, mobile d'abord) où Thomas Champeau expose ses photos et dessins, "
              "avec une aile CV. Réponds en français, de façon franche et concrète, en JSON uniquement.")
    user = ("Voici le descriptif du projet.\n\n" + ctx + "\n\nRends un JSON de la forme : "
            '{"verdict": "3 phrases", "potentiel": [{"titre":"","detail":""}], '
            '"ameliorations": [{"titre":"","detail":"","impact":"fort|moyen|faible","effort":"faible|moyen|fort"}], '
            '"sans_interet": [{"titre":"","pourquoi":"","conseil":"retirer|simplifier|cacher par défaut"}], '
            '"risques": [{"titre":"","detail":""}], "priorites_30_jours": ["", "", ""]}. '
            "Donne 5 à 8 points de potentiel, 8 à 12 améliorations triées par impact, 4 à 8 éléments sans intérêt (sois honnête : ce qui alourdit, "
            "disperse le visiteur ou n'apporte rien à un recruteur ou un amateur d'art), 3 à 6 risques (performance mobile, accessibilité, RGPD, maintenance).")
    body = json.dumps({"model": MODEL, "temperature": 0.3, "response_format": {"type": "json_object"},
                       "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}).encode()
    req = urllib.request.Request("https://api.mistral.ai/v1/chat/completions", data=body, method="POST",
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + os.environ["MISTRAL_API_KEY"]})
    with urllib.request.urlopen(req, timeout=300) as r:
        c = json.loads(r.read())["choices"][0]["message"]["content"].strip().strip("`")
    if c.startswith("json"):
        c = c[4:]
    a = json.loads(c)
    md = [f"# Audit du Musée néon par Mistral ({MODEL})", "", a.get("verdict", ""), "", "## Potentiel"]
    md += [f"- **{p.get('titre')}** : {p.get('detail')}" for p in a.get("potentiel", [])]
    md += ["", "## Améliorations"] + [f"- **{p.get('titre')}** (impact {p.get('impact')}, effort {p.get('effort')}) : {p.get('detail')}" for p in a.get("ameliorations", [])]
    md += ["", "## Sans intérêt"] + [f"- **{p.get('titre')}** → {p.get('conseil')} : {p.get('pourquoi')}" for p in a.get("sans_interet", [])]
    md += ["", "## Risques"] + [f"- **{p.get('titre')}** : {p.get('detail')}" for p in a.get("risques", [])]
    md += ["", "## Priorités à 30 jours"] + [f"{i+1}. {p}" for i, p in enumerate(a.get("priorites_30_jours", []))]
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp")
    (out / "audit-musee.md").write_text("\n".join(md), encoding="utf-8")
    (out / "audit-musee.json").write_text(json.dumps(a, ensure_ascii=False, indent=1), encoding="utf-8")

if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # le rapport dit pourquoi l'audit n'a pas pu se faire
        detail = e.read().decode("utf-8", "ignore")[:600] if hasattr(e, "read") else ""
        if isinstance(e, KeyError):
            detail = "Le secret MISTRAL_API_KEY n'est pas défini dans Settings > Secrets and variables > Actions."
        out = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp")
        (out / "audit-musee.md").write_text(f"# Audit impossible\n\n{type(e).__name__}: {e}\n\n{detail}\n", encoding="utf-8")
        (out / "audit-musee.json").write_text("{}", encoding="utf-8")
