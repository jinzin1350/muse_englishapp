"""Render Claude's Persian copy (content.py) into the /fa/ pages, using the
SAME visual system as the English landing (its CSS, icons, mascots, phone
mock-up, level/topic/grammar cards, dark CTA band, dark footer), in RTL.
Usage: python3 render.py /path/to/repo
Writes fa/**/index.html and fa/assets/fa-site.css (generated from index.html)."""
import hashlib, html, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from content import PAGES, SITE
# The ONE unified site header (2026-12-30, Alireza's order): tools/site_header.py
# generates the same two-row categorized dropdown header every public page uses.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tools"))
import site_header

REPO = sys.argv[1]
ROOT = open(os.path.join(REPO, "index.html"), encoding="utf-8").read()
LANDING = ROOT.split("<!-- LANDING:START -->", 1)[1].split("<!-- LANDING:END -->", 1)[0]
HOTJAR = "<!-- Hotjar Tracking Code" + ROOT.split("<!-- Hotjar Tracking Code", 1)[1].split("</script>", 1)[0] + "</script>"
# Google Tag Manager: the same head snippet as the root page (it sits right after <head>).
GTM = ROOT.split("<head>\n", 1)[1].split("<meta charset", 1)[0].rstrip(" \t")
assert "googletagmanager" in GTM and len(GTM) < 600, "GTM snippet not found at the top of the root <head>"

# Header menu and the footer's "Persian pages" list: shared by EVERY /fa/ page. The pages rendered
# here get them directly; the hand-built /fa/ pages get them from sync_chrome() below.
SECTION_LINKS = [("/fa/serial/", "انگلیسی با سریال"), ("/fa/jobs/", "انگلیسی برای کار"), ("/fa/canada-life/", "زندگی در کانادا")]
HEAD_NAV = [("/fa/", "خانه"), ("/blog/", "درس‌ها"), ("/blog/vocabulary/", "لغت‌ها"), ("/blog/grammar/", "گرامر"),
            ("/fa/ielts/", "آیلتس"), ("/fa/mohajerat/", "مهاجرت به کانادا"), ("/fa/az-sefr/", "شروع از صفر")] + SECTION_LINKS
FA_PAGES = [("/fa/", "صفحهٔ اصلی"), ("/fa/ielts/", "آزمون آزمایشی آیلتس"),
            ("/fa/mohajerat/", "مهاجرت به کانادا"), ("/fa/az-sefr/", "شروع از صفر"),
            ("/fa/app-zaban-rayegan/", "اپ‌های رایگان یادگیری انگلیسی"),
            ("/fa/podcast/", "پادکست"), ("/fa/shadowing/", "شدوئینگ"),
            ("/fa/celpip/", "سلپیپ برای شهروندی"), ("/fa/pte/", "آزمون PTE"),
            ("/fa/schools/", "مدارس و آموزشگاه‌ها")] + SECTION_LINKS
LEVELS = [("/blog/a1/", "A1، مبتدی"), ("/blog/a2/", "A2، مقدماتی"), ("/blog/b1/", "B1، متوسط"),
          ("/blog/b2/", "B2، بالاتر از متوسط"), ("/blog/c1/", "C1، پیشرفته"), ("/blog/c2/", "C2، تسلط کامل")]
CRUMB = {"/fa/": "صفحهٔ اصلی", "/fa/ielts/": "آزمون آزمایشی آیلتس",
         "/fa/mohajerat/": "زبان انگلیسی برای مهاجرت به کانادا", "/fa/az-sefr/": "آموزش زبان انگلیسی از صفر",
         "/fa/podcast/": "پادکست آموزش زبان انگلیسی", "/fa/shadowing/": "شدوئینگ (تکرار هم‌زمان)",
         "/fa/schools/": "میوز برای مدارس و آموزشگاه‌ها",
         "/fa/celpip/": "سلپیپ برای شهروندی کانادا", "/fa/pte/": "آزمون PTE Core برای کانادا"}
# Card icons (the English landing's own illustrations), picked by the card title.
ICONS = [("پادکست", "icon-podcast"), ("تلفظ", "icon-shadow"), ("چکاپ گرامر", "icon-grammar"), ("راهنمای گرامر", "lvl-b1-book"),
         ("گرامر", "icon-grammar"), ("آزمون آزمایشی", "icon-quiz"), ("آزمون", "icon-quiz"), ("معنی فارسی", "icon-photos"),
         ("فارسی به انگلیسی", "icon-quiz2"), ("شروع به فارسی", "lvl-a1-bubble"), ("استاد", "icon-teacher"),
         ("مرور فاصله‌دار", "icon-streak"), ("مرور اشتباه", "mistake-chips"), ("Tricky", "icon-target"), ("لغت", "icon-words")]
TOPIC_EN = {}
for _m in re.finditer(r'<a class="ltopic-card"[^>]*href="([^"]+)"[^>]*>.*?<b>(.*?)</b>', LANDING, re.S):
    TOPIC_EN[_m.group(1)] = html.unescape(_m.group(2))

# ---------------------------------------------------------------- text helpers
_W = r"[A-Za-z0-9]*(?:[.&'’+\-][A-Za-z0-9]+)*"
LATIN = re.compile(r"[A-Za-z]" + _W + r"(?:,? [A-Za-z0-9]" + _W + r")*")
B0, B1 = "", ""

def bdi(raw):
    return LATIN.sub(lambda m: B0 + m.group(0) + B1, raw)

def inline(raw):
    links = []
    def keep(m):
        links.append((m.group(1), m.group(2)))
        return "%d" % (len(links) - 1)
    t = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", keep, raw)
    t = html.escape(bdi(t), quote=False)
    t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
    t = re.sub(r"(?<![\w*])\*([^*]+)\*(?!\w)", r"<em>\1</em>", t)
    def put(m):
        text, url = links[int(m.group(1))]
        attrs = ' target="_blank" rel="noopener"' if url.startswith("http") else ""
        body = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", html.escape(bdi(text), quote=False))
        return '<a href="%s"%s>%s</a>' % (html.escape(url), attrs, body)
    t = re.sub("(\\d+)", put, t)
    return t.replace(B0, "<bdi>").replace(B1, "</bdi>")

def esc(s):
    return html.escape(s, quote=True)

def icon_for(title):
    for k, v in ICONS:
        if k in title:
            return v
    return "icon-words"

def split_item(item):
    """'**Title:** description' -> (title, description)."""
    m = re.match(r"^\*\*(.+?)[:：]\*\*\s*(.*)$", item, re.S)
    return (m.group(1), m.group(2)) if m else (None, item)

def h1_html(h1):
    for sep in ("، ", ": ", "؛ "):
        if sep in h1:
            a, b = h1.split(sep, 1)
            return '%s%s<br><span class="org">%s</span>' % (inline(a), sep.strip(), inline(b))
    return inline(h1)

# ---------------------------------------------------------------- blocks
def feature_cards(items):
    out = []
    for it in items:
        title, desc = split_item(it)
        out.append('<div class="lstep lfa-feat"><img src="/media/landing/%s.webp" alt="" loading="lazy"><h3>%s</h3><p>%s</p></div>'
                   % (icon_for(title), inline(title), inline(desc)))
    cls = "lsteps lfa-feats" + (" lfa-five" if len(items) == 5 else "") + (" lfa-six" if len(items) == 6 else "")
    return '<div class="%s">%s</div>' % (cls, "".join(out))

def level_cards(items):
    out = []
    for i in items:
        lv = i["href"].strip("/").split("/")[-1]
        code, name = i["title"].split("، ", 1)
        out.append('<a class="llevel-card llevel-%s" href="%s"><span class="llvl llvl-%s">%s</span><h3>%s</h3><p>%s</p></a>'
                   % (lv, esc(i["href"]), lv, code, inline(name), inline(i["desc"])))
    return '<div class="llevel-grid">%s</div>' % "".join(out)

def is_cards(b):
    return b["type"] == "list" and all(split_item(x)[0] for x in b["items"])

def block(b):
    t = b["type"]
    if t == "p":
        return "<p>%s</p>" % inline(b["text"])
    if t == "note":
        return '<div class="lfa-note"><p>%s</p></div>' % inline(b["text"])
    if t == "list":
        if is_cards(b):
            return feature_cards(b["items"])
        return '<ul class="lfa-list">%s</ul>' % "".join("<li>%s</li>" % inline(i) for i in b["items"])
    if t == "steps":
        return '<ol class="lfa-steps">%s</ol>' % "".join("<li>%s</li>" % inline(i) for i in b["items"])
    if t == "table":
        head = "".join("<th>%s</th>" % inline(h) for h in b["head"])
        rows = "".join("<tr>%s</tr>" % "".join("<td>%s</td>" % inline(c) for c in r) for r in b["rows"])
        return '<div class="lfa-tbl"><table><thead><tr>%s</tr></thead><tbody>%s</tbody></table></div>' % (head, rows)
    if t == "links":
        if all(re.match(r"^/blog/[abc][12]/$", i["href"]) for i in b["items"]):
            return level_cards(b["items"])
        return '<div class="lgram-grid">%s</div>' % "".join(
            '<a class="lgram-card" href="%s"><img class="lfa-gico" src="/media/landing/icon-grammar.webp" alt="" loading="lazy">'
            '<span><b>%s</b><span>%s</span></span></a>' % (esc(i["href"]), inline(i["title"]), inline(i["desc"])) for i in b["items"])
    if t == "cards":
        return '<div class="lfa-secs">%s</div>' % "".join(
            '<a class="lfa-sec" href="%s"><span class="lfa-sec-art"><img src="%s" alt="" loading="lazy" width="274" height="206"></span>'
            '<span class="lfa-sec-txt"><b>%s</b><span>%s</span></span></a>' % (esc(i["href"]), esc(i["img"]), inline(i["title"]), inline(i["desc"]))
            for i in b["items"])
    if t == "chips":
        return '<div class="ltopic-grid">%s</div>' % "".join(
            '<a class="ltopic-card" href="%s"><img src="/media/landing/topics/topic-%s.webp" alt="" '
            'onerror="this.onerror=null;this.src=\'/media/landing/icon-words.webp\'"><span><b>%s</b><span dir="ltr">%s</span></span></a>'
            % (esc(i["href"]), i["href"].rstrip("/").split("/")[-1], inline(i["text"]), esc(TOPIC_EN.get(i["href"], "")))
            for i in b["items"])
    raise ValueError(t)

LINK_ONLY = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")

def section(s, alt=False):
    sid = ' id="%s"' % s["id"] if s.get("id") else ""
    blocks = list(s["blocks"])
    sub = see = ""
    if blocks and blocks[0]["type"] == "p" and len(blocks) > 1 and not is_prose(blocks[1:]):
        sub = '<p class="lsec-sub">%s</p>' % inline(blocks.pop(0)["text"])
    if blocks and blocks[-1]["type"] == "p" and LINK_ONLY.fullmatch(blocks[-1]["text"].strip()):
        m = LINK_ONLY.fullmatch(blocks.pop()["text"].strip())
        see = '<a class="lsee" href="%s">%s ←</a>' % (esc(m.group(2)), inline(m.group(1)))
    inner = "".join(block(b) for b in blocks)
    if is_prose(blocks):
        inner = '<div class="lfa-prose">%s</div>' % inner
    head = '<div class="lsec-head"><div><h2>%s</h2>%s</div>%s</div>' % (inline(s["h2"]), sub, see)
    return '<section class="lsec%s"%s><div class="lwrap">%s%s</div></section>' % (" lfa-alt" if alt else "", sid, head, inner)

def is_prose(blocks):
    return any(b["type"] in ("note", "table", "steps") or (b["type"] == "list" and not is_cards(b)) for b in blocks) or \
        (blocks and all(b["type"] == "p" for b in blocks))

# ---------------------------------------------------------------- page parts
def today_section(t):
    m = re.search(r'<div class="ltoday-grid">.*?</a></div>', LANDING, re.S)
    grid = m.group(0) if m else '<div class="ltoday-grid"></div>'
    grid = grid.replace('class="ltoday-body"', 'class="ltoday-body" dir="ltr"')
    return ('<section class="lsec" id="today"><div class="lwrap"><div class="lsec-head"><div><h2>%s</h2><p class="lsec-sub">%s</p></div>'
            '<a class="lsee" href="%s">%s</a></div>%s</div></section>') % (inline(t["h2"]), inline(t["sub"]), esc(t["href"]), inline(t["see"]), grid)

def promo_bar(t):
    """Thin full-width bar above the header (scrolls away with the page; the header below stays sticky).
    No close button. Clicks are sent to GTM as t["event"] by the page script (data-ga)."""
    return ('<aside class="lfa-promo" aria-label="رزرو کلاس با استاد"><div class="lfa-promo-in">'
            '<p class="lfa-promo-txt">%s</p>'
            '<a class="lfa-promo-cta" href="%s" data-ga="%s">%s</a>'
            '</div></aside>\n') % (inline(t["text"]), esc(t["href"]), esc(t["event"]), inline(t["cta"]))

def teach_banner(t):
    """Full-width navy band for teacher recruitment, right after the hero (mirrors .teach-banner in
    css/main.css on the app landing; links to the standalone /teach/ page). No JS, no images."""
    return ('<section class="teach-banner" aria-labelledby="teach-banner-h"><div class="teach-banner-in">'
            '<span class="teach-banner-eyebrow">%s</span>'
            '<h2 class="teach-banner-h" id="teach-banner-h">%s</h2>'
            '<p class="teach-banner-sub">%s</p>'
            '<div class="teach-banner-ctas"><a class="teach-banner-cta" href="%s">%s</a>'
            '<a class="teach-banner-more" href="%s">%s</a></div>'
            '</div></section>') % (inline(t["eyebrow"]), inline(t["h2"]), inline(t["sub"]),
                                   esc(t["href"]), inline(t["cta"]), esc(t["href"]), inline(t["more"]))

def book_banner(t):
    """Mid-page navy band for teacher booking (Alireza's direct order 2026-12-25, added by Muse).
    Reuses the .teach-banner look exactly (no new CSS, so fa-site.css and its hash stay unchanged);
    rendered only on the home page, right after the «برای فارسی‌زبان‌ها ساخته شده» section.
    Links to the /book-teachers/ landing; clicks sent to GTM as t["event"] via data-ga."""
    return ('<section class="teach-banner" aria-labelledby="book-banner-h"><div class="teach-banner-in">'
            '<h2 class="teach-banner-h" id="book-banner-h">%s</h2>'
            '<p class="teach-banner-sub">%s</p>'
            '<div class="teach-banner-ctas"><a class="teach-banner-cta" href="%s" data-ga="%s">%s</a></div>'
            '</div></section>') % (inline(t["h2"]), inline(t["sub"]),
                                   esc(t["href"]), esc(t["event"]), inline(t["cta"]))

def hero_visual(p):
    if p["path"] == "/fa/":
        phone = re.search(r'<div class="lphone">.*?</div></div></div>', LANDING, re.S).group(0)
        hand = "<br>".join(esc(x) for x in p.get("hand", []))
        return ('<div class="lhero-visual"><div dir="ltr" class="lfa-phone">%s</div>'
                '<img class="lmascot" src="/media/landing/mascot-hero.webp" alt="" width="200" height="200">'
                '<div class="lhand">%s</div></div>') % (phone, hand)
    img = p.get("hero_img", "/media/landing/mascot-cta.webp")
    kind = "lfa-art" if "/why-" in img else "lfa-cut"
    return '<div class="lhero-visual lfa-visual"><img class="%s" src="%s" alt="" loading="eager"></div>' % (kind, esc(img))

REFRESH = """
/* Keep today's lessons + the phone card fresh from '/' (the landing generator updates it daily). */
(function () {
  try {
    fetch('/', { cache: 'no-cache' }).then(function (r) { return r.text(); }).then(function (h) {
      var d = new DOMParser().parseFromString(h, 'text/html');
      var g = d.querySelector('#landing #today .ltoday-grid'), cur = document.querySelector('#today .ltoday-grid');
      if (g && cur) { g.querySelectorAll('.ltoday-body').forEach(function (b) { b.setAttribute('dir', 'ltr'); }); cur.replaceWith(document.importNode(g, true)); }
      var ph = d.querySelector('#landing .lphone'), curp = document.querySelector('.lfa-phone .lphone');
      if (ph && curp) curp.replaceWith(document.importNode(ph, true));
    }).catch(function () {});
  } catch (e) {}
})();"""

def nav_html(path):
    return ('<button class="lfa-burger" type="button" aria-label="منو" aria-expanded="false" aria-controls="lfa-nav">☰</button>\n'
            '<nav class="lnav-links" id="lfa-nav" aria-label="منوی اصلی">%s</nav>') % "".join(
        '<a href="%s"%s>%s</a>' % (h, ' aria-current="page"' if h == path else "", l) for h, l in HEAD_NAV)

def fa_pages_html(path):
    return "".join('<li><a href="%s"%s>%s</a></li>' % (h, ' aria-current="page"' if h == path else "", l) for h, l in FA_PAGES)

def page(p, css_v):
    path = p["path"]; url = SITE + path; home = path == "/fa/"
    nav = site_header.header_html(site_header.active_for(path))
    promo = promo_bar(p["promo_bar"]) if p.get("promo_bar") else ""
    hreflang = ""
    if home:
        hreflang = ('<link rel="alternate" hreflang="fa" href="%s/fa/">\n'
                    '<link rel="alternate" hreflang="x-default" href="%s/">\n') % (SITE, SITE)
    crumbs = [{"@type": "ListItem", "position": 1, "name": CRUMB["/fa/"], "item": SITE + "/fa/"}]
    if not home:
        crumbs.append({"@type": "ListItem", "position": 2, "name": CRUMB[path], "item": url})
    ld = {"@context": "https://schema.org", "@graph": [
        {"@type": "WebPage", "@id": url + "#webpage", "url": url, "name": p["title"], "description": p["meta_description"],
         "inLanguage": "fa", "isPartOf": {"@type": "WebSite", "@id": SITE + "/#website", "name": "Muse English", "url": SITE + "/"}},
        {"@type": "BreadcrumbList", "itemListElement": crumbs}]}
    if p.get("last_checked"):
        ld["@graph"][0]["dateModified"] = "2026-11-10"

    sub = p.get("sub") or " ".join(p["lead"])
    copy = ['<span class="lbadge">☀️ %s</span>' % inline(p["kicker"]), "<h1>%s</h1>" % h1_html(p["h1"]), '<p class="lsub">%s</p>' % inline(sub)]
    if p.get("last_checked"):
        copy.append('<p class="lfa-checked">%s</p>' % inline(p["last_checked"]))
    ctas = []
    if p.get("cta_primary"):
        ctas.append('<a class="lcta-primary" href="%s">%s ←</a>' % (esc(p["cta_primary"]["href"]), inline(p["cta_primary"]["text"])))
    if p.get("cta_secondary"):
        ctas.append('<a class="lcta-secondary" href="%s">%s</a>' % (esc(p["cta_secondary"]["href"]), inline(p["cta_secondary"]["text"])))
    if ctas:
        copy.append('<div class="lctas">%s</div>' % "".join(ctas))
    if p.get("hero_note"):
        copy.append('<p class="lfa-hnote">%s</p>' % inline(p["hero_note"]))
    if p.get("stats"):
        copy.append('<div class="lstats">%s</div>' % "".join(
            '<div class="lstat"><img src="/media/landing/%s.webp" alt=""><span><b>%s</b><span>%s</span></span></div>' % (ic, inline(b), inline(s))
            for ic, b, s in p["stats"]))
    hero = ('<section class="lhero"><div class="lwrap"><div class="lhero-grid"><div class="lhero-copy">%s</div>%s</div></div></section>'
            % ("".join(copy), hero_visual(p)))

    body = []
    if p.get("teach_banner"):
        body.append(teach_banner(p["teach_banner"]))
    if home and p.get("today"):
        body.append(today_section(p["today"]))
    for n, s in enumerate(p["sections"]):
        body.append(section(s, alt=(n % 2 == 0)))
        if n == 2 and p.get("book_banner"):
            body.append(book_banner(p["book_banner"]))
    if p.get("faq"):
        qa = "".join("<details><summary>%s</summary><p>%s</p></details>" % (inline(f["q"]), inline(f["a"])) for f in p["faq"])
        body.append('<section class="lsec%s" id="faq"><div class="lwrap"><div class="lsec-head"><div><h2>پرسش‌های رایج</h2></div></div>'
                    '<div class="lfa-prose lfa-faq">%s</div></div></section>' % (" lfa-alt" if len(p["sections"]) % 2 == 0 else "", qa))
    if p.get("sources"):
        src = "".join('<li><a href="%s" target="_blank" rel="noopener">%s</a></li>' % (esc(s["url"]), esc(s["title"])) for s in p["sources"])
        body.append('<section class="lsec lfa-src"><div class="lwrap"><div class="lsec-head"><div><h2>منابع</h2></div></div>'
                    '<ul class="lfa-list" dir="ltr">%s</ul></div></section>' % src)
    c = p["cta_final"]
    body.append('<section class="lsec lfa-bandsec"><div class="lwrap"><div class="lcta-sec"><div class="lcta-in">'
                '<img class="lcta-mascot" src="/media/landing/mascot-cta.webp" alt="">'
                '<div><h2>%s</h2><p>%s</p><div class="lctas lfa-bandctas"><a class="lcta-primary" href="%s">%s ←</a></div></div>'
                '</div></div></div></section>' % (inline(c["title"]), inline(c["text"]), esc(c["href"]), inline(c["button"])))

    foot = ('<footer class="lfoot"><div class="lfoot-grid">'
            '<div class="lfoot-col"><div class="lfoot-brand"><img src="/icons/icon-192.png" alt=""><bdi>Muse English</bdi></div>'
            '<p class="lfa-foot-mail"><a href="mailto:info@museenglishapp.com"><bdi>info@museenglishapp.com</bdi></a></p></div>'
            '<div class="lfoot-col"><h4>یادگیری</h4><ul><li><a href="/blog/">درس‌های روزانه</a></li><li><a href="/blog/vocabulary/">لغت‌ها بر اساس موضوع</a></li><li><a href="/blog/grammar/">راهنماهای گرامر</a></li></ul></div>'
            '<div class="lfoot-col"><h4>سطح‌ها</h4><ul>%s</ul></div>'
            '<div class="lfoot-col"><h4>صفحه‌های فارسی</h4><ul>%s</ul></div>'
            '<div class="lfoot-col"><h4><bdi>Muse English</bdi></h4><ul>'
            '<li><a href="/about/">دربارهٔ ما</a></li><li><a href="/#/signin">ورود</a></li><li><a href="/#/signup">ثبت‌نام رایگان</a></li></ul></div>'
            '</div><div class="lfoot-base">© ۲۰۲۶ <bdi>Muse English</bdi></div></footer>') % (
        "".join('<li><a href="%s">%s</a></li>' % (h, inline(l)) for h, l in LEVELS),
        fa_pages_html(path))
    refresh = REFRESH if home else ""
    return f"""<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
{GTM}<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#FF9600">
<!-- Text: seo/fa-pages/content.py. Layout: the English landing's design system. Regenerate with seo/fa-pages/render.py; don't hand-edit. -->
<title>{esc(p["title"])}</title>
<meta name="description" content="{esc(p["meta_description"])}">
<link rel="canonical" href="{url}">
{hreflang}<meta property="og:locale" content="fa_IR">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Muse English">
<meta property="og:title" content="{esc(p["title"])}">
<meta property="og:description" content="{esc(p["meta_description"])}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{SITE}/media/landing/mascot-cta.webp">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/icons/icon-32.png">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="manifest" href="/manifest.json">
<link rel="preload" href="/fa/fonts/Vazirmatn-Regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/fa/assets/fa-site.css?v={css_v}">
{site_header.HEAD_TAGS}
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
{HOTJAR}
</head>
<body>
<div id="landing">
{promo}{nav}
<main>
{hero}
{chr(10).join(body)}
</main>
{foot}
</div>
<script>
/* Language choice: remember it so a bare museenglishapp.com opens that home next time. */
document.addEventListener('click', function (e) {{
  var b = e.target.closest && e.target.closest('.lfa-burger');
  if (b) {{ var h = b.closest('.lnav'); if (h) {{ var open = h.classList.toggle('open'); b.setAttribute('aria-expanded', open ? 'true' : 'false'); }} return; }}
  var g = e.target.closest && e.target.closest('[data-ga]');
  if (g) {{ try {{ (window.dataLayer = window.dataLayer || []).push({{ event: g.getAttribute('data-ga'), link_url: g.href }}); }} catch (err) {{}} }}
  var a = e.target.closest && e.target.closest('[data-home-lang]');
  if (a) {{ try {{ localStorage.setItem('muse_home_lang', a.getAttribute('data-home-lang')); }} catch (err) {{}} }}
}});
{INSTALL_JS}{refresh}
</script>
</body>
</html>
"""

# ---------------------------------------------------------------- stylesheet
RTL_CSS = """
/* ===== Persian / RTL layer ===== */
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:#fff}
img{max-width:100%}
#landing{font-family:"Vazirmatn",system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;line-height:1.85}
#landing h1,#landing h2,#landing h3{font-family:"Fredoka","Vazirmatn",system-ui,sans-serif;letter-spacing:0}
#landing .lhero h1{line-height:1.4;font-size:clamp(30px,4.4vw,52px)}
#landing .lsec h2{line-height:1.5}
bdi{unicode-bidi:isolate}
.lnav-in{gap:18px;max-width:1280px}
.lnav-links{margin-left:0;margin-inline-start:auto;gap:10px}
.lnav-links a,.lbrand{white-space:nowrap}
.lnav-links a{font-size:14.5px}
.lnav-links a[aria-current="page"]{color:#E8590C;font-weight:700}
.lfa-burger{display:none;background:#FFF8EE;border:1px solid #F0E2CC;font-size:21px;line-height:1;cursor:pointer;color:#232838;width:42px;height:42px;padding:0;border-radius:12px}
.lfa-acts{display:flex;align-items:center;gap:6px}
.lfa-alink{color:#4a5568!important;text-decoration:none;font-weight:700;font-size:14.5px;padding:6px 8px;border-radius:10px}
.lfa-alink:hover{background:#FFF3E2;color:#E8590C!important}
.lhero .lsub{max-width:560px}
.lfa-hnote{margin:-18px 0 26px;color:#8a6a3a;font-size:14px}
.lfa-checked{display:inline-block;background:#fff;border:1px solid #f5e3c2;border-radius:12px;padding:6px 12px;font-size:13.5px;color:#8a6a3a;margin:-12px 0 24px}
.lstats{justify-content:start}
.lhero-visual.lfa-visual{min-height:0;align-items:center}
.lhero-visual.lfa-visual img.lfa-art{width:min(440px,84vw);border-radius:32px;box-shadow:0 30px 60px rgba(255,140,0,.25),0 6px 18px rgba(0,0,0,.12)}
.lhero-visual.lfa-visual img.lfa-cut{width:auto;max-height:440px;max-width:80vw;filter:drop-shadow(0 22px 40px rgba(255,140,0,.32))}
@media(max-width:760px){.lhero-visual.lfa-visual img.lfa-art{width:min(320px,80vw)}.lhero-visual.lfa-visual img.lfa-cut{max-height:300px}}
.lfa-phone{position:relative;z-index:2}
.lhand{display:none}
.lmascot{right:auto;left:-3%;width:min(170px,40vw)}
#landing .lfoot a{color:#cbd5e1}
#landing .lfoot a:hover{color:#fff}
.lsec.lfa-alt{background:#FFF9F1}
.lsec-head .lsee{align-self:center}
.lfa-feats{grid-template-columns:repeat(4,1fr)}
.lfa-feats.lfa-five{grid-template-columns:repeat(5,1fr)}
.lfa-feats.lfa-six{grid-template-columns:repeat(3,1fr)}
.lfa-feat{text-align:start;background:#fff}
.lfa-feat p a{font-weight:600}
.lfa-gico{width:42px;height:42px;object-fit:contain;flex:none}
.ltopic-card{min-width:0}
.ltopic-card b{overflow-wrap:anywhere}
.llevel-card p{line-height:1.6}
.lfa-prose{max-width:860px;font-size:16.5px;color:#2b3443}
.lfa-prose>p{margin:0 0 16px}
.lfa-prose a{font-weight:600}
.lfa-list{margin:0 0 18px;padding-inline-start:1.3em}
.lfa-list li{margin:0 0 10px}
.lfa-list li::marker{color:#FF9600}
.lfa-note{background:#FFF3E2;border:1.5px dashed #FF9600;border-radius:18px;padding:16px 20px;margin:16px 0 20px}
.lfa-note p{margin:0}
.lfa-steps{list-style:none;counter-reset:s;margin:0 0 18px;padding:0;display:grid;gap:12px}
.lfa-steps li{counter-increment:s;position:relative;background:#fff;border:1px solid #f3e9d8;border-radius:18px;padding:16px 20px;padding-inline-start:66px}
.lfa-steps li::before{content:counter(s,persian);position:absolute;inset-inline-start:18px;top:15px;width:34px;height:34px;border-radius:50%;background:#FF9600;color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center;line-height:1;box-shadow:0 4px 12px rgba(255,150,0,.35)}
.lfa-tbl{overflow-x:auto;background:#fff;border:1px solid #f3e9d8;border-radius:18px;margin:16px 0;box-shadow:0 4px 14px rgba(0,0,0,.04)}
.lfa-tbl table{border-collapse:collapse;width:100%;font-size:15px}
.lfa-tbl th,.lfa-tbl td{padding:11px 12px;text-align:center;border-bottom:1px solid #f6ecdc;white-space:nowrap}
.lfa-tbl th{background:#FFF3E2;color:#9a4a00;font-weight:800}
.lfa-tbl td:first-child,.lfa-tbl th:first-child{font-weight:800;color:#E8590C}
.lfa-tbl tr:last-child td{border-bottom:0}
.lfa-faq details{background:#fff;border:1px solid #f3e9d8;border-radius:16px;padding:14px 18px;margin-bottom:10px}
.lfa-faq details[open]{border-color:#FFC27A}
.lfa-faq summary{font-weight:700;cursor:pointer}
.lfa-faq details p{color:#5b6472;margin:8px 0 2px}
.lfa-src .lfa-list{font-size:14.5px}
.lcta-sec .lctas{margin:0}
.lfa-bandsec{padding-top:24px}
.lfa-foot-mail a{font-size:14px}
.lfa-secs{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
.lfa-sec{display:flex;flex-direction:column;background:#fff;border:1px solid #f3e9d8;border-radius:20px;overflow:hidden;text-decoration:none!important;color:#1c2430!important;transition:border-color .15s,transform .15s}
.lfa-sec:hover{border-color:#FF9600;transform:translateY(-3px)}
.lfa-sec:focus-visible{outline:3px solid #FF9600;outline-offset:3px}
.lfa-sec-art{display:flex;align-items:center;justify-content:center;background:#FFF3E2;height:190px;padding:14px}
.lfa-sec-art img{max-height:100%;width:auto;border-radius:14px;object-fit:contain}
.lfa-sec-txt{display:flex;flex-direction:column;gap:6px;padding:16px 18px 20px}
.lfa-sec-txt b{font-family:"Fredoka","Vazirmatn",system-ui,sans-serif;font-size:19px;color:#1c2430}
.lfa-sec-txt span{color:#5b6472;font-size:14.5px;line-height:1.75}
/* Promo bar above the /fa/ home header (book a teacher; not sticky, no close button). */
.lfa-promo{background:#191930;color:#fff}
.lfa-promo-in{max-width:1280px;margin:0 auto;padding:9px 20px;display:flex;align-items:center;justify-content:center;gap:14px}
.lfa-promo-txt{margin:0;font-size:14.5px;line-height:1.6;font-weight:600;color:#fff}
#landing .lfa-promo-cta{flex:none;background:#FF9600;color:#191930;font-weight:800;font-size:14px;line-height:1;padding:9px 18px;border-radius:999px;text-decoration:none;white-space:nowrap}
#landing .lfa-promo-cta:hover{background:#FFAA33}
#landing .lfa-promo-cta:focus-visible{outline:2px solid #fff;outline-offset:2px}
@media(max-width:760px){
  .lfa-promo-in{flex-direction:column;gap:6px;padding:7px 12px 8px;text-align:center}
  .lfa-promo-txt{font-size:12.5px;line-height:1.6;font-weight:600}
  #landing .lfa-promo-cta{font-size:13px;padding:7px 16px}
}
@media(max-width:370px){.lfa-promo-txt{font-size:12px}}
/* Teacher-recruitment band after the /fa/ home hero (same look as .teach-banner in css/main.css). */
.teach-banner{background:#14244B;color:#fff;padding:72px 20px;text-align:center}
.teach-banner-in{max-width:880px;margin:0 auto}
.teach-banner-eyebrow{display:inline-block;background:rgba(255,150,0,.16);color:#FFB35C;border:1px solid rgba(255,150,0,.45);border-radius:999px;padding:7px 18px;font-size:14.5px;font-weight:700;line-height:1.6;margin-bottom:22px}
#landing .teach-banner-h{color:#fff;font-size:clamp(27px,4.2vw,44px);line-height:1.5;font-weight:800;margin:0 auto 18px;max-width:820px;text-wrap:balance}
.teach-banner-sub{color:rgba(255,255,255,.84);font-size:clamp(16px,2vw,19.5px);line-height:1.9;max-width:680px;margin:0 auto 34px}
.teach-banner-ctas{display:flex;gap:22px;align-items:center;justify-content:center;flex-wrap:wrap}
#landing .teach-banner-cta{background:linear-gradient(100deg,#FFA029,#F55D07);color:#fff;padding:16px 42px;border-radius:999px;font-weight:800;text-decoration:none;font-size:18px;line-height:1.5;box-shadow:0 10px 26px rgba(245,93,7,.4)}
#landing .teach-banner-cta:hover{filter:brightness(1.06)}
#landing .teach-banner-more{color:#fff;font-weight:700;text-decoration:none;font-size:16.5px;border-bottom:2px solid rgba(255,255,255,.4);padding-bottom:3px}
#landing .teach-banner-more:hover{border-bottom-color:#FFB35C}
#landing .teach-banner a:focus-visible{outline:3px solid #FFB35C;outline-offset:4px}
@media(max-width:640px){
  .teach-banner{padding:52px 18px}
  .teach-banner-ctas{flex-direction:column;gap:18px}
  #landing .teach-banner-cta{display:block;width:100%;max-width:420px;padding:17px 20px}
}
@media(max-width:1020px){.lfa-feats,.lfa-feats.lfa-five,.lfa-feats.lfa-six{grid-template-columns:repeat(2,1fr)}}
/* Ten menu links fit one row only on wide screens; below that the menu sits behind the ☰ button. */
@media(max-width:1280px){
  .lnav-in{flex-wrap:wrap;row-gap:4px;padding-bottom:6px;gap:10px}
  .lfa-burger{display:flex;align-items:center;justify-content:center;flex:none}
  .lnav-links{display:none}
  .lnav.open .lnav-links{display:grid;grid-template-columns:1fr 1fr;order:3;width:100%;margin:8px 0 4px;gap:6px;background:#fff;border:1px solid #f3e9d8;border-radius:14px;padding:8px;box-shadow:0 10px 24px rgba(0,0,0,.08)}
  .lnav-links a{white-space:normal;padding:10px 12px;font-size:14.5px;border-radius:10px;background:#FFF9F0}
  .lnav-links a[aria-current="page"]{background:#FFE8D1}
  .lfa-acts{margin-inline-start:auto}
}
@media(max-width:860px){.lfa-secs{grid-template-columns:1fr}.lfa-sec{flex-direction:row;align-items:stretch}.lfa-sec-art{width:132px;height:auto;flex:none;padding:10px}.lfa-sec-txt{padding:14px 16px}}
@media(max-width:760px){
  .lfa-acts{margin-inline-start:auto}
  .lstats{justify-content:center}
  .lfa-hnote,.lfa-checked{margin-top:-14px}
  .lmascot{left:2%;right:auto;width:118px}
  .lfa-tbl table{font-size:12.5px}
  .lfa-tbl th,.lfa-tbl td{padding:9px 4px}
  .ltopic-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .lsec{padding:44px 0}
}
@media(max-width:520px){.lfa-feats,.lfa-feats.lfa-five,.lfa-feats.lfa-six{grid-template-columns:1fr}.lnav-in{padding:10px 14px}.lbrand{gap:7px}.lbrand bdi{font-size:14px}.lnav-cta{padding:8px 12px;font-size:14px}.ltopic-card span span{display:none}}
@media(max-width:370px){.lbrand bdi{display:none}}
"""

def build_css():
    st = re.search(r"<style>\s*(/\* ---- Muse English landing.*?)</style>", ROOT, re.S).group(1)
    st = st.replace("html.app-mode #landing{display:none!important}", "").replace("html:not(.app-mode) #splash{display:none!important}", "")
    fonts = "".join("@font-face{font-family:'Vazirmatn';src:url('/fa/fonts/Vazirmatn-%s.woff2') format('woff2');font-weight:%d;font-style:normal;font-display:swap}\n" % (n, w)
                    for n, w in (("Regular", 400), ("Medium", 500), ("Bold", 700), ("ExtraBold", 800)))
    fonts += '@font-face{font-family:"Fredoka";src:url("/fonts/fredoka-700.woff2") format("woff2");font-weight:500 700;font-display:swap}\n'
    return "/* Generated by seo/fa-pages/render.py from the root landing CSS + an RTL layer. Don't hand-edit. */\n" + fonts + st + RTL_CSS

NAV_RE = re.compile(r'(?:<button class="lfa-burger"[^>]*>☰</button>\n?)?<nav class="lnav-links"[^>]*aria-label="منوی اصلی">.*?</nav>', re.S)
# The unified site header (2026-12-30): hand-built /fa/ pages get the whole old
# <header class="lnav"> block swapped for tools/site_header.py's header, plus the
# shared header CSS/JS tags injected once.
HDR_RE = re.compile(r'<header class="(?:lnav|shdr)"[^>]*>.*?</header>', re.S)
FOOT_RE = re.compile(r'(<div class="lfoot-col"><h4>صفحه‌های فارسی</h4><ul>).*?(</ul></div>)', re.S)
CSS_RE = re.compile(r'/fa/assets/fa-site\.css\?v=[0-9a-f]+')

# The app can be installed from every /fa/ page (2026-12-24): the page links the app manifest, so
# Chrome's menu offers "Install app" instead of only "Create shortcut" (the home page FAQ tells
# visitors to install from the browser menu). Chrome's own automatic install bar stays off, as in
# the app (INSTALL_POPUPS_OFF). The installed app opens at / in standalone mode, which never
# redirects to /fa/.
MANIFEST_LINK = '<link rel="manifest" href="/manifest.json">'
INSTALL_JS = "/* fa-install: no automatic install bar; installing from the browser menu still works. */\n" \
             "window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); });\n"
TOUCH_LINK = '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">'

def ensure_install(src):
    """Add the manifest link and the install-bar guard to a hand-built /fa/ page, once."""
    if 'rel="manifest"' not in src and TOUCH_LINK in src:
        src = src.replace(TOUCH_LINK, TOUCH_LINK + "\n" + MANIFEST_LINK, 1)
    if "fa-install:" not in src and "</body>" in src:
        src = src.replace("</body>", "<script>\n" + INSTALL_JS + "</script>\n</body>", 1)
    return src

def sync_chrome(css_v, rendered):
    """Hand-built /fa/ pages (not in content.py) share the same header menu, footer list and
    stylesheet version; rewrite just those three parts so every /fa/ page agrees."""
    changed = []
    for dirpath, _, files in os.walk(os.path.join(REPO, "fa")):
        if "index.html" not in files:
            continue
        out = os.path.join(dirpath, "index.html")
        path = "/" + os.path.relpath(dirpath, REPO).replace(os.sep, "/") + "/"
        if path in rendered:
            continue
        src = open(out, encoding="utf-8").read()
        new = HDR_RE.sub(lambda m: site_header.header_html(site_header.active_for(path)), src, count=1)
        if "site-header.css" not in new:
            new = new.replace("</head>", site_header.HEAD_TAGS + "\n</head>", 1)
        new = FOOT_RE.sub(lambda m: m.group(1) + fa_pages_html(path) + m.group(2), new, count=1)
        new = CSS_RE.sub("/fa/assets/fa-site.css?v=" + css_v, new)
        new = ensure_install(new)
        if new != src:
            open(out, "w", encoding="utf-8").write(new)
            changed.append(path)
    return changed

if __name__ == "__main__":
    css = build_css()
    css_v = hashlib.sha1(css.encode()).hexdigest()[:8]
    open(os.path.join(REPO, "fa", "assets", "fa-site.css"), "w", encoding="utf-8").write(css)
    for p in PAGES:
        out = os.path.join(REPO, p["path"].strip("/"), "index.html")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, "w", encoding="utf-8").write(page(p, css_v))
        print("wrote", out)
    for path in sync_chrome(css_v, {p["path"] for p in PAGES}):
        print("synced menu/footer", path)
    print("css", css_v, len(css))
