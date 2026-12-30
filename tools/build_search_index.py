# -*- coding: utf-8 -*-
"""Build /search-index.json for the unified header's search (/fa/search/):
lessons, vocabulary words, grammar topics and the /fa/ pages. Run after the
blog build; the header search box submits to /fa/search/?q=…"""
import glob, json, os, re, sys
REPO = sys.argv[1] if len(sys.argv) > 1 else "."
out = []
# lessons from the lesson JSONs (theme + level + date)
for f in sorted(glob.glob(os.path.join(REPO, "lessons", "*", "20??-??-??.json"))):
    try: d = json.load(open(f, encoding="utf-8"))
    except Exception: continue
    lvl, date = d.get("level", ""), d.get("date", "")
    # the blog lesson file name: <date>-<slug>.html — find it
    cands = glob.glob(os.path.join(REPO, "blog", lvl, date + "-*.html"))
    if not cands: continue
    url = "/" + os.path.relpath(cands[0], REPO).replace(os.sep, "/")
    words = "، ".join(w.get("word", "") for w in d.get("words", [])[:7])
    out.append({"t": "درس %s — %s" % (date, d.get("theme", "")), "s": words, "u": url, "k": "درس"})
# vocabulary words from the registry
reg_p = os.path.join(REPO, "..", "seo-vocab", "vocab-registry.json")
if not os.path.exists(reg_p): reg_p = "/home/hatch/workspace/seo-vocab/vocab-registry.json"
try:
    reg = json.load(open(reg_p, encoding="utf-8"))
    words = reg.get("words", reg if isinstance(reg, list) else [])
    if isinstance(words, dict): words = list(words.values())
    for w in words:
        if w.get("status") != "accepted": continue
        hub = (w.get("primary") or "").split("/")[0]
        if not hub: continue
        out.append({"t": w.get("word", ""), "s": (w.get("card") or {}).get("persian", ""), "u": "/blog/vocabulary/%s/" % hub, "k": "لغت"})
except Exception as e:
    print("registry skipped:", e)
# grammar topics
for f in sorted(glob.glob(os.path.join(REPO, "blog", "grammar", "*", "index.html"))):
    slug = os.path.basename(os.path.dirname(f))
    t = open(f, encoding="utf-8").read(3000)
    m = re.search(r"<title>([^<|]+)", t)
    out.append({"t": (m.group(1).strip() if m else slug), "s": "", "u": "/blog/grammar/%s/" % slug, "k": "گرامر"})
# /fa/ pages
sys.path.insert(0, os.path.join(REPO, "seo", "fa-pages"))
try:
    import content
    for p in content.PAGES:
        out.append({"t": re.sub(r"\s*\|.*$", "", p["title"]), "s": p.get("meta_description", "")[:90], "u": p["path"], "k": "صفحه"})
except Exception as e:
    print("fa pages skipped:", e)
dest = os.path.join(REPO, "search-index.json")
with open(dest, "w", encoding="utf-8") as fh:
    json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
print("search-index:", len(out), "entries ->", dest)
