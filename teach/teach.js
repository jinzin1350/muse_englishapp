/* Muse English — teacher recruitment form.
   Dependency-free: posts the application straight to Supabase PostgREST with
   the project's public ANON key (the same key shipped in the app's
   js/config.js). The teacher_applications table is insert-only for anon;
   only admins can read. SQL: teacher-applications.sql (run by Alireza). */
(function () {
  var SB_URL = 'https://hxkxowjbnbfyqiifuydn.supabase.co';
  var ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh4a3hvd2pibmJmeXFpaWZ1eWRuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3NDM5MzQsImV4cCI6MjEwNjMxOTkzNH0.M0fviKDLncJomoldPABR5BDhQjLIdM8WowfoT-FA8ik';

  var form = document.getElementById('teacher-form');
  if (!form) return;
  var status = document.getElementById('form-status');
  var btn = document.getElementById('submit-btn');

  function showStatus(msg, isErr) {
    status.hidden = false;
    status.textContent = msg;
    status.className = isErr ? 'err' : '';
    status.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function showSuccess() {
    form.innerHTML = '<div class="form-success"><strong>✅ درخواستت ثبت شد</strong>' +
      '<p>درخواستت رسید؛ حداکثر ظرف ۷ روز خبرت می‌کنیم.</p></div>';
    document.getElementById('apply').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function val(name) {
    var el = form.elements[name];
    return el ? String(el.value || '').trim() : '';
  }
  function checked(name) {
    var out = [];
    var els = form.querySelectorAll('input[name="' + name + '"]:checked');
    for (var i = 0; i < els.length; i++) out.push(els[i].value);
    return out;
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();

    /* Honeypot: a filled "website" field means a bot — fake success, send nothing. */
    if (val('website')) { showSuccess(); return; }

    /* Required-field validation (Persian messages). */
    var required = ['full_name', 'email', 'whatsapp', 'country_city', 'experience_years'];
    var firstBad = null;
    required.forEach(function (name) {
      var el = form.elements[name];
      var bad = !val(name);
      if (name === 'email' && !bad && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val('email'))) bad = true;
      el.classList.toggle('field-bad', bad);
      if (bad && !firstBad) firstBad = el;
    });
    if (firstBad) {
      showStatus('لطفاً فیلدهای ستاره‌دار را کامل و درست وارد کن.', true);
      firstBad.focus();
      return;
    }

    var q = new URLSearchParams(window.location.search);
    var payload = {
      full_name: val('full_name'),
      email: val('email'),
      whatsapp: val('whatsapp'),
      country_city: val('country_city'),
      experience_years: val('experience_years'),
      levels: checked('levels'),
      specialties: checked('specialties'),
      certificates: val('certificates') || null,
      intro_video_url: val('intro_video_url') || null,
      bio: val('bio') || null,
      heard_from: val('heard_from') || null,
      utm_source: q.get('utm_source') || null,
      utm_medium: q.get('utm_medium') || null,
      utm_campaign: q.get('utm_campaign') || null,
      referrer: document.referrer || null
    };

    btn.disabled = true;
    status.hidden = true;
    fetch(SB_URL + '/rest/v1/teacher_applications', {
      method: 'POST',
      headers: {
        'apikey': ANON_KEY,
        'Authorization': 'Bearer ' + ANON_KEY,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify(payload)
    }).then(function (res) {
      btn.disabled = false;
      if (res.ok) { showSuccess(); return; }
      showStatus('ارسال نشد — چند دقیقه دیگه دوباره تلاش کن.', true);
    }).catch(function () {
      btn.disabled = false;
      showStatus('ارسال نشد — چند دقیقه دیگه دوباره تلاش کن.', true);
    });
  });

  /* Clear the red outline as soon as a field is fixed. */
  form.addEventListener('input', function (e) {
    if (e.target && e.target.classList) e.target.classList.remove('field-bad');
  });
})();
