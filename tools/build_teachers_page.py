#!/usr/bin/env python3
"""Generate book-teachers/index.html — the diaspora campaign landing page
(2026-12-24, Alireza's order).

Audience: Persian speakers OUTSIDE Iran. Pitch: vetted Iran-based
teachers, exceptional quality, CAD prices a fraction of local tutoring
abroad. The page is marketing only — every CTA goes to /book/, where
the real booking system lives.

Teacher list + prices are baked in from LIVE Supabase data with the
exact same rules as tools/build_book_page.py (imported, not copied):
seller gate (founding + tier<=2 + funnel teachers while
FAKE_TEACHERS_PUBLIC), per-field price resolution, /sb photo proxy,
Mehrad pinned first. Prices on this page are CAD-first (diaspora);
Toman is secondary. "From" prices = the minimum across the public
teachers, computed at generation time — never hardcoded.

Usage: python3 tools/build_teachers_page.py   (writes book-teachers/index.html)
Reads the service key from ~/.config/supabase/service_role_key.
"""
import json, os, sys, html

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_book_page as bk

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def stars_html(n):
    if not n or n < 1:
        return ""
    n = min(3, int(round(n)))
    return '<span class="tc-stars" aria-hidden="true">' + "★" * n + "☆" * (3 - n) + "</span>"


def cad(cents):
    return '<span dir="ltr">CA$' + bk.fa_cad(cents) + "</span>"


FAQ = [
    ("ساعت کلاس‌ها به وقت کجاست؟",
     "ساعت‌های خالی موقع رزرو به وقت محلی خودت نمایش داده می‌شن — هر جای دنیا که باشی، همان ساعتی را انتخاب می‌کنی که روی تقویم خودت می‌بینی و معلم سر همان ساعت حاضر می‌شود."),
    ("از خارج از ایران چطور پرداخت کنم؟",
     "با کارت بانکی (ویزا یا مسترکارت) از درگاه امن Stripe و به دلار کانادا. اگر شماره موبایلت ایرانی باشد، پرداخت تومانی هم ممکن است."),
    ("اگر نتوانم در کلاس حاضر شوم چه می‌شود؟",
     "تا ۴۸ ساعت قبل از شروع کلاس، لغو یا جابه‌جایی رایگان است؛ کافی است از بخش «کلاس‌های من» در اپ انجامش بدهی."),
    ("جلسه‌ی آشنایی چیست؟",
     "یک جلسه‌ی کوتاه ۱۵ دقیقه‌ای با قیمت خیلی کم است: با معلم آشنا می‌شوی، سطحت سنجیده می‌شود و مسیر یادگیری مناسب خودت را پیشنهاد می‌دهد. بهترین راه برای شروع بدون ریسک."),
    ("چه سطح‌هایی پوشش داده می‌شوند؟",
     "از مبتدی کامل (A1) تا پیشرفته (C2) — مکالمه‌ی روزمره و زندگی در کشور جدید، زبان برای کار، یا تمرین تخصصی‌تر. تخصص هر معلم روی کارت خودش نوشته شده است."),
    ("برای بچه‌ها هم کلاس هست؟",
     "کلاس‌ها خصوصی و تک‌نفره‌اند و معلم برنامه را با زبان‌آموز هماهنگ می‌کند. برای بچه‌ها پیشنهاد می‌کنیم اول جلسه‌ی آشنایی را بگیرید تا معلم تناسب و سطح را بررسی کند و بهترین مسیر را پیشنهاد بدهد."),
    ("کلاس کجا برگزار می‌شود؟ ضبط هم می‌شود؟",
     "آنلاین، با گوگل میت. لینک جلسه قبل از شروع در اپ Muse English، بخش «کلاس‌های من» می‌آید و جلسه ضبط می‌شود تا بعداً بتوانی مرورش کنی."),
    ("لازم است اپ را نصب کنم؟",
     "نه. رزرو و پرداخت همین‌جا در سایت کامل انجام می‌شود. اپ برای مدیریت رزروها، دیدن لینک جلسه و تمرین روزانه است؛ نصبش را پیشنهاد می‌کنیم ولی اجباری نیست."),
    ("کلاس گروهی ارزان‌تر هم هست؟",
     "بله؛ کلاس‌های نیمه‌خصوصی ۲ تا ۴ نفره در اپ Muse English برگزار می‌شود و هزینه‌اش برای هر نفر کمتر است."),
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
          f"min single CA${mins['single']['cad']/100:.2f}, trial CA${mins['trial']['cad']/100:.2f}")


TEMPLATE = r"""<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>کلاس خصوصی زبان انگلیسی با معلم‌های ایران — رزرو آنلاین از خارج از کشور | Muse English</title>
<meta name="description" content="بهترین معلم‌های زبان ایران را از هر جای دنیا رزرو کنید: کلاس خصوصی آنلاین از %%MIN_SINGLE_CAD%% دلار کانادا، جلسه‌ی آشنایی فقط %%TRIAL_CAD%% دلار کانادا. معلم‌های منتخب و تأییدشده، لغو رایگان تا ۴۸ ساعت قبل، پرداخت با کارت بانکی.">
<meta name="theme-color" content="#14244B">
<link rel="canonical" href="https://museenglishapp.com/book-teachers/">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="apple-touch-icon" href="/icons/icon-192.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Muse English">
<meta property="og:title" content="کلاس خصوصی زبان با معلم‌های ایران — کیفیت استثنایی، قیمت باورنکردنی">
<meta property="og:description" content="از کانادا، آمریکا یا اروپا با معلم‌های منتخب ایران کلاس خصوصی آنلاین بگیر: از %%MIN_SINGLE_CAD%% دلار کانادا، جلسه‌ی آشنایی %%TRIAL_CAD%% دلار. لغو رایگان تا ۴۸ ساعت قبل.">
<meta property="og:url" content="https://museenglishapp.com/book-teachers/">
<meta property="og:image" content="https://museenglishapp.com/book-teachers/assets/hero.webp">
<meta property="og:locale" content="fa_IR">
<link rel="stylesheet" href="book-teachers.css?v=1">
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
<h1>بهترین معلم‌های زبان ایران،<br>با قیمتی باورنکردنی</h1>
<p class="hero-sub">از هر جای دنیا — کانادا، آمریکا یا اروپا — با معلم‌های منتخب و تأییدشده‌ی ایران کلاس خصوصی آنلاین بگیر؛ همان کیفیت استثنایی، کسری از هزینه‌ی معلم‌های محلی.</p>
<p class="hero-contrast">کلاس خصوصی زبان در کانادا و آمریکا معمولاً ساعتی <b>۵۰ تا ۸۰ دلار</b> است؛ این‌جا از <b>%%MIN_SINGLE_CAD%% دلار کانادا</b> شروع می‌شود — و جلسه‌ی آشنایی فقط <b>%%TRIAL_CAD%% دلار کانادا</b>ست.</p>
<div class="hero-ctas">
<a class="button primary big" href="/book/">رزرو کلاس</a>
<a class="button big" href="#teachers">دیدن معلم‌ها</a>
</div>
<div class="perks"><span>🎓 معلم‌های منتخب و تأییدشده</span><span>⭐ امتیاز شفاف هر معلم</span><span>↩️ لغو رایگان تا ۴۸ ساعت قبل</span><span>💳 پرداخت امن با کارت بانکی</span></div>
<img class="hero-img" src="assets/hero.webp" alt="کلاس آنلاین زبان با معلم ایرانی و زبان‌آموزی در خارج از کشور" width="2048" height="1152">
</div>
</section>

<section class="shell why">
<h2 class="sec-title">چرا معلم‌های ایران؟</h2>
<div class="why-grid">
<div class="why-card"><div class="why-ico">🎓</div><h3>کیفیتِ انتخاب‌شده</h3><p>هر معلم قبل از ورود به این لیست بررسی و تأیید شده است. سابقه، تخصص و امتیاز هر معلم روی کارت خودش شفاف دیده می‌شود تا با خیال راحت انتخاب کنی.</p></div>
<div class="why-card"><div class="why-ico">💰</div><h3>قیمت منصفانه، بدون واسطه</h3><p>معلم‌ها در ایران زندگی و تدریس می‌کنند؛ برای همین با کیفیتی هم‌سطح کلاس‌های محلی کشور خودت، هزینه‌ات چند برابر کمتر می‌شود.</p></div>
<div class="why-card"><div class="why-ico">🕒</div><h3>از هر جا، به وقت خودت</h3><p>کلاس‌ها آنلاین‌اند و ساعت‌های خالی را به وقت محلی خودت می‌بینی و انتخاب می‌کنی — صبح تورنتو یا شب برلین، هر وقت که به برنامه‌ات بخورد.</p></div>
<div class="why-card"><div class="why-ico">💬</div><h3>فارسی‌زبان و همراه</h3><p>معلم‌ها فارسی‌زبان‌اند؛ هر جا نکته‌ای سخت شد، می‌توانی فارسی بپرسی. پشتیبانی هم فارسی است و کنارت هستیم.</p></div>
</div>
</section>

<section class="shell how">
<h2 class="sec-title">رزرو در ۳ قدم</h2>
<div class="steps">
<div class="step-card"><span class="step-n">۱</span><h3>معلمت را انتخاب کن</h3><p>کارت هر معلم را ببین: عکس، تخصص، سابقه، امتیاز و قیمت شفاف. اگر مطمئن نیستی، با جلسه‌ی آشنایی ارزان شروع کن.</p></div>
<div class="step-card"><span class="step-n">۲</span><h3>ساعت را انتخاب کن</h3><p>ساعت‌های خالی به وقت محلی خودت نمایش داده می‌شوند؛ همان را که به برنامه‌ات می‌خورد بردار.</p></div>
<div class="step-card"><span class="step-n">۳</span><h3>پرداخت کن و شروع کن</h3><p>با کارت بانکی و دلار کانادا پرداخت می‌کنی. لینک جلسه (گوگل میت) قبل از کلاس می‌آید و جلسه ضبط می‌شود تا بعداً مرورش کنی.</p></div>
</div>
</section>

<section class="shell prices">
<h2 class="sec-title">قیمت‌ها — شفاف، به دلار کانادا</h2>
<div class="pr-box">
%%PRICE_ROWS%%
</div>
<p class="note">قیمت دقیق هر معلم روی کارت خودش نوشته شده است. اگر شماره موبایلت ایرانی باشد، قیمت‌ها به تومان حساب می‌شوند — دقیقاً مثل داخل اپ.</p>
</section>

<section class="shell" id="teachers">
<h2 class="sec-title">معلم‌ها</h2>
<p class="sec-sub">هر معلمی را که پسندیدی، از روی کارتش رزرو کن — رزرو و پرداخت همین‌جا در سایت انجام می‌شود، بدون نیاز به نصب اپ.</p>
<div class="tc-grid">
%%CARDS%%
</div>
</section>

<section class="shell faq">
<h2 class="sec-title">سؤالات پرتکرار</h2>
%%FAQ%%
<p class="note">سؤال دیگری داری؟ از بخش پشتیبانی داخل <a href="/install">اپ Muse English</a> بپرس؛ فارسی جواب می‌دهیم.</p>
</section>

<section class="cta-band">
<div class="shell">
<h2>همین امروز با یک جلسه‌ی آشنایی شروع کن</h2>
<p>فقط %%TRIAL_CAD%% دلار کانادا (%%TRIAL_IRR%% تومان) — با معلم آشنا شو، سطحت را بشناس و بعد تصمیم بگیر.</p>
<a class="button primary big" href="/book/">رزرو جلسه‌ی آشنایی</a>
</div>
</section>
</main>

<footer class="footer"><span dir="ltr">Muse English</span> · ساخته‌شده در کانادا</footer>
</body>
</html>
"""

if __name__ == "__main__":
    main()
