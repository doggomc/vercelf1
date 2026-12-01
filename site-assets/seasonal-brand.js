/* Christmas 2026 ends at midnight in South Africa on 1 January 2027. */
(function () {
  var end = Date.parse('2026-12-31T22:00:00Z');
  var root = document.documentElement;
  var style = document.createElement('style');
  style.textContent = 'html.christmas-brand .brand-mark { background-image:url("/assets/christmas-icon-192.png") !important; background-size:cover !important; background-position:center !important; border-radius:18% !important; overflow:hidden; } html.christmas-brand .brand-mark svg, html.christmas-brand .brand-mark::after { display:none !important; }';
  document.head.appendChild(style);
  function apply() {
    var festive = Date.now() < end;
    root.classList.toggle('christmas-brand', festive);
    document.querySelectorAll('link[rel="icon"]').forEach(function (link) {
      link.href = festive ? '/assets/christmas-icon-192.png' : '/assets/favicon.svg';
      link.type = festive ? 'image/png' : 'image/svg+xml';
    });
    document.querySelectorAll('link[rel="apple-touch-icon"]').forEach(function (link) {
      link.href = festive ? '/assets/christmas-icon-180.png' : '/assets/apple-touch-icon.png';
    });
    document.querySelectorAll('link[rel="manifest"]').forEach(function (link) {
      link.href = festive ? '/manifest-christmas.webmanifest' : '/manifest.webmanifest';
    });
    if (festive) setTimeout(apply, Math.min(end - Date.now() + 100, 2147483647));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply, { once: true });
  else apply();
})();
