#!/usr/bin/env python3
"""Generate book-teachers/index.html — the diaspora teacher-booking
landing page (2026-12-24, Alireza's order; rebuilt 2026-12-25 to the
approved plan in goals/.../files/teachers-landing-plan-2026-12-24.md).

Core message (Alireza's words): «فارسی‌زبان‌های خارج از ایران، برای
امتحانات و آموزش زبان، می‌تونید بهترین اساتید ایرانی رو با بهترین
قیمت رزرو کنید» — use cases: CELPIP / IELTS / PTE prep, daily
conversation, language partner. NO score or result guarantees anywhere.

Audience: Persian speakers OUTSIDE Iran. The page is marketing only —
every booking CTA goes to /book/, where the real booking system lives.

Teacher list + prices are baked in from LIVE Supabase data with the
exact same rules as tools/build_book_page.py (imported, not copied):
seller gate (founding + tier<=2 + funnel teachers while
FAKE_TEACHERS_PUBLIC), per-field price resolution, /sb photo proxy,
Mehrad pinned first. "From" prices = the minimum across the public
teachers, computed at generation time — never hardcoded. The trust-bar
learner count is the live profiles.referred_by total for the two
founding teachers, floored to the nearest 50.

Imagery: flat editorial illustrations in book-teachers/assets/,
generated 2026-12-25 via the gpt-image-2 style library (templates:
illustration-art-style + scene-storytelling; no text inside images).

Usage: python3 tools/build_teachers_page.py   (writes book-teachers/index.html)
Reads the service key from ~/.config/supabase/service_role_key.
"""
import json, os, sys, html, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_book_page as bk

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SB = bk.SB


def stars_html(n):
    if not n or n < 1:
        return ""
    n = min(3, int(round(n)))
    return '<span class="tc-stars" aria-hidden="true">' + "★" * n + "☆" * (3 - n) + "</span>"


def cad(cents):
    return '<span dir="ltr">CA$' + bk.fa_cad(cents) + "</span>"


def fetch_count(path, key):
    """Exact row count via PostgREST Content-Range (HEAD request)."""
    req = urllib.request.Request(SB + path, method="HEAD", headers={
        "apikey": key, "Authorization": "Bearer " + key,
        "Prefer": "count=exact"})
    with urllib.request.urlopen(req, timeout=30) as r:
        cr = r.headers.get("Content-Range") or ""
    return int(cr.rsplit("/", 1)[1])


FAQ = [
    ("برای آمادگی امتحان (سلپیپ، آیلتس، پی‌تی‌ای) هم می‌شود رزرو کرد؟",
     "بله — موقع رزرو هدفت را بگو؛ استاد برنامه را بر همان اساس می‌چیند: تمرین اسپیکینگ و ساختار آزمون برای سلپیپ و آیلتس، یا تمرین بخش‌های آزمون پی‌تی‌ای. ادعای ما کیفیت استاد و قیمت است، نه تضمین نمره — برای آمادگی و تمرین کنارت هستیم."),
    ("ساعت کلاس‌ها به وقت کجاست؟",
     "ساعت‌های خالی موقع رزرو به وقت محلی خودت نمایش داده می‌شن — هر جای دنیا که باشی، همان ساعتی را انتخاب می‌کنی که روی تقویم خودت می‌بینی و معلم سر همان ساعت حاضر می‌شود."),
    ("از خارج از ایران چطور پرداخت کنم؟",
     "با کارت بانکی (ویزا یا مسترکارت) از درگاه امن Stripe و به دلار کانادا. اگر شماره موبایلت ایرانی باشد، پرداخت تومانی هم ممکن است."),
    ("وصل شدن به استاد پولی است؟",
     "نه — انتخاب استاد، چت با او و تکلیف گرفتن رایگان است؛ فقط کلاس خصوصی و نیمه‌خصوصی پولی است."),
    ("کلاس‌ها کجا برگزار می‌شود؟",
     "آنلاین، با گوگل میت. لینک جلسه قبل از شروع در اپ Muse English، بخش «کلاس‌های من» می‌آید و ضبط و متن پیاده‌سازی‌شده‌ی جلسه هم داخل اپ می‌ماند تا بعداً مرورش کنی."),
    ("اگر از کلاس راضی نبودم یا نتوانستم بیایم چه می‌شود؟",
     "تا ۴۸ ساعت قبل از شروع کلاس، لغو یا جابه‌جایی رایگان است؛ کافی است از بخش «کلاس‌های من» در اپ انجامش بدهی."),
    ("سطحم را نمی‌دانم؛ از کجا شروع کنم؟",
     "داخل اپ تعیین سطح می‌دهی؛ یا با جلسه‌ی آشنایی شروع کن تا استاد سطحت را بسنجد و مسیر مناسب خودت را پیشنهاد بدهد."),
    ("استادها چه کسانی‌اند؟",
     "معلم‌های تأییدشده‌ی ایران. سابقه، تخصص و ستاره‌ی هر معلم روی کارت خودش نوشته شده است تا با خیال راحت انتخاب کنی — و رزرو همه‌ی استادها از همین سایت انجام می‌شود."),
    ("بدون نصب اپ می‌شود کلاس رزرو کرد؟",
     "بله — رزرو و پرداخت همین‌جا در سایت کامل انجام می‌شود. اپ برای چت و تکلیف، مدیریت رزروها و تمرین روزانه است؛ نصبش را پیشنهاد می‌کنیم ولی اجباری نیست."),
]

GOALS = [
    ("goal-celpip", "assets/goal-celpip.webp", "آمادگی سلپیپ (CELPIP)",
     "برای مهاجرت و شهروندی کانادا؛ تمرین اسپیکینگ و ساختار آزمون با استاد.",
     "آشنایی با ساختار آزمون سلپیپ و تمرین اسپیکینگ با معلم ایرانی"),
    ("goal-ielts", "assets/goal-ielts.webp", "آمادگی آیلتس (IELTS)",
     "اسپیکینگ و آمادگی کلی آزمون، قدم‌به‌قدم و با برنامه‌ی استاد.",
     "آمادگی آزمون آیلتس با معلم ایرانی — مطالعه، کتاب و حباب‌های گفت‌وگو"),
    ("goal-pte", "assets/goal-pte.webp", "آمادگی پی‌تی‌ای (PTE)",
     "برای مهاجرت و تحصیل؛ تمرین بخش‌های کامپیوتری آزمون با استاد.",
     "تمرین آزمون کامپیوتری PTE با هدست و میکروفون، نمایی از سیدنی"),
    ("goal-conversation", "assets/goal-conversation.webp", "مکالمه‌ی روزانه",
     "روان‌شدن در حرف‌زدن روزمره‌ی زندگی و کار در کشور جدید.",
     "مکالمه‌ی روزمره در کافه‌ای در تورنتو با دوستان جدید"),
    ("goal-partner", "assets/goal-partner.webp", "پارتنر زبان",
     "تمرین منظم مکالمه با یه همراه ثابت که غلط‌هات رو می‌گیره و راه رو نشونت می‌ده.",
     "تمرین منظم مکالمه با پارتنر زبان در تماس ویدیویی و تقویم تمرین"),
]


def main():
    with open(os.path.expanduser("~/.config/supabase/service_role_key")) as fh:
        key = fh.read().strip()
    teachers = bk.fetch("/rest/v1/teachers?select=id,user_id,ref_code,display_name,"
                        "photo_url,bio,specialty,experience_years,status,tier,"
                        "funnel_ref_code,onboarding&status=eq.approved"
                        "&order=display_name.asc", key)
    grows = bk.fetch("/rest/v1/class_pricing?select=*&id=eq.1", key)
    global_row = bk.row_map(grows[0]) if grows else None
    trows = bk.fetch("/rest/v1/class_pricing_teacher?select=*", key)
    by_teacher = {r["teacher_id"]: bk.row_map(r) for r in trows if r.get("teacher_id")}

    # Live linked-learner count for the trust bar (founding teachers).
    linked = None
    try:
        linked = sum(fetch_count(f"/rest/v1/profiles?select=id&referred_by=eq.{ref}", key)
                     for ref in ("mehrad", "hamid-mollazadeh"))
        linked = (linked // 50) * 50  # floor to nearest 50 — «بیش از X»
    except Exception:
        linked = None

    out = []
    for t in teachers:
        tier = t.get("tier")
        bookable = (t["ref_code"] in bk.FOUNDING
                    or (bk.FAKE_TEACHERS_PUBLIC and t.get("funnel_ref_code"))
                    or (tier is not None and tier <= 2))
        if not bookable or not t.get("id"):
            continue
        ob = t.get("onboarding") or {}
        stars = ob.get("stars")
        prices = {k: bk.resolve(k, by_teacher.get(t["id"]), global_row)
                  for k, _, _ in bk.PRODUCTS}
        out.append({
            "id": t["id"], "ref_code": t.get("ref_code") or "",
            "display_name": t.get("display_name") or "",
            "photo_url": bk.photo_url(t.get("photo_url") or ""),
            "bio": t.get("bio") or "", "specialty": t.get("specialty") or "",
            "experience_years": t.get("experience_years"),
            "stars": int(stars) if stars else None,
            "prices": prices,
        })
    out.sort(key=lambda t: (0 if t["ref_code"] == "mehrad" else 1, t["display_name"]))

    mins = {}
    for k, _, _ in bk.PRODUCTS:
        mins[k] = {"cad": min(t["prices"][k]["cad"] for t in out),
                   "irr": min(t["prices"][k]["irr"] for t in out)}

    cards = []
    for t in out:
        ini = (t["display_name"] or "?").strip()[:1].upper()
        photo = (f'<img class="tc-ava" src="{html.escape(t["photo_url"], quote=True)}" '
                 f'alt="{html.escape(t["display_name"], quote=True)}" loading="lazy">') if t["photo_url"] \
            else f'<div class="tc-ava tc-ini">{html.escape(ini)}</div>'
        stats = bk.TCH_STATS.get(t["ref_code"])
        stats_html = ""
        if stats:
            stats_html = (f'<div class="tc-stats">👥 {bk.fa_num(stats["students"])} زبان‌آموز · '
                          f'⭐ {bk.fa_num(stats["satisfaction"])}٪ رضایت</div>')
        p = t["prices"]
        cards.append(
            f'<article class="tc-card" data-ref="{html.escape(t["ref_code"], quote=True)}">'
            f'<div class="tc-card-head">{photo}'
            f'<div class="tc-card-id"><h3>{html.escape(t["display_name"])}</h3>'
            f'{stars_html(t["stars"])}'
            + (f'<div class="tc-spec">{html.escape(t["specialty"])}</div>' if t["specialty"] else "")
            + (f'<div class="tc-exp">🎓 {bk.fa_num(t["experience_years"])} سال سابقه تدریس</div>' if t["experience_years"] else "")
            + f'</div></div>'
            + stats_html
            + (f'<p class="tc-bio">{html.escape(t["bio"])}</p>' if t["bio"] else "")
            + '<div class="tc-prices">'
            + f'<div class="tc-main-price"><span>کلاس خصوصی <small>(۵۰ دقیقه)</small></span>'
              f'<span class="tc-price"><b>{cad(p["single"]["cad"])}</b> '
              f'<small>{bk.fa_num(p["single"]["irr"])} تومان</small></span></div>'
            + f'<div class="tc-sub-prices"><span>جلسه‌ی آشنایی {cad(p["trial"]["cad"])}</span>'
              f'<span>پکیج ۴ جلسه‌ای {cad(p["pack4"]["cad"])}</span>'
              f'<span>پکیج ۸ جلسه‌ای {cad(p["pack8"]["cad"])}</span></div>'
            + '</div>'
            + '<a class="tc-book-btn" href="/book/">رزرو کلاس با این معلم</a>'
            + '</article>')

    price_rows = []
    for k, label, mins_label in bk.PRODUCTS:
        price_rows.append(
            f'<div class="pr-row"><span>{label} <small>({mins_label})</small></span>'
            f'<span class="pr-val">از <b>{cad(mins[k]["cad"])}</b> '
            f'<small>({bk.fa_num(mins[k]["irr"])} تومان)</small></span></div>')

    goal_cards = []
    for gid, img, title, desc, alt in GOALS:
        goal_cards.append(
            f'<article class="goal-card" id="{gid}">'
            f'<img src="{img}" alt="{html.escape(alt, quote=True)}" loading="lazy" width="900" height="675">'
            f'<div class="goal-body"><h3>{title}</h3><p>{desc}</p>'
            f'<a class="goal-btn" href="/book/">رزرو کلاس</a></div></article>')

    if linked:
        trust_linked = (f'<div class="trust-item"><b>+{bk.fa_num(linked)}</b>'
                        f'<span>زبان‌آموز به استاد وصل‌اند</span></div>')
    else:
        trust_linked = ('<div class="trust-item"><b>صدها</b>'
                        '<span>زبان‌آموز به استاد وصل‌اند</span></div>')

    faq_html = "\n".join(
        f"<details><summary>{html.escape(q)}</summary><p>{html.escape(a)}</p></details>"
        for q, a in FAQ)
    faq_ld = json.dumps({
        "@context": "https://schema.org", "@type": "FAQPage",
        "mainEntity": [{"@type": "Question", "name": q,
                        "acceptedAnswer": {"@type": "Answer", "text": a}}
                       for q, a in FAQ]}, ensure_ascii=False)

    page = TEMPLATE \
        .replace("%%CARDS%%", "\n".join(cards)) \
        .replace("%%PRICE_ROWS%%", "\n".join(price_rows)) \
        .replace("%%GOAL_CARDS%%", "\n".join(goal_cards)) \
        .replace("%%TRUST_LINKED%%", trust_linked) \
        .replace("%%FAQ%%", faq_html) \
        .replace("%%FAQ_LD%%", faq_ld) \
        .replace("%%MIN_SINGLE_CAD%%", bk.fa_cad(mins["single"]["cad"])) \
        .replace("%%TRIAL_CAD%%", bk.fa_cad(mins["trial"]["cad"])) \
        .replace("%%TRIAL_IRR%%", bk.fa_num(mins["trial"]["irr"]))
    dest = os.path.join(REPO, "book-teachers", "index.html")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "w", encoding="utf-8") as fh:
        fh.write(page)
    print(f"wrote {dest}: {len(out)} teachers, {len(page)} bytes; "
          f"min single CA${mins['single']['cad']/100:.2f}, trial CA${mins['trial']['cad']/100:.2f}; "
          f"linked learners floored: {linked}")


TEMPLATE = r"""<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>رزرو بهترین اساتید زبان ایران از خارج از کشور — آمادگی سلپیپ، آیلتس و PTE | Muse English</title>
<meta name="description" content="فارسی‌زبان خارج از ایرانی؟ بهترین اساتید ایرانی را با بهترین قیمت رزرو کن: آمادگی سلپیپ، آیلتس و پی‌تی‌ای، مکالمه‌ی روزانه و پارتنر زبان. کلاس خصوصی آنلاین از %%MIN_SINGLE_CAD%% دلار کانادا، جلسه‌ی آشنایی فقط %%TRIAL_CAD%% دلار کانادا. لغو رایگان تا ۴۸ ساعت قبل، پرداخت با کارت.">
<meta name="theme-color" content="#14244B">
<link rel="canonical" href="https://museenglishapp.com/book-teachers/">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="apple-touch-icon" href="/icons/icon-192.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Muse English">
<meta property="og:title" content="بهترین اساتید ایرانی، با بهترین قیمت — برای فارسی‌زبان‌های خارج از ایران">
<meta property="og:description" content="آمادگی سلپیپ، آیلتس و PTE، مکالمه‌ی روزانه و پارتنر زبان با اساتید منتخب ایران: کلاس خصوصی آنلاین از %%MIN_SINGLE_CAD%% دلار کانادا، جلسه‌ی آشنایی %%TRIAL_CAD%% دلار. لغو رایگان تا ۴۸ ساعت قبل.">
<meta property="og:url" content="https://museenglishapp.com/book-teachers/">
<meta property="og:image" content="https://museenglishapp.com/book-teachers/assets/hero.webp">
<meta property="og:locale" content="fa_IR">
<link rel="stylesheet" href="book-teachers.css?v=2">
<script type="application/ld+json">%%FAQ_LD%%</script>
</head>
<body>
<header class="header"><div class="shell header-inner">
<a class="brand" href="/" dir="ltr"><img src="/icons/icon-192.png" alt="" aria-hidden="true"><span>Muse English</span></a>
<nav class="header-nav">
<a class="button ghost" href="/install">نصب اپ</a>
<a class="button primary" href="/book/">رزرو کلاس</a>
</nav>
</div></header>

<main>
<section class="hero">
<div class="shell">
<p class="hero-eyebrow">🌍 برای فارسی‌زبان‌های خارج از ایران</p>
<h1>فارسی‌زبان خارج از ایرانی؟<br>بهترین اساتید ایرانی رو با بهترین قیمت رزرو کن</h1>
<p class="hero-sub">برای امتحان‌ها — سلپیپ، آیلتس، پی‌تی‌ای — برای مکالمه‌ی روزانه، یا به‌عنوان پارتنر زبان: کلاس خصوصی آنلاین با اساتید منتخب ایران، با قیمتی که توی کشور محل زندگی‌ت پیدا نمی‌کنی. به وقت محلی خودت، پرداخت با کارت.</p>
<p class="hero-contrast">کلاس خصوصی زبان در کانادا و آمریکا معمولاً ساعتی <b>۵۰ تا ۸۰ دلار</b> است؛ این‌جا از <b>%%MIN_SINGLE_CAD%% دلار کانادا</b> شروع می‌شود — و جلسه‌ی آشنایی فقط <b>%%TRIAL_CAD%% دلار کانادا</b>ست.</p>
<div class="hero-ctas">
<a class="button primary big" href="/book/">رزرو کلاس</a>
<a class="button big" href="#teachers">دیدن استادها</a>
</div>
<div class="chips" aria-label="هدف‌های یادگیری">
<a class="chip" href="#goal-celpip">آمادگی سلپیپ</a>
<a class="chip" href="#goal-ielts">آمادگی آیلتس</a>
<a class="chip" href="#goal-pte">آمادگی PTE</a>
<a class="chip" href="#goal-conversation">مکالمه‌ی روزانه</a>
<a class="chip" href="#goal-partner">پارتنر زبان</a>
</div>
<img class="hero-img" src="assets/hero.webp" alt="کلاس آنلاین زبان؛ استاد ایرانی در تهران و زبان‌آموز در تورنتو در یک تماس ویدیویی" width="1280" height="720" fetchpriority="high">
</div>
</section>

<section class="shell trust" aria-label="اعتماد و آمار">
%%TRUST_LINKED%%
<div class="trust-item"><b>%%TRIAL_CAD%% دلار کانادا</b><span>جلسه‌ی آشنایی (%%TRIAL_IRR%% تومان)</span></div>
<div class="trust-item"><b>۴۸ ساعت</b><span>لغو رایگان تا قبل از کلاس</span></div>
</section>

<section class="shell section" id="goals">
<p class="sec-kicker">مسیرت را انتخاب کن</p>
<h2 class="sec-title">هدفت چیه؟</h2>
<p class="sec-sub">هر هدفی که داری — امتحان، مهاجرت، کار یا حرف‌زدن روزمره — یه استاد ایرانی کنارت هست که مسیرش را بلد است.</p>
<div class="goal-grid">
%%GOAL_CARDS%%
</div>
<p class="note center">در همه‌ی این مسیرها استاد برای <b>آمادگی و تمرین</b> کنارت است — با برنامه‌ی واقعی و قدم‌به‌قدم، نه وعده‌ی نمره.</p>
</section>

<section class="shell section">
<p class="sec-kicker">فقط کلاس نیست</p>
<h2 class="sec-title">استاد برات چیکار می‌کنه؟</h2>
<img class="wide-img" src="assets/why.webp" alt="چت با استاد در اپ، تکلیف و چک‌لیست انجام‌شده و استاد در تماس ویدیویی" loading="lazy" width="1280" height="720">
<div class="why-grid">
<div class="why-card"><div class="why-ico">💬</div><h3>چت واقعی با استاد</h3><p>سؤالت رو از یه آدم واقعی بپرس، نه ربات. جواب رو خود استاد می‌ده.</p></div>
<div class="why-card"><div class="why-ico">📝</div><h3>تکلیف و بازخورد منظم</h3><p>استاد بر اساس سطحت تکلیف می‌فرسته و جواب‌هات رو چک می‌کنه؛ تنها نمی‌مونی وسط راه.</p></div>
<div class="why-card"><div class="why-ico">🧭</div><h3>برنامه‌ی مخصوص خودت</h3><p>مسیر یادگیریت با نظر استاد جلو می‌ره، نه یه برنامه‌ی یکسان برای همه.</p></div>
<div class="why-card"><div class="why-ico">🎥</div><h3>کلاس خصوصی و نیمه‌خصوصی</h3><p>آنلاین با گوگل میت؛ ضبط جلسه و متن پیاده‌سازی‌شده داخل اپ می‌مونه.</p></div>
</div>
</section>

<section class="shell section">
<p class="sec-kicker">تفاوت را ببین</p>
<h2 class="sec-title">اپ تنها، یا اپ + استاد؟</h2>
<div class="cmp-wrap">
<table class="cmp">
<thead><tr><th scope="col"><span class="sr-only">امکان</span></th><th scope="col">اپ تنها</th><th scope="col" class="cmp-hot">اپ + استاد</th></tr></thead>
<tbody>
<tr><th scope="row">تمرین روزانه‌ی زبان</th><td><span class="yes" aria-label="دارد">✓</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
<tr><th scope="row">پرسیدن سؤال از یه آدم واقعی</th><td><span class="no" aria-label="ندارد">✗</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
<tr><th scope="row">تکلیف و تصحیح</th><td><span class="no" aria-label="ندارد">✗</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
<tr><th scope="row">پیگیری و انگیزه</th><td><span class="no" aria-label="ندارد">✗</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
<tr><th scope="row">کلاس زنده با استاد</th><td><span class="no" aria-label="ندارد">✗</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
</tbody>
</table>
</div>
<p class="cmp-line">اپ تمرین رو می‌ده؛ <b>استاد مطمئن می‌شه ولش نمی‌کنی.</b></p>
</section>

<section class="shell section">
<p class="sec-kicker">شروع ساده است</p>
<h2 class="sec-title">در ۳ قدم شروع کن</h2>
<div class="steps">
<div class="step-card"><span class="step-n">۱</span><h3>استادت رو انتخاب کن</h3><p>از همین صفحه یا داخل اپ؛ کارت هر استاد رو ببین و اونی رو بردار که به هدفت می‌خوره.</p></div>
<div class="step-card"><span class="step-n">۲</span><h3>توی اپ بهش وصل شو</h3><p>چت و تکلیف از همون‌جا شروع می‌شه — وصل‌شدن رایگانه و چند دقیقه بیشتر طول نمی‌کشه.</p></div>
<div class="step-card"><span class="step-n">۳</span><h3>هر وقت آماده بودی، کلاس رزرو کن</h3><p>با یه جلسه‌ی آشنایی ارزان شروع کن؛ سطحت سنجیده می‌شه و بعد با خیال راحت تصمیم بگیر.</p></div>
</div>
</section>

<section class="shell section">
<p class="sec-kicker">بدون هزینه‌ی پنهان</p>
<h2 class="sec-title">قیمت‌ها — شفاف، به دلار کانادا</h2>
<div class="pr-box">
%%PRICE_ROWS%%
</div>
<p class="note">قیمت دقیق هر معلم روی کارت خودش نوشته شده است. اگر شماره موبایلت ایرانی باشد، قیمت‌ها به تومان حساب می‌شوند — دقیقاً مثل داخل اپ.</p>
</section>

<section class="shell section" id="teachers">
<p class="sec-kicker">اساتید منتخب ایران</p>
<h2 class="sec-title">معلم‌ها</h2>
<p class="sec-sub">هر معلمی را که پسندیدی، از روی کارتش رزرو کن — رزرو و پرداخت همین‌جا در سایت انجام می‌شود، بدون نیاز به نصب اپ.</p>
<div class="tc-grid">
%%CARDS%%
</div>
<p class="note center">استادت رو توی اپ هم می‌تونی انتخاب کنی — رایگان وصل می‌شی، فقط کلاس پولی است.</p>
</section>

<section class="shell section faq">
<p class="sec-kicker">قبل از رزرو</p>
<h2 class="sec-title">سؤالات پرتکرار</h2>
%%FAQ%%
<p class="note">سؤال دیگری داری؟ از بخش پشتیبانی داخل <a href="/install">اپ Muse English</a> بپرس؛ فارسی جواب می‌دهیم.</p>
</section>

<section class="cta-band">
<div class="shell">
<img class="cta-img" src="assets/cta.webp" alt="زبان‌آموز خوشحال در کلاس آنلاین با استاد ایرانی؛ از تهران تا تورنتو" loading="lazy" width="1600" height="686">
<h2>از امروز با استاد شروع کن</h2>
<p>جلسه‌ی آشنایی فقط %%TRIAL_CAD%% دلار کانادا (%%TRIAL_IRR%% تومان) — با معلم آشنا شو، سطحت را بشناس و بعد تصمیم بگیر.</p>
<div class="hero-ctas">
<a class="button primary big" href="/book/">رزرو کلاس</a>
<a class="button big" href="/install">نصب اپ</a>
</div>
</div>
</section>
</main>

<footer class="footer"><span dir="ltr">Muse English</span> · ساخته‌شده در کانادا</footer>
</body>
</html>
"""

if __name__ == "__main__":
    main()
