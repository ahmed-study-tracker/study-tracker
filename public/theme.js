// Dark is the default. The choice is kept on this device only, and applied
// before the stylesheet loads so the screen never flashes the wrong theme.
(function () {
  var t = 'dark';
  try {
    var saved = localStorage.getItem('theme');
    if (saved === 'light' || saved === 'dark') t = saved;
  } catch (e) {}
  document.documentElement.setAttribute('data-theme', t);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#f4efec' : '#070b16');
})();
