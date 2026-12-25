#!/usr/bin/env python3
"""Builds /book-teachers/index.html: the teacher-booking landing for Persian speakers outside Iran.

Rewritten from scratch 2026-12-24 (Alireza: "rewrite the whole page yourself").
Run from the repo root:  python3 seo/book-teachers/build.py
Edit the text here, not in the HTML. Styles: book-teachers/book-teachers.css.

Facts used on the page (checked in the database on 2026-12-24):
- Teachers: only the two real, bookable teachers (own photo, availability, bookings): Mehrad and
  Hamid Mollazadeh. Experience years from `teachers`; learner count and satisfaction are the
  launch numbers Alireza set (TCH_STATS in src/app/28-teachers.js and book/book.js).
- Prices from `class_pricing_teacher` (CAD cents / toman). The script at the bottom of the page
  refreshes them live from the same table, so a price change in the portal shows up here too.
- Trial 15 min (book/book.js), private class 50 min, free cancel/reschedule up to 48 h before
  (src/app/28-teachers.js), payment: card via Stripe in CAD, toman for Iranian phone numbers.
- "+600 learners connected to our teachers": profiles.referred_by (629 on 2026-12-24).
- Group (semi-private) classes: live in the app (src/app/27f-group-classes.js).
"""
import html, json, os

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(REPO, "book-teachers", "index.html")
SITE = "https://museenglishapp.com"
URL = SITE + "/book-teachers/"
BOOK = "/book/"

FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
def fa(n):
    """Persian digits with the Persian thousands separator."""
    return "{:,}".format(n).replace(",", "٬").translate(FA_DIGITS)
def cad(cents):
    v = cents / 100
    s = ("%d" % v) if v == int(v) else ("%.2f" % v).rstrip("0")
    return "CA$" + s.replace(".", "٫").translate(FA_DIGITS)
e = html.escape

# Snapshot of class_pricing_teacher (2026-12-24). Refreshed live by the page script.
TEACHERS = [
    {"ref": "mehrad", "name": "Mehrad", "years": 15, "students": 420, "satisfaction": 95,
     "photo": SITE + "/sb/storage/v1/object/public/teacher-photos/f5048827-5181-4415-8144-b02e093e12c8/photo.jpeg",
     "cad": {"trial": 500, "single": 2000, "pack4": 7500, "pack8": 14900},
     "irr": {"trial": 150000, "single": 950000, "pack4": 3199000, "pack8": 6990000}},
    {"ref": "hamid-mollazadeh", "name": "Hamid Mollazadeh", "years": 20, "students": 150, "satisfaction": 98,
     "photo": SITE + "/sb/storage/v1/object/public/teacher-photos/a9970a51-bc7e-4da7-908d-c02f7b7e4966/photo.jpeg",
     "cad": {"trial": 500, "single": 1900, "pack4": 6800, "pack8": 12200},
     "irr": {"trial": 150000, "single": 1000000, "pack4": 3600000, "pack8": 6400000}},
]
def lowest(kind):
    return min(t["cad"][kind] for t in TEACHERS)

GOALS = [
    ("celpip", "goal-celpip.webp", "آمادگی سلپیپ (CELPIP)",
     "آزمون انگلیسیِ اقامت دائم و شهروندی کانادا. تمرین اسپیکینگ و رایتینگ با زمان‌بندی خود آزمون، و آشنایی با نوع سؤال‌ها.",
     "تصویرسازی: میز مطالعه و تمرین اسپیکینگ برای آزمون سلپیپ"),
    ("ielts", "goal-ielts.webp", "آمادگی آیلتس (IELTS)",
     "جنرال برای مهاجرت، آکادمیک برای دانشگاه. اسپیکینگ با بازخورد، رایتینگ و مرور بخش‌های آزمون.",
     "تصویرسازی: کتاب و یادداشت برای آمادگی آزمون آیلتس"),
    ("pte", "goal-pte.webp", "آمادگی پی‌تی‌ای (PTE)",
     "آزمون کامپیوتری برای مهاجرت و تحصیل در کشورهایی مثل استرالیا، انگلیس و کانادا. تمرین بخش‌های گفتاری و نوشتاری با استاد.",
     "تصویرسازی: تمرین آزمون کامپیوتری PTE با هدست"),
    ("conversation", "goal-conversation.webp", "مکالمه‌ی روزمره",
     "برای کار، خرید، دکتر و حرف زدن با همسایه‌ها؛ تا موقع حرف زدن دیگه دنبال کلمه نگردی.",
     "تصویرسازی: گفت‌وگوی دوستانه در کافه"),
    ("partner", "goal-partner.webp", "پارتنر زبان",
     "جلسه‌های منظم مکالمه با یه استاد ثابت که غلط‌هات رو می‌گیره و کم‌کم روان‌ترت می‌کنه.",
     "تصویرسازی: تماس تصویری منظم برای تمرین مکالمه"),
]

WHY = [
    ("💡", "وقتی لازمه، فارسی توضیح می‌ده",
     "کلاس به انگلیسیه، ولی نکته‌ی سخت گرامر یا فرق دو کلمه‌ی شبیه رو، اگه لازم شد، به فارسی روشن می‌کنه."),
    ("🎯", "اشتباه‌های فارسی‌زبان‌ها رو می‌شناسه",
     "تلفظ th، فرق v و w، جای a و the، یا in و on و at؛ از همون جلسه‌ی اول سراغ همین‌ها می‌ره."),
    ("💬", "بین کلاس‌ها هم تنها نیستی",
     "توی اپ با استادت چت می‌کنی، تکلیف می‌گیری و جواب‌هات رو چک می‌کنه."),
    ("🎥", "ضبط و متن هر جلسه",
     "کلاس با گوگل میت برگزار می‌شه و ضبط و متن پیاده‌شده‌ش توی اپ می‌مونه تا دوباره مرورش کنی."),
]

STEPS = [
    ("استاد و ساعت رو انتخاب کن", "توی صفحه‌ی رزرو، ساعت‌های خالیِ هر استاد به وقت محلی خودت نشون داده می‌شه."),
    ("حساب بساز و پرداخت کن", "با ایمیل حساب می‌سازی و با کارت بانکی، به دلار کانادا، پرداخت می‌کنی."),
    ("سر کلاس حاضر شو", "لینک گوگل میت توی اپ، بخش «کلاس‌های من»، منتظرته و قبل از کلاس هم یادآوری می‌گیری."),
]

FAQ = [
    ("برای آمادگی سلپیپ، آیلتس یا PTE هم می‌شه کلاس گرفت؟",
     "بله. موقع رزرو هدفت رو بنویس تا استاد کلاس رو بر اساسش بچینه: تمرین بخش‌های آزمون، اسپیکینگ با بازخورد و آشنایی با نوع سؤال‌ها. نمره رو کسی نمی‌تونه تضمین کنه، ولی با تمرین منظم آماده‌تر سر جلسه‌ی آزمون می‌ری."),
    ("جلسه‌ی آشنایی چیه؟",
     "یه جلسه‌ی ۱۵ دقیقه‌ای با ۵ دلار کانادا، برای اینکه با استاد آشنا بشی، از سطح و هدفت براش بگی و بعد با خیال راحت برای کلاس یا پکیج تصمیم بگیری."),
    ("ساعت کلاس‌ها به وقت کجاست؟",
     "ساعت‌های خالی به وقت محلی خودت نشون داده می‌شه. هر جای دنیا باشی، همون ساعتی رو انتخاب می‌کنی که روی تقویم خودت می‌بینی."),
    ("از خارج از ایران چطور پرداخت کنم؟",
     "با کارت بانکی، از درگاه امن Stripe و به دلار کانادا. اگه شماره‌ی موبایلت ایرانی باشه، پرداخت تومانی هم داریم."),
    ("کلاس‌ها کجا برگزار می‌شه؟",
     "آنلاین، با گوگل میت. لینک جلسه قبل از شروع توی اپ Muse English، بخش «کلاس‌های من»، میاد و ضبط و متن جلسه هم همون‌جا می‌مونه."),
    ("اگه نتونستم سر کلاس بیام چی؟",
     "تا ۴۸ ساعت قبل از کلاس، لغو یا جابه‌جایی رایگانه و از بخش «کلاس‌های من» توی اپ انجامش می‌دی."),
    ("سطحم رو نمی‌دونم؛ از کجا شروع کنم؟",
     "با جلسه‌ی آشنایی شروع کن، یا اول توی اپ آزمون تعیین سطح بده تا با سطح مشخص سر کلاس بری."),
    ("کلاس گروهی هم دارید؟",
     "بله، گروه‌های ۲ تا ۴ نفره‌ی هم‌سطح؛ هر صندلی ارزون‌تر از کلاس خصوصیه. گروه‌های باز رو داخل اپ، بخش استادها، می‌بینی."),
    ("وصل شدن به استاد پولیه؟",
     "نه. انتخاب استاد توی اپ، چت باهاش و تکلیف گرفتن رایگانه؛ فقط کلاس‌ها پولی‌ان."),
    ("باید اپ رو نصب کنم؟",
     "برای رزرو و پرداخت نه؛ همه‌ش توی سایت انجام می‌شه. لینک کلاس، ضبط جلسه، چت و تکلیف توی اپه که روی مرورگر هم باز می‌شه؛ نصبش فقط دسترسی رو راحت‌تر می‌کنه."),
]

TITLE = "کلاس زبان آنلاین با استاد ایرانی؛ سلپیپ، آیلتس، PTE و مکالمه | Muse English"
DESC = ("برای فارسی‌زبان‌های خارج از ایران: کلاس خصوصی آنلاین با استاد ایرانی برای آمادگی سلپیپ، آیلتس و PTE، "
        "مکالمه و پارتنر زبان. از %s دلار کانادا، جلسه‌ی آشنایی ۵ دلار، به وقت محلی خودت.") % fa(lowest("single") // 100)
OG_TITLE = "خارج از ایرانی؟ بهترین اساتید ایرانی رو با بهترین قیمت رزرو کن"

GTM = """<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-PN9Z2Q6P"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>"""

def teacher_card(t):
    c, r = t["cad"], t["irr"]
    return (
        '<article class="tc-card" data-ref="%(ref)s">'
        '<div class="tc-card-head"><img class="tc-ava" src="%(photo)s" alt="عکس استاد %(name)s" loading="lazy" width="68" height="68">'
        '<div class="tc-card-id"><h3><bdi>%(name)s</bdi></h3><span class="tc-stars" aria-hidden="true">★★★</span>'
        '<div class="tc-exp">🎓 %(years)s سال سابقه‌ی تدریس</div></div></div>'
        '<div class="tc-stats">👥 %(students)s زبان‌آموز · ⭐ %(sat)s٪ رضایت</div>'
        '<div class="tc-prices">'
        '<div class="tc-main-price"><span>کلاس خصوصی <small>(۵۰ دقیقه)</small></span>'
        '<span class="tc-price"><b><span dir="ltr" data-p="single">%(single)s</span></b> <small data-t="single">%(single_irr)s تومان</small></span></div>'
        '<div class="tc-sub-prices">'
        '<span>جلسه‌ی آشنایی <span dir="ltr" data-p="trial">%(trial)s</span></span>'
        '<span>پکیج ۴ جلسه‌ای <span dir="ltr" data-p="pack4">%(pack4)s</span></span>'
        '<span>پکیج ۸ جلسه‌ای <span dir="ltr" data-p="pack8">%(pack8)s</span></span>'
        '</div></div>'
        '<a class="tc-book-btn" href="%(book)s" data-ga="book_teachers_cta" data-ga-where="teacher_%(ref)s">رزرو کلاس با این استاد</a>'
        '</article>'
    ) % {"ref": e(t["ref"]), "photo": e(t["photo"]), "name": e(t["name"]), "years": fa(t["years"]),
         "students": fa(t["students"]), "sat": fa(t["satisfaction"]), "book": BOOK,
         "single": cad(c["single"]), "trial": cad(c["trial"]), "pack4": cad(c["pack4"]), "pack8": cad(c["pack8"]),
         "single_irr": fa(r["single"])}

def page():
    faq_ld = {"@context": "https://schema.org", "@type": "FAQPage",
              "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in FAQ]}
    svc_ld = {"@context": "https://schema.org", "@type": "Service", "name": "کلاس خصوصی آنلاین زبان انگلیسی با استاد ایرانی",
              "serviceType": "English tutoring", "url": URL, "areaServed": "Worldwide", "availableLanguage": ["fa", "en"],
              "provider": {"@type": "Organization", "name": "Muse English", "url": SITE + "/"},
              "offers": {"@type": "AggregateOffer", "priceCurrency": "CAD",
                         "lowPrice": "%.2f" % (lowest("trial") / 100), "highPrice": "%.2f" % (max(t["cad"]["pack8"] for t in TEACHERS) / 100)}}
    goals = "".join(
        '<article class="goal-card" id="goal-%s"><img src="assets/%s" alt="%s" loading="lazy" width="900" height="675">'
        '<div class="goal-body"><h3>%s</h3><p>%s</p><a class="goal-btn" href="%s" data-ga="book_teachers_cta" data-ga-where="goal_%s">رزرو کلاس</a></div></article>'
        % (gid, img, e(alt), e(h), e(p), BOOK, gid) for gid, img, h, p, alt in GOALS)
    chips = "".join('<a class="chip" href="#goal-%s">%s</a>' % (gid, e(h.split(" (")[0])) for gid, _, h, _, _ in GOALS)
    why = "".join('<div class="why-card"><div class="why-ico" aria-hidden="true">%s</div><h3>%s</h3><p>%s</p></div>' % (i, e(h), e(p)) for i, h, p in WHY)
    steps = "".join('<div class="step-card"><span class="step-n">%s</span><h3>%s</h3><p>%s</p></div>' % (fa(n + 1), e(h), e(p)) for n, (h, p) in enumerate(STEPS))
    faq = "".join('<details><summary>%s</summary><p>%s</p></details>' % (e(q), e(a)) for q, a in FAQ)
    cards = "".join(teacher_card(t) for t in TEACHERS)
    per4, per8 = lowest("pack4") / 4 / 100, lowest("pack8") / 8 / 100
    return f"""<!doctype html>
<html lang="fa" dir="rtl">
<head>
{GTM}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(TITLE)}</title>
<meta name="description" content="{e(DESC)}">
<meta name="theme-color" content="#14244B">
<link rel="canonical" href="{URL}">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="manifest" href="/manifest.json">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Muse English">
<meta property="og:locale" content="fa_IR">
<meta property="og:title" content="{e(OG_TITLE)}">
<meta property="og:description" content="{e(DESC)}">
<meta property="og:url" content="{URL}">
<meta property="og:image" content="{SITE}/book-teachers/assets/hero.webp">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="/fa/fonts/Vazirmatn-Regular.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="book-teachers.css?v=3">
<script type="application/ld+json">{json.dumps(faq_ld, ensure_ascii=False)}</script>
<script type="application/ld+json">{json.dumps(svc_ld, ensure_ascii=False)}</script>
</head>
<body>
<!-- Text: seo/book-teachers/build.py. Regenerate with it; don't hand-edit. -->
<header class="header"><div class="shell header-inner">
<a class="brand" href="/fa/" dir="ltr"><img src="/icons/icon-192.png" alt="" aria-hidden="true" width="36" height="36"><span>Muse English</span></a>
<nav class="header-nav" aria-label="لینک‌های اصلی">
<a class="button ghost" href="/install">نصب اپ</a>
<a class="button primary" href="{BOOK}" data-ga="book_teachers_cta" data-ga-where="header">رزرو کلاس</a>
</nav>
</div></header>

<main>
<section class="hero">
<div class="shell">
<p class="hero-eyebrow">🌍 برای فارسی‌زبان‌های خارج از ایران</p>
<h1>خارج از ایرانی؟<br>بهترین اساتید ایرانی رو با بهترین قیمت رزرو کن</h1>
<p class="hero-sub">کلاس خصوصی آنلاین برای آمادگی سلپیپ، آیلتس و <bdi>PTE</bdi>، مکالمه‌ی روزمره یا تمرین منظم با پارتنر زبان. ساعت‌ها به وقت محلی خودت نشون داده می‌شه و با کارت بانکی پرداخت می‌کنی.</p>
<p class="hero-contrast">کلاس خصوصی ۵۰ دقیقه‌ای از <b><span dir="ltr" data-min="single">{cad(lowest("single"))}</span></b><br>جلسه‌ی آشنایی ۱۵ دقیقه‌ای فقط <b><span dir="ltr" data-min="trial">{cad(lowest("trial"))}</span></b></p>
<div class="hero-ctas">
<a class="button primary big" href="{BOOK}" data-ga="book_teachers_cta" data-ga-where="hero">رزرو کلاس</a>
<a class="button big" href="#teachers">آشنایی با استادها</a>
</div>
<nav class="chips" aria-label="هدف‌ها">{chips}</nav>
<img class="hero-img" src="assets/hero.webp" alt="تصویرسازی: استاد و زبان‌آموز در یک کلاس آنلاین، یکی در تهران و یکی در تورنتو" width="1280" height="720" fetchpriority="high">
</div>
</section>

<section class="shell trust" aria-label="چند عدد">
<div class="trust-item"><b>+۶۰۰</b><span>زبان‌آموز توی اپ به استادهامون وصل‌اند</span></div>
<div class="trust-item"><b dir="ltr" data-min="trial">{cad(lowest("trial"))}</b><span>جلسه‌ی آشنایی ۱۵ دقیقه‌ای</span></div>
<div class="trust-item"><b>۴۸ ساعت</b><span>تا ۴۸ ساعت قبل، لغو یا جابه‌جایی رایگانه</span></div>
</section>

<section class="shell section" id="goals">
<p class="sec-kicker">هدفت چیه؟</p>
<h2 class="sec-title">برای هر هدفی، کلاس مخصوص خودش</h2>
<p class="sec-sub">موقع رزرو بنویس برای چی می‌خوای؛ استاد کلاس رو بر همون اساس می‌چینه.</p>
<div class="goal-grid">{goals}</div>
<p class="note center">کلاس‌ها برای آمادگی و تمرینه؛ نمره‌ی آزمون رو کسی نمی‌تونه تضمین کنه.</p>
</section>

<section class="shell section">
<p class="sec-kicker">چرا استاد ایرانی؟</p>
<h2 class="sec-title">کسی که می‌دونه کجاها گیر می‌کنی</h2>
<img class="wide-img" src="assets/why.webp" alt="تصویرسازی: چت با استاد در گوشی، چک‌لیست تکلیف و استاد در تماس تصویری" loading="lazy" width="1280" height="720">
<div class="why-grid">{why}</div>
</section>

<section class="shell section" id="teachers">
<p class="sec-kicker">استادها</p>
<h2 class="sec-title">با کی کلاس داری؟</h2>
<p class="sec-sub">هر دو استاد تأییدشده‌ی Muse هستن. قیمت هر استاد روی کارت خودشه و رزرو و پرداخت توی سایت انجام می‌شه.</p>
<div class="tc-grid tc-two">{cards}</div>
<p class="note center">اگه شماره‌ی موبایلت ایرانی باشه، قیمت‌ها به تومان حساب می‌شه.</p>
</section>

<section class="shell section">
<p class="sec-kicker">ارزون‌تر، با هم</p>
<h2 class="sec-title">کلاس نیمه‌خصوصی، ۲ تا ۴ نفره</h2>
<div class="grp-box">
<p>اگه دوست داری با چند نفر هم‌سطح خودت تمرین کنی، گروه‌های مکالمه‌ی هفتگی هم داریم. هر صندلی ارزون‌تر از کلاس خصوصیه و گروه وقتی تشکیل می‌شه که دست‌کم دو نفر ثبت‌نام کنن.</p>
<a class="button big" href="/#/teachers" data-ga="book_teachers_groups">دیدن گروه‌های باز توی اپ</a>
</div>
</section>

<section class="shell section">
<p class="sec-kicker">شروع ساده‌ست</p>
<h2 class="sec-title">سه قدم تا اولین کلاس</h2>
<div class="steps">{steps}</div>
</section>

<section class="shell section">
<p class="sec-kicker">بدون هزینه‌ی پنهان</p>
<h2 class="sec-title">قیمت‌ها به دلار کانادا</h2>
<div class="pr-box">
<div class="pr-row"><span>جلسه‌ی آشنایی <small>(۱۵ دقیقه)</small></span><span class="pr-val"><b><span dir="ltr" data-min="trial">{cad(lowest("trial"))}</span></b></span></div>
<div class="pr-row"><span>کلاس خصوصی <small>(۵۰ دقیقه)</small></span><span class="pr-val">از <b><span dir="ltr" data-min="single">{cad(lowest("single"))}</span></b></span></div>
<div class="pr-row"><span>پکیج ۴ جلسه‌ای <small class="pr-per">جلسه‌ای حدود <span dir="ltr" data-per="pack4">{cad(round(per4) * 100)}</span></small></span><span class="pr-val">از <b><span dir="ltr" data-min="pack4">{cad(lowest("pack4"))}</span></b></span></div>
<div class="pr-row"><span>پکیج ۸ جلسه‌ای <small class="pr-per">جلسه‌ای حدود <span dir="ltr" data-per="pack8">{cad(round(per8) * 100)}</span></small></span><span class="pr-val">از <b><span dir="ltr" data-min="pack8">{cad(lowest("pack8"))}</span></b></span></div>
</div>
<p class="note">قیمت دقیق هر استاد روی کارت خودش نوشته شده. پرداخت با کارت بانکی از درگاه Stripe انجام می‌شه.</p>
</section>

<section class="shell section faq">
<p class="sec-kicker">قبل از رزرو</p>
<h2 class="sec-title">سؤال‌های پرتکرار</h2>
{faq}
<p class="note">سؤال دیگه‌ای داری؟ به <a href="mailto:info@museenglishapp.com" dir="ltr">info@museenglishapp.com</a> بنویس یا از بخش پشتیبانی داخل اپ بپرس؛ فارسی جواب می‌دیم.</p>
</section>

<section class="cta-band">
<div class="shell">
<img class="cta-img" src="assets/cta.webp" alt="تصویرسازی: زبان‌آموز خوشحال در کلاس آنلاین با استاد" loading="lazy" width="1600" height="686">
<h2>از همین هفته با استاد شروع کن</h2>
<p>جلسه‌ی آشنایی ۱۵ دقیقه‌ای فقط <span dir="ltr" data-min="trial">{cad(lowest("trial"))}</span>؛ با استاد آشنا شو و بعد تصمیم بگیر.</p>
<div class="hero-ctas">
<a class="button primary big" href="{BOOK}" data-ga="book_teachers_cta" data-ga-where="footer">رزرو کلاس</a>
<a class="button big" href="/install">نصب اپ</a>
</div>
</div>
</section>
</main>

<footer class="footer"><span dir="ltr">Muse English</span> · ساخته‌شده در کانادا · <a href="mailto:info@museenglishapp.com" dir="ltr">info@museenglishapp.com</a></footer>
<script>
/* Clicks to GTM (data-ga), and live prices: the cards and "from" prices are a build-time snapshot of
   class_pricing_teacher; this refreshes them from the same table through the /sb proxy (anon key,
   read-only, as /book/ does). Any failure leaves the snapshot in place. Source: seo/book-teachers/build.py */
(function () {{
  document.addEventListener('click', function (e) {{
    var a = e.target.closest && e.target.closest('[data-ga]');
    if (a) {{ try {{ (window.dataLayer = window.dataLayer || []).push({{ event: a.getAttribute('data-ga'), cta_where: a.getAttribute('data-ga-where') || '', link_url: a.href }}); }} catch (err) {{}} }}
  }});
  window.addEventListener('beforeinstallprompt', function (e) {{ e.preventDefault(); }});
  var D = '۰۱۲۳۴۵۶۷۸۹';
  function fa(s) {{ return String(s).replace(/[0-9]/g, function (d) {{ return D[+d]; }}); }}
  function cad(c) {{ var v = c / 100; var s = v % 1 ? v.toFixed(2).replace(/0$/, '') : String(v); return 'CA$' + fa(s.replace('.', '٫')); }}
  function irr(n) {{ return fa(String(n).replace(/\\B(?=(\\d{{3}})+(?!\\d))/g, '٬')); }}
  var refs = {json.dumps({t["ref"]: None for t in TEACHERS})};
  var KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh4a3hvd2pibmJmeXFpaWZ1eWRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3NDM5MzQsImV4cCI6MjEwNjMxOTkzNH0.M0fviKDLncJomoldPABR5BDhQjLIdM8WowfoT-FA8ik';
  var H = {{ apikey: KEY, Authorization: 'Bearer ' + KEY }};
  var base = '/sb/rest/v1/';
  fetch(base + 'teachers?select=id,ref_code&ref_code=in.(' + Object.keys(refs).join(',') + ')', {{ headers: H }})
    .then(function (r) {{ return r.ok ? r.json() : []; }})
    .then(function (ts) {{
      if (!ts || !ts.length) return;
      var byId = {{}}; ts.forEach(function (t) {{ byId[t.id] = t.ref_code; }});
      return fetch(base + 'class_pricing_teacher?select=teacher_id,trial_cad,single_cad,pack4_cad,pack8_cad,single_irr&teacher_id=in.(' + Object.keys(byId).join(',') + ')', {{ headers: H }})
        .then(function (r) {{ return r.ok ? r.json() : []; }})
        .then(function (ps) {{
          var min = {{}};
          (ps || []).forEach(function (p) {{
            var card = document.querySelector('.tc-card[data-ref="' + byId[p.teacher_id] + '"]');
            ['trial', 'single', 'pack4', 'pack8'].forEach(function (k) {{
              var v = p[k + '_cad']; if (!(v > 0)) return;
              if (card) {{ var el = card.querySelector('[data-p="' + k + '"]'); if (el) el.textContent = cad(v); }}
              if (!(min[k] <= v)) min[k] = v;
            }});
            if (card && p.single_irr > 0) {{ var t = card.querySelector('[data-t="single"]'); if (t) t.textContent = irr(p.single_irr) + ' تومان'; }}
          }});
          Object.keys(min).forEach(function (k) {{
            document.querySelectorAll('[data-min="' + k + '"]').forEach(function (el) {{ el.textContent = cad(min[k]); }});
            var per = document.querySelector('[data-per="' + k + '"]');
            if (per) per.textContent = cad(Math.round(min[k] / (k === 'pack4' ? 4 : 8) / 100) * 100);
          }});
        }});
    }}).catch(function () {{}});
}})();
</script>
</body>
</html>
"""

if __name__ == "__main__":
    open(OUT, "w", encoding="utf-8").write(page())
    print("wrote", OUT)
