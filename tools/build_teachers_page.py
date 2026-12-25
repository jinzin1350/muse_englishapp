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

Imagery (2026-12-25, Alireza): no illustrations. The hero is a coded preview
of the booking screen and "what the teacher does" a sample chat. If photos
are added they must be real photos, no hijab, no cartoons.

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
    ("من خارج از ایرانم؛ چطور پرداخت می‌کنم؟",
     "با کارت بانکی بین‌المللی، امن و آنلاین. قیمت‌ها به دلار کاناداست و همان‌جا پرداخت می‌کنی."),
    ("ساعت کلاس‌ها به وقت کجاست؟",
     "همه‌ی ساعت‌ها رو به وقت محلی خودت می‌بینی؛ لازم نیست چیزی رو تبدیل کنی."),
    ("برای امتحانم (سلپیپ، آیلتس یا PTE) آماده می‌شم؛ استاد چطور کمک می‌کنه؟",
     "برنامه بر اساس آزمون و تاریخ امتحانت چیده می‌شه و تمرین‌ها روی قالب همون آزمون می‌چرخه. ما استاد قوی و تمرین جدی می‌دیم؛ نمره رو هیچ‌کس نمی‌تونه تضمین کنه و به تلاش خودت هم بستگی داره."),
    ("جلسه‌ی آشنایی چیه؟",
     "یه جلسه‌ی کوتاه و ارزان برای اینکه استاد رو ببینی، سطح و هدفت سنجیده بشه و بدون هیچ تعهدی تصمیم بگیری ادامه بدی یا نه."),
    ("اگه نتونم توی کلاس حاضر بشم چی؟",
     "تا ۴۸ ساعت قبل از کلاس، لغو یا جابه‌جاییش رایگانه."),
    ("کلاس کجا برگزار می‌شه؟",
     "آنلاین با گوگل میت. لینک قبل از کلاس برات میاد و ضبط و متن جلسه بعدش داخل اپ هست."),
    ("برای رزرو باید اپ رو نصب کنم؟",
     "نه — همین‌جا رزرو و پرداخت می‌کنی. اپ برای چت با استاد، تکلیف‌ها و دیدن ضبط کلاس‌هاست؛ نصبش رایگانه."),
    ("سطحم پایینه؛ استاد فارسی هم حرف می‌زنه؟",
     "بله، همه‌ی استادها فارسی‌زبان‌ان و هر جا لازم باشه به فارسی توضیح می‌دن."),
    ("کلاس گروهی هم هست؟",
     "بله — کلاس نیمه‌خصوصی ۲ تا ۴ نفره داخل اپ هست و به‌ازای هر نفر ارزان‌تر درمیاد."),
]

GOALS = [
    ("goal-celpip", "assets/goal-celpip.webp", "آمادگی سلپیپ (CELPIP)",
     "برای مهاجرت و شهروندی کانادا. تمرین اسپیکینگ و ساختار آزمون، قدم‌به‌قدم با استاد.",
     "آشنایی با ساختار آزمون سلپیپ و تمرین اسپیکینگ با معلم ایرانی"),
    ("goal-ielts", "assets/goal-ielts.webp", "آمادگی آیلتس (IELTS)",
     "اسپیکینگ و آمادگی کلی آزمون، با برنامه‌ای که بر اساس سطح و تاریخ امتحانت چیده می‌شه.",
     "آمادگی آزمون آیلتس با معلم ایرانی — مطالعه، کتاب و حباب‌های گفت‌وگو"),
    ("goal-pte", "assets/goal-pte.webp", "آمادگی پی‌تی‌ای (PTE)",
     "برای مهاجرت و تحصیل. تمرین بخش‌به‌بخش آزمون با استادی که قالب سؤال‌ها رو می‌شناسه.",
     "تمرین آزمون کامپیوتری PTE با هدست و میکروفون، نمایی از سیدنی"),
    ("goal-conversation", "assets/goal-conversation.webp", "مکالمه‌ی روزانه",
     "که توی زندگی و کارت توی کشور جدید، راحت و روان حرف بزنی — بدون ترس و مکث.",
     "مکالمه‌ی روزمره در کافه‌ای در تورنتو با دوستان جدید"),
    ("goal-partner", "assets/goal-partner.webp", "پارتنر زبان",
     "یه همراه ثابت برای تمرین منظم؛ غلط‌هات رو می‌گیره و نمی‌ذاره تمرین از برنامه‌ت بیفته.",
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
            stats_html = (f'<div class="tc-stats">{bk.fa_num(stats["students"])} زبان‌آموز · '
                          f'{bk.fa_num(stats["satisfaction"])}٪ رضایت</div>')
        p = t["prices"]
        cards.append(
            f'<article class="tc-card" data-ref="{html.escape(t["ref_code"], quote=True)}">'
            f'<div class="tc-card-head">{photo}'
            f'<div class="tc-card-id"><h3>{html.escape(t["display_name"])}</h3>'
            f'{stars_html(t["stars"])}'
            + (f'<div class="tc-spec">{html.escape(t["specialty"])}</div>' if t["specialty"] else "")
            + (f'<div class="tc-exp">{bk.fa_num(t["experience_years"])} سال سابقه تدریس</div>' if t["experience_years"] else "")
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
            + '<a class="tc-book-btn" href="/book/">رزرو کلاس</a>'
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
            f''
            f'<div class="goal-body"><h3>{title}</h3><p>{desc}</p>'
            f'<a class="goal-btn" href="/book/">رزرو کلاس</a></div></article>')

    if linked:
        trust_linked = (f'<div class="trust-item"><b>بیش از {bk.fa_num(linked)}</b>'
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
<title>رزرو بهترین استادهای زبان ایران — برای فارسی‌زبان‌های خارج از ایران | Muse English</title>
<meta name="description" content="فارسی‌زبانِ خارج از ایران؟ بهترین استادهای ایران رو با بهترین قیمت رزرو کن: آمادگی سلپیپ، آیلتس و PTE، مکالمه‌ی روزانه و پارتنر زبان. کلاس خصوصی آنلاین از %%MIN_SINGLE_CAD%% دلار کانادا، جلسه‌ی آشنایی فقط %%TRIAL_CAD%% دلار کانادا. لغو رایگان تا ۴۸ ساعت قبل از کلاس.">
<meta name="theme-color" content="#14244B">
<link rel="canonical" href="https://museenglishapp.com/book-teachers/">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="apple-touch-icon" href="/icons/icon-192.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Muse English">
<meta property="og:title" content="بهترین استادهای ایران، با بهترین قیمت — برای فارسی‌زبان‌های خارج از ایران">
<meta property="og:description" content="آمادگی سلپیپ، آیلتس و PTE، مکالمه‌ی روزانه و پارتنر زبان با استادهای منتخب ایران: کلاس خصوصی آنلاین از %%MIN_SINGLE_CAD%% دلار کانادا، جلسه‌ی آشنایی فقط %%TRIAL_CAD%% دلار کانادا. لغو رایگان تا ۴۸ ساعت قبل از کلاس.">
<meta property="og:url" content="https://museenglishapp.com/book-teachers/">
<meta property="og:image" content="https://museenglishapp.com/media/landing/mascot-cta.webp">
<meta property="og:locale" content="fa_IR">
<link rel="stylesheet" href="book-teachers.css?v=4">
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
<div class="shell hero-grid">
<div class="hero-text">
<p class="hero-eyebrow">برای فارسی‌زبان‌های خارج از ایران</p>
<h1>فارسی‌زبانِ خارج از ایران؟<br>بهترین استادهای ایران رو با بهترین قیمت رزرو کن</h1>
<p class="hero-sub">کلاس خصوصی آنلاین برای آمادگی سلپیپ، آیلتس و PTE، برای مکالمه‌ی روزانه یا به‌عنوان پارتنر زبان — استادت رو خودت انتخاب می‌کنی، به وقت محلی خودت کلاس می‌ذاری، و کسری از قیمت استادهای خارج رو می‌دی.</p>
<div class="hero-ctas">
<a class="button primary big" href="/book/">رزرو کلاس</a>
<a class="button big" href="#teachers">دیدن استادها</a>
</div>
</div>
<div class="pv" role="img" aria-label="نمونه‌ی صفحه‌ی رزرو: انتخاب ساعت کلاس با استاد به وقت تورنتو"><div aria-hidden="true">
<div class="pv-head"><img src="https://museenglishapp.com/sb/storage/v1/object/public/teacher-photos/f5048827-5181-4415-8144-b02e093e12c8/photo.jpeg" alt="" width="56" height="56"><div><b dir="ltr">Mehrad</b><span>کلاس خصوصی، ۵۰ دقیقه</span></div></div>
<div class="pv-days"><span>شنبه</span><span class="on">یکشنبه</span><span>دوشنبه</span><span>سه‌شنبه</span></div>
<div class="pv-slots"><span>۱۰:۰۰</span><span>۱۱:۰۰</span><span class="on">۱۸:۰۰</span><span>۱۹:۰۰</span><span>۲۰:۰۰</span><span>۲۱:۰۰</span></div>
<div class="pv-foot"><span>یکشنبه، ساعت ۱۸:۰۰</span><span class="pv-tz">به وقت تورنتو</span></div>
</div></div>
</div>
</section>

<section class="shell trust" aria-label="اعتماد و آمار">
%%TRUST_LINKED%%
<div class="trust-item"><b>فقط %%TRIAL_CAD%% دلار کانادا</b><span>جلسه‌ی آشنایی</span></div>
<div class="trust-item"><b>لغو رایگان</b><span>تا ۴۸ ساعت قبل از کلاس</span></div>
</section>

<section class="shell section" id="goals">
<h2 class="sec-title">هدفت چیه؟</h2>
<div class="goal-grid">
%%GOAL_CARDS%%
</div>
</section>

<section class="shell section">
<h2 class="sec-title">چرا استاد ایرانی؟</h2>
<div class="why-grid">
<div class="why-card"><h3>استادهای منتخب</h3><p>هر استاد قبل از اینکه اینجا بیاد بررسی و تأیید شده. ستاره و سابقه‌ش روی کارتش هست و خودت انتخاب می‌کنی.</p></div>
<div class="why-card"><h3>بهترین قیمت</h3><p>استادها توی ایران‌ان؛ برای همین همون کیفیت رو با کسری از قیمت استادهای کانادا و اروپا می‌گیری. کلاس خصوصی اون‌ور از ۵۰ تا ۸۰ دلار شروع می‌شه؛ اینجا از %%MIN_SINGLE_CAD%% دلار کانادا.</p></div>
<div class="why-card"><h3>هم‌زبان توئه</h3><p>هر جا گیر کردی، به فارسی برات توضیح می‌ده. برای رد شدن از غلط‌های ریشه‌ای، این از هر روشی سریع‌تره.</p></div>
<div class="why-card"><h3>به وقت خودت</h3><p>ساعت کلاس‌ها رو به وقت محلی خودت می‌بینی و رزرو می‌کنی — تورنتو، لندن یا سیدنی، فرقی نمی‌کنه.</p></div>
</div>
</section>

<section class="shell section">
<h2 class="sec-title">استاد برات چیکار می‌کنه؟</h2>
<div class="help-grid">
<div class="ch" role="img" aria-label="نمونه‌ی چت زبان‌آموز با استاد"><div aria-hidden="true">
<p class="ch-me">فرق <bdi>say</bdi> و <bdi>tell</bdi> رو قاطی می‌کنم</p>
<p class="ch-t">بعد از <bdi>tell</bdi> همیشه می‌گی به کی<span class="ch-ex" dir="ltr">She <b>told me</b> the news.</span><span class="ch-ex" dir="ltr">She <b>said</b> she was tired.</span></p>
<p class="ch-t">دو تا جمله با هر کدوم بنویس و بفرست</p>
</div></div>
<div class="why-grid">
<div class="why-card"><h3>چت واقعی با استاد</h3><p>سؤالت رو از یه آدم واقعی می‌پرسی، نه ربات. جواب رو خود استاد می‌ده.</p></div>
<div class="why-card"><h3>تکلیف و بازخورد</h3><p>بر اساس سطحت تکلیف می‌فرسته و جواب‌هات رو چک می‌کنه؛ وسط راه تنها نمی‌مونی.</p></div>
<div class="why-card"><h3>برنامه‌ی مخصوص تو</h3><p>مسیر یادگیریت با نظر استاد جلو می‌ره — برای هدفت: امتحان، مکالمه، یا هر دو.</p></div>
<div class="why-card"><h3>کلاس زنده</h3><p>خصوصی یا نیمه‌خصوصی (۲ تا ۴ نفره)، با گوگل میت؛ ضبط و متن جلسه داخل اپ می‌مونه.</p></div>
</div>
</div>
</section>

<section class="shell section">
<h2 class="sec-title">اپ تنها، یا اپ + استاد؟</h2>
<div class="cmp-wrap">
<table class="cmp">
<thead><tr><th scope="col"><span class="sr-only">امکان</span></th><th scope="col">اپ تنها</th><th scope="col" class="cmp-hot">اپ + استاد</th></tr></thead>
<tbody>
<tr><th scope="row">درس و تمرین روزانه</th><td><span class="yes" aria-label="دارد">✓</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
<tr><th scope="row">سؤال پرسیدن از آدم واقعی</th><td><span class="no" aria-label="ندارد">✗</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
<tr><th scope="row">تکلیف و تصحیح</th><td><span class="no" aria-label="ندارد">✗</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
<tr><th scope="row">پیگیری و انگیزه</th><td><span class="no" aria-label="ندارد">✗</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
<tr><th scope="row">کلاس زنده</th><td><span class="no" aria-label="ندارد">✗</span></td><td class="cmp-hot"><span class="yes" aria-label="دارد">✓</span></td></tr>
</tbody>
</table>
</div>
<p class="cmp-line">اپ تمرین رو می‌ده؛ <b>استاد مطمئن می‌شه ولش نمی‌کنی.</b></p>
</section>

<section class="shell section">
<h2 class="sec-title">در ۳ قدم شروع کن</h2>
<div class="steps">
<div class="step-card"><span class="step-n">۱</span><h3>استادت رو انتخاب کن</h3><p>از لیست پایین؛ ستاره، سابقه و قیمت هر استاد رو ببین.</p></div>
<div class="step-card"><span class="step-n">۲</span><h3>ساعتت رو بردار</h3><p>به وقت محلی خودت. برای شروع، جلسه‌ی آشنایی فقط %%TRIAL_CAD%% دلار کاناداست.</p></div>
<div class="step-card"><span class="step-n">۳</span><h3>پرداخت کن و شروع کن</h3><p>با کارت پرداخت می‌کنی و لینک کلاست آماده‌ست.</p></div>
</div>
</section>

<section class="shell section">
<h2 class="sec-title">قیمت شفاف، بدون سورپرایز</h2>
<div class="pr-box">
%%PRICE_ROWS%%
</div>
<p class="note">کلاس نیمه‌خصوصی: ارزان‌تر به‌ازای هر نفر · لغو رایگان تا ۴۸ ساعت قبل از کلاس</p>
</section>

<section class="shell section" id="teachers">
<h2 class="sec-title">استادهات رو ببین</h2>
<p class="sec-sub">رزرو هر استاد از همین‌جا؛ کلاس‌ها با همین استاد برگزار می‌شه.</p>
<div class="tc-grid">
%%CARDS%%
</div>
</section>

<section class="shell section faq">
<h2 class="sec-title">سؤال‌های رایج</h2>
%%FAQ%%
</section>

<section class="cta-band">
<div class="shell">
<h2>استادت منتظرته</h2>
<p>جلسه‌ی آشنایی رو با %%TRIAL_CAD%% دلار کانادا رزرو کن؛ بدون تعهد، فقط امتحانش کن.</p>
<div class="hero-ctas">
<a class="button primary big" href="/book/">رزرو کلاس</a>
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
