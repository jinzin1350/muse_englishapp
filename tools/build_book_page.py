#!/usr/bin/env python3
"""Generate book/index.html — the public web booking page (2026-12-24).

The teacher list + prices are baked into the static HTML at build time
from LIVE Supabase data (SEO: real names/prices in the HTML), and the
page's book.js refreshes them client-side from Supabase on load, so
price changes do not need a rebuild. The booking rules mirror
src/app/28-teachers.js exactly:

  - seller gate: founding teachers (mehrad, hamid-mollazadeh) always;
    tier <= 2; and — while FAKE_TEACHERS_PUBLIC is on in 28-teachers.js —
    the funnel (fake/AI) teachers. KEEP THE FLAG BELOW IN SYNC with
    FAKE_TEACHERS_PUBLIC in src/app/28-teachers.js.
  - price resolution per field: class_pricing_teacher -> class_pricing
    (id=1) -> built-in CLASS_PRODUCTS defaults.
  - Mehrad pinned first, then by display name.
  - teacher photos on *.supabase.co are rewritten to the same-origin
    /sb proxy so they load from Iran.

Usage: python3 tools/build_book_page.py   (writes book/index.html)
Reads the service key from ~/.config/supabase/service_role_key.
"""
import json, os, sys, urllib.request, html

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SB = "https://hxkxowjbnbfyqiifuydn.supabase.co"
PROXY = "https://museenglishapp.com/sb"

FAKE_TEACHERS_PUBLIC = True  # mirror of src/app/28-teachers.js — keep in sync
FOUNDING = {"mehrad", "hamid-mollazadeh"}
DEFAULTS = {  # CLASS_PRODUCTS in src/app/28-teachers.js (amounts only)
    "trial":  {"irr": 50000,   "cad": 500},
    "single": {"irr": 350000,  "cad": 2500},
    "pack4":  {"irr": 1260000, "cad": 9000},
    "pack8":  {"irr": 2240000, "cad": 16000},
}
PRODUCTS = [
    ("trial",  "جلسه‌ی آشنایی", "۱۵ دقیقه"),
    ("single", "کلاس خصوصی", "۵۰ دقیقه"),
    ("pack4",  "پکیج ۴ جلسه‌ای", "۴ × ۵۰ دقیقه"),
    ("pack8",  "پکیج ۸ جلسه‌ای", "۸ × ۵۰ دقیقه"),
]
# Launch display stats, same dict as TCH_STATS in 28-teachers.js.
TCH_STATS = {
    "mehrad": {"students": 420, "satisfaction": 95},
    "hamid-mollazadeh": {"students": 150, "satisfaction": 98},
}

FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")

def fa_num(n):
    s = f"{int(round(abs(n))):,}".replace(",", "٬")
    return s.translate(FA_DIGITS)

def fa_cad(cents):
    v = cents / 100.0
    s = str(int(v)) if v == int(v) else f"{v:.2f}"
    return s.translate(FA_DIGITS)

def fetch(path, key):
    req = urllib.request.Request(SB + path, headers={
        "apikey": key, "Authorization": "Bearer " + key})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)

def row_map(r):
    if not r:
        return None
    def num(x):
        return None if x is None else int(x)
    return {k: {"irr": num(r.get(k + "_irr")), "cad": num(r.get(k + "_cad"))}
            for k in ("trial", "single", "pack4", "pack8")}

def resolve(key, teacher_row, global_row):
    d = DEFAULTS[key]
    t = (teacher_row or {}).get(key) or {}
    g = (global_row or {}).get(key) or {}
    irr = t.get("irr") if t.get("irr") is not None else (g.get("irr") if g.get("irr") is not None else d["irr"])
    cad = t.get("cad") if t.get("cad") is not None else (g.get("cad") if g.get("cad") is not None else d["cad"])
    return {"irr": irr, "cad": cad}

def stars_html(n):
    if not n or n < 1:
        return ""
    n = min(3, int(round(n)))
    return '<span class="bk-stars" aria-hidden="true">' + "★" * n + "☆" * (3 - n) + "</span>"

def photo_url(u):
    if not u:
        return ""
    return u.replace(SB, PROXY)

def main():
    with open(os.path.expanduser("~/.config/supabase/service_role_key")) as fh:
        key = fh.read().strip()
    teachers = fetch("/rest/v1/teachers?select=id,user_id,ref_code,display_name,"
                     "photo_url,bio,specialty,experience_years,status,tier,"
                     "funnel_ref_code,onboarding&status=eq.approved"
                     "&order=display_name.asc", key)
    grows = fetch("/rest/v1/class_pricing?select=*&id=eq.1", key)
    global_row = row_map(grows[0]) if grows else None
    trows = fetch("/rest/v1/class_pricing_teacher?select=*", key)
    by_teacher = {r["teacher_id"]: row_map(r) for r in trows if r.get("teacher_id")}

    out = []
    for t in teachers:
        tier = t.get("tier")
        bookable = (t["ref_code"] in FOUNDING
                    or (FAKE_TEACHERS_PUBLIC and t.get("funnel_ref_code"))
                    or (tier is not None and tier <= 2))
        if not bookable or not t.get("id"):
            continue
        ob = t.get("onboarding") or {}
        stars = ob.get("stars")
        prices = {k: resolve(k, by_teacher.get(t["id"]), global_row) for k, _, _ in PRODUCTS}
        out.append({
            "id": t["id"], "ref_code": t.get("ref_code") or "",
            "display_name": t.get("display_name") or "",
            "photo_url": photo_url(t.get("photo_url") or ""),
            "bio": t.get("bio") or "", "specialty": t.get("specialty") or "",
            "experience_years": t.get("experience_years"),
            "tier": tier, "funnel_ref_code": t.get("funnel_ref_code") or "",
            "stars": int(stars) if stars else None,
            "prices": prices,
        })
    out.sort(key=lambda t: (0 if t["ref_code"] == "mehrad" else 1, t["display_name"]))

    cards = []
    for t in out:
        ini = (t["display_name"] or "?").strip()[:1].upper()
        photo = (f'<img class="bk-ava" src="{html.escape(t["photo_url"], quote=True)}" '
                 f'alt="{html.escape(t["display_name"], quote=True)}" loading="lazy">') if t["photo_url"] \
            else f'<div class="bk-ava bk-ini">{html.escape(ini)}</div>'
        stats = TCH_STATS.get(t["ref_code"])
        stats_html = ""
        if stats:
            stats_html = (f'<div class="bk-stats">👥 {fa_num(stats["students"])} زبان‌آموز · '
                          f'⭐ {fa_num(stats["satisfaction"])}٪ رضایت</div>')
        rows = []
        for k, label, mins in PRODUCTS:
            p = t["prices"][k]
            rows.append(
                f'<div class="bk-price-row"><span>{label} <small>({mins})</small></span>'
                f'<span class="bk-price"><b>{fa_num(p["irr"])} تومان</b> '
                f'<small dir="ltr">CA${fa_cad(p["cad"])}</small></span></div>')
        cards.append(
            f'<article class="bk-card" data-ref="{html.escape(t["ref_code"], quote=True)}">'
            f'<div class="bk-card-head">{photo}'
            f'<div class="bk-card-id"><h3>{html.escape(t["display_name"])}</h3>'
            f'{stars_html(t["stars"])}'
            + (f'<div class="bk-spec">{html.escape(t["specialty"])}</div>' if t["specialty"] else "")
            + (f'<div class="bk-exp">🎓 {fa_num(t["experience_years"])} سال سابقه تدریس</div>' if t["experience_years"] else "")
            + f'</div></div>'
            + stats_html
            + (f'<p class="bk-bio">{html.escape(t["bio"])}</p>' if t["bio"] else "")
            + '<div class="bk-prices">' + "".join(rows) + '</div>'
            + f'<button class="bk-book-btn" data-book="{html.escape(t["ref_code"], quote=True)}">رزرو کلاس</button>'
            + '</article>')

    names = "، ".join(t["display_name"] for t in out[:4])
    data = {"teachers": out, "generated": True}
    page = TEMPLATE.replace("%%CARDS%%", "\n".join(cards)) \
                   .replace("%%NAMES%%", html.escape(names)) \
                   .replace("%%DATA%%", json.dumps(data, ensure_ascii=False))
    dest = os.path.join(REPO, "book", "index.html")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "w", encoding="utf-8") as fh:
        fh.write(page)
    print(f"wrote {dest}: {len(out)} teachers, {len(page)} bytes")

TEMPLATE = r"""<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>رزرو کلاس خصوصی زبان انگلیسی با معلم | Muse English</title>
<meta name="description" content="رزرو آنلاین کلاس خصوصی زبان انگلیسی با معلم‌های Muse English (%%NAMES%% و…) — جلسه‌ی آشنایی ۱۵ دقیقه‌ای، کلاس تکی و پکیج‌های ۴ و ۸ جلسه‌ای. پرداخت تومانی و دلاری، لغو رایگان تا ۴۸ ساعت قبل از کلاس. بدون نیاز به نصب اپ.">
<meta name="theme-color" content="#14244B">
<link rel="canonical" href="https://museenglishapp.com/book/">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="apple-touch-icon" href="/icons/icon-192.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Muse English">
<meta property="og:title" content="رزرو کلاس خصوصی زبان انگلیسی با معلم | Muse English">
<meta property="og:description" content="معلمت رو انتخاب کن، ساعت رو مشخص کن و همین‌جا رزرو و پرداخت کن — بدون نصب اپ. پرداخت تومانی و دلاری، لغو رایگان تا ۴۸ ساعت قبل.">
<meta property="og:url" content="https://museenglishapp.com/book/">
<meta property="og:image" content="https://museenglishapp.com/icons/icon-512.png">
<meta property="og:locale" content="fa_IR">
<link rel="stylesheet" href="book.css?v=1">
<script src="/js/vendor/supabase.min.js" defer></script>
<script src="book.js?v=1" defer></script>
</head>
<body>
<header class="header"><div class="shell header-inner">
<a class="brand" href="/" dir="ltr"><img src="/icons/icon-192.png" alt="" aria-hidden="true"><span>Muse English</span></a>
<a class="button ghost" href="/install">نصب اپ</a>
</div></header>

<main class="shell">
<section class="hero">
<h1>کلاس خصوصی زبان انگلیسی، با معلم واقعی</h1>
<p>معلمت رو انتخاب کن، ساعت رو مشخص کن و همین‌جا رزرو و پرداخت کن — بدون نیاز به نصب اپ. کلاس‌ها آنلاین و زنده برگزار می‌شن و لینک جلسه قبل از شروع برات میاد.</p>
<div class="perks"><span>🎓 معلم‌های تأییدشده</span><span>🕒 ساعت به انتخاب تو</span><span>↩️ لغو رایگان تا ۴۸ ساعت قبل</span><span>💳 پرداخت تومان یا دلار کانادا</span></div>
</section>

<section id="teachers-sec">
<h2 class="sec-title">معلم‌ها و قیمت‌ها</h2>
<div class="bk-grid" id="bk-grid">
%%CARDS%%
</div>
<p class="note">قیمت نهایی بر اساس شماره موبایلت مشخص می‌شه: شماره‌ی ایران = تومان، بقیه = دلار کانادا — دقیقاً مثل داخل اپ.</p>
</section>

<section class="panel" id="book-panel" hidden>
<h2 class="sec-title">رزرو کلاس</h2>
<div class="bk-sel" id="bk-sel"></div>

<div class="step">
<div class="step-h"><span class="step-n">۱</span><h3>نوع کلاس</h3></div>
<div id="bk-products"></div>
</div>

<div class="step">
<div class="step-h"><span class="step-n">۲</span><h3>حساب کاربری</h3></div>
<div id="bk-auth"></div>
</div>

<div class="step">
<div class="step-h"><span class="step-n">۳</span><h3>انتخاب ساعت</h3></div>
<div id="bk-slots"><p class="muted">اول وارد حسابت شو تا ساعت‌های خالی رو ببینی.</p></div>
</div>

<div class="step">
<div class="step-h"><span class="step-n">۴</span><h3>تأیید و پرداخت</h3></div>
<div class="disc-row">
<input type="text" id="bk-disc-code" autocomplete="off" placeholder="کد تخفیف (اختیاری)">
<button type="button" class="button ghost" id="bk-disc-apply">اعمال</button>
</div>
<div class="disc-msg" id="bk-disc-msg" role="status"></div>
<div class="sum" id="bk-sum"></div>
<button class="button primary big" id="bk-submit" disabled>ثبت رزرو</button>
<p class="note">تا ۴۸ ساعت قبل از کلاس، لغو یا جابه‌جایی رایگانه.</p>
<div class="form-error" id="bk-error" role="alert"></div>
</div>
</section>

<section class="panel" id="done-panel" hidden></section>

<section class="faq">
<h2 class="sec-title">سؤالات پرتکرار</h2>
<details><summary>کلاس کجا برگزار می‌شود؟</summary><p>آنلاین، با لینک ویدئویی (گوگل میت) که قبل از شروع جلسه توی اپ Muse English، بخش «کلاس‌های من» میاد. برای دیدن لینک و مدیریت رزروهات، اپ رو نصب کن — حسابت همینه، دوباره ثبت‌نام لازم نیست.</p></details>
<details><summary>پرداخت چطور انجام می‌شود؟</summary><p>اگه شماره موبایلت ایرانیه، مبلغ به تومانه و پرداخت دستی از طریق پشتیبانی انجام می‌شه؛ رزروت ثبت می‌شه و بعد از تأیید پرداخت نهایی می‌شه. شماره‌های خارجی با کارت بانکی و به دلار کانادا از درگاه امن Stripe پرداخت می‌کنن.</p></details>
<details><summary>لغو یا جابه‌جایی چطوره؟</summary><p>تا ۴۸ ساعت قبل از شروع کلاس، لغو و جابه‌جایی رایگانه؛ از داخل اپ، بخش «کلاس‌های من».</p></details>
<details><summary>کلاس نیمه‌خصوصی (گروهی) هم هست؟</summary><p>بله، کلاس‌های نیمه‌خصوصی ۲ تا ۴ نفره فعلاً فقط از داخل اپ قابل رزروه. <a href="/install">اپ رو نصب کن</a> و از بخش کلاس‌ها ببینشون.</p></details>
<details><summary>حساب اپ رو دارم؛ باید دوباره ثبت‌نام کنم؟</summary><p>نه. با همون ایمیل و رمز اپ وارد شو؛ رزروت روی همون حساب ثبت می‌شه.</p></details>
</section>

<section class="appcta">
<h2>رزروهات رو توی اپ مدیریت کن</h2>
<p>اپ Muse English رو نصب کن تا لینک جلسه، یادآوری و لغو/جابه‌جایی کلاس‌ها دم دستت باشه.</p>
<a class="button primary" href="/install">نصب اپ Muse English</a>
</section>
</main>

<footer class="footer"><span dir="ltr">Muse English</span> · ساخته‌شده در کانادا</footer>
<script>window.BOOK_DATA = %%DATA%%;</script>
</body>
</html>
"""

if __name__ == "__main__":
    main()
