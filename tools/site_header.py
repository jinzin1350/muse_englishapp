# -*- coding: utf-8 -*-
"""The ONE unified site header (Alireza's order, 2026-12-30): a Digikala-style
two-row sticky header with categorized dropdown (mega) menus that mirror the
whole site structure. Every public page family uses THIS markup — the /fa/
pages (seo/fa-pages/render.py), the blog (via seo/fa-pages/blog_fa.py's final
chrome pass) and the standalone pages (teach / book / book-teachers / install).
Styling: /fa/assets/site-header.css · Behaviour: /fa/assets/site-header.js.
Change the menu HERE and re-run the generators; never fork it per page."""

LEVELS = [
    ("/blog/a1/", "A1", "مبتدی", "از صفرِ صفر؛ اولین جمله‌ها و لغت‌های هرروزه"),
    ("/blog/a2/", "A2", "مقدماتی", "مکالمه‌های ساده‌ی روزمره، خرید، سفر و کار"),
    ("/blog/b1/", "B1", "متوسط", "حرف زدن درباره‌ی تجربه‌ها، برنامه‌ها و نظرها"),
    ("/blog/b2/", "B2", "بالای متوسط", "بحث و استدلال، متن‌های واقعی و اخبار"),
    ("/blog/c1/", "C1", "پیشرفته", "دقت و روانی نزدیک به نیتیو، اصطلاح‌های حرفه‌ای"),
    ("/blog/c2/", "C2", "حرفه‌ای", "تسلط کامل؛ ظرافت‌های زبان و سبک‌های مختلف"),
]
VOCAB = [
    ("basics", "پایه"), ("food-drink", "غذا و نوشیدنی"), ("family-relationships", "خانواده و روابط"),
    ("home-housing", "خانه و مسکن"), ("body-health", "بدن و سلامت"), ("feelings-personality", "احساسات و شخصیت"),
    ("clothes-fashion", "لباس و مد"), ("shopping-money", "خرید و پول"), ("travel-transport", "سفر و حمل‌ونقل"),
    ("work-jobs", "کار و شغل"), ("education", "آموزش و تحصیل"), ("nature-animals", "طبیعت و حیوانات"),
    ("weather-environment", "آب‌وهوا و محیط زیست"), ("technology", "فناوری"), ("sports-hobbies", "ورزش و سرگرمی"),
    ("city-daily-life", "شهر و زندگی روزمره"), ("media-arts", "رسانه، سرگرمی و هنر"), ("society-culture", "جامعه و فرهنگ"),
]
# (key, label, [(href, label, desc-or-None)], panel-kind)
CATS = [
    ("lessons", "درس‌های روزانه", None, "mega-lessons"),
    ("vocab", "لغت‌ها", None, "mega-vocab"),
    ("grammar", "گرامر", [("/blog/grammar/", "همه‌ی راهنماهای گرامر", "۱۰۷ موضوع از A1 تا C2 با مثال و تمرین"),
                          ("/#/", "مسیر گرامر در اپ", "قدم‌به‌قدم از A1 تا B1، با کوئیز هر درس")], "small"),
    ("ielts", "آزمون‌های زبان", [("/fa/ielts/", "آزمون آزمایشی آیلتس", "آزمون کامل با نمره و تحلیل پاسخ‌ها"),
                        ("/fa/celpip/", "سلپیپ برای شهروندی", "نمره‌ی لازم و نکته‌های CELPIP برای شهروندی کانادا"),
                        ("/fa/pte/", "آزمون PTE Core", "ساختار، جدول CLB و نکته‌های آزمون پیرسون"),
                        ("/fa/mohajerat/", "نمره‌ی زبان برای مهاجرت", "آیلتس، سلپیپ و PTE برای کانادا")], "small"),
    ("canada", "مهاجرت و کانادا", [("/fa/mohajerat/", "مهاجرت به کانادا", "آزمون‌ها، نمره‌ها و مسیر یادگیری"),
                                   ("/fa/celpip/", "سلپیپ برای شهروندی", "سریع‌ترین راه اثبات زبان برای شهروندی"),
                                   ("/fa/pte/", "آزمون PTE Core", "آزمون کامپیوتری پیرسون برای اقامت و شهروندی"),
                                   ("/fa/canada-life/", "زندگی در کانادا", "انگلیسیِ زندگی واقعی در کانادا")], "small"),
    ("paths", "مسیرهای یادگیری", [("/fa/az-sefr/", "شروع از صفر", "برای کسی که از الفبا شروع می‌کند"),
                                  ("/fa/serial/", "انگلیسی با سریال", "یادگیری با دیالوگ‌های واقعی سریال‌ها"),
                                  ("/fa/jobs/", "انگلیسی برای کار", "مصاحبه و محیط کار به انگلیسی"),
                                  ("/fa/podcast/", "پادکست", "پادکست روزانه‌ی هر سطح، با متن هم‌زمان"),
                                  ("/fa/shadowing/", "شدوئینگ", "تکرار هم‌زمان با گوینده برای تلفظ و روانی"),
                                  ("/fa/app-zaban-rayegan/", "اپلیکیشن رایگان", "اپ آموزش زبان، کاملاً رایگان")], "small"),
    ("classes", "کلاس با معلم", [("/book-teachers/", "دیدن معلم‌ها و رزرو", "کلاس خصوصی آنلاین با استاد ایرانی"),
                                 ("/book/", "رزرو کلاس", "رزرو مستقیم جلسه یا پک کلاس"),
                                 ("/teach/", "معلم شو", "درخواست تدریس در میوز")], "small"),
]
CAT_MAIN_HREF = {"lessons": "/blog/", "vocab": "/blog/vocabulary/", "grammar": "/blog/grammar/",
                 "ielts": "/fa/ielts/", "canada": "/fa/mohajerat/", "paths": "/fa/az-sefr/",
                 "classes": "/book-teachers/"}

def _lessons_panel():
    cards = "".join(
        '<a class="shdr-lvl" href="%s"><span class="shdr-chip">%s</span>'
        '<span><b>سطح %s — %s</b><span>%s</span></span></a>' % (h, code, code, name, desc)
        for h, code, name, desc in LEVELS)
    return ('<div class="shdr-panel shdr-mega"><div class="shdr-cols3">%s</div>'
            '<a class="shdr-foot" href="/blog/">همه‌ی درس‌های روزانه ←</a></div>') % cards

def _vocab_panel():
    links = "".join('<a href="/blog/vocabulary/%s/">%s</a>' % (s, n) for s, n in VOCAB)
    return ('<div class="shdr-panel shdr-mega"><div class="shdr-vocab">%s</div>'
            '<a class="shdr-foot" href="/blog/vocabulary/">همه‌ی لغت‌ها بر اساس موضوع ←</a></div>') % links

def _small_panel(items):
    return '<div class="shdr-panel shdr-small">%s</div>' % "".join(
        '<a href="%s"><b>%s</b>%s</a>' % (h, l, ('<span>%s</span>' % d) if d else "")
        for h, l, d in items)

def _drawer_items(key, items):
    if key == "lessons":
        lis = "".join('<a href="%s">سطح %s <span>%s</span></a>' % (h, c, n) for h, c, n, _ in LEVELS)
        return lis + '<a href="/blog/">همه‌ی درس‌ها</a>'
    if key == "vocab":
        lis = "".join('<a href="/blog/vocabulary/%s/">%s</a>' % (s, n) for s, n in VOCAB)
        return lis + '<a href="/blog/vocabulary/">همه‌ی لغت‌ها</a>'
    return "".join('<a href="%s">%s</a>' % (h, l) for h, l, _ in items)

def header_html(active=""):
    cats = []
    drawer = []
    for key, label, items, kind in CATS:
        panel = _lessons_panel() if kind == "mega-lessons" else _vocab_panel() if kind == "mega-vocab" else _small_panel(items)
        on = ' class="shdr-catbtn on"' if active == key else ' class="shdr-catbtn"'
        cats.append('<div class="shdr-cat"><a%s href="%s">%s</a>'
                    '<button class="shdr-chev" type="button" aria-label="باز کردن زیرمنوی %s" aria-expanded="false">▾</button>%s</div>'
                    % (on, CAT_MAIN_HREF[key], label, label, panel))
        drawer.append('<details class="shdr-dcat"><summary>%s</summary><div class="shdr-dsub">%s</div></details>'
                      % (label, _drawer_items(key, items)))
    return """<header class="shdr" dir="rtl">
<div class="shdr-row1">
<a class="shdr-brand" href="/fa/"><img src="/icons/icon-192.png" alt="" width="40" height="40"><span>Muse English</span></a>
<form class="shdr-search" action="/fa/search/" method="get" role="search"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#7a8699" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.8-3.8"/></svg><input type="search" name="q" placeholder="جستجوی درس، لغت، گرامر…" aria-label="جستجو در سایت" autocomplete="off"></form>
<div class="shdr-acts"><a class="shdr-login" href="/#/signin">ورود</a><a class="shdr-cta" href="/#/signup">شروع رایگان</a><button class="shdr-burger" type="button" aria-label="منو" aria-expanded="false">☰</button></div>
</div>
<nav class="shdr-nav" aria-label="منوی اصلی"><a class="shdr-catbtn%(home_on)s" href="/fa/">خانه</a>%(cats)s<a class="shdr-catbtn%(schools_on)s" href="/fa/schools/">مدارس</a></nav>
<div class="shdr-drawer"><a class="shdr-dhome" href="/fa/">خانه</a>%(drawer)s<a class="shdr-dhome" href="/fa/schools/">مدارس</a></div>
</header>""" % {"home_on": " on" if active == "home" else "", "schools_on": " on" if active == "schools" else "",
                "cats": "".join(cats), "drawer": "".join(drawer)}

HEAD_TAGS = ('<link rel="stylesheet" href="/fa/assets/site-header.css?v=20261230">\n'
             '<script src="/fa/assets/site-header.js?v=20261230" defer></script>')

def active_for(path):
    if path == "/fa/": return "home"
    if path.startswith("/blog/vocabulary"): return "vocab"
    if path.startswith("/blog/grammar"): return "grammar"
    if path.startswith("/blog/"): return "lessons"
    if path.startswith("/fa/ielts") or path.startswith("/fa/celpip") or path.startswith("/fa/pte"): return "ielts"
    if path.startswith("/fa/mohajerat") or path.startswith("/fa/canada-life"): return "canada"
    if path.startswith("/fa/schools"): return "schools"
    if path.startswith("/book") or path.startswith("/teach"): return "classes"
    if path.startswith("/fa/"): return "paths"
    return ""
