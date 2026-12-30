/* Unified site header behaviour (2026-12-30): burger drawer on mobile,
   click-to-toggle dropdowns (hover also works via CSS), Esc/outside close. */
(function () {
  var hdr = document.querySelector('.shdr');
  if (!hdr) return;
  var burger = hdr.querySelector('.shdr-burger');
  if (burger) burger.addEventListener('click', function () {
    var open = hdr.classList.toggle('drawer-open');
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  hdr.querySelectorAll('.shdr-chev').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var cat = btn.closest('.shdr-cat'), was = cat.classList.contains('open');
      hdr.querySelectorAll('.shdr-cat.open').forEach(function (c) { c.classList.remove('open'); });
      if (!was) cat.classList.add('open');
      btn.setAttribute('aria-expanded', !was ? 'true' : 'false');
    });
  });
  document.addEventListener('click', function (e) {
    if (!hdr.contains(e.target)) hdr.querySelectorAll('.shdr-cat.open').forEach(function (c) { c.classList.remove('open'); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      hdr.querySelectorAll('.shdr-cat.open').forEach(function (c) { c.classList.remove('open'); });
      hdr.classList.remove('drawer-open');
    }
  });
})();
