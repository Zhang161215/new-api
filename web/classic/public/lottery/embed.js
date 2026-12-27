// 抽奖页、记录页嵌在控制台里时铺满整个窗口，透明的左侧菜单和顶栏浮在上面。
// 这里在首屏绘制前写好要让出的尺寸，并跟随控制台的侧栏收起和深浅色。
(function () {
  if (window.parent === window) return;
  var root = document.documentElement;
  root.classList.add('is-embed');
  var host;
  try {
    host = window.parent.document.body;
  } catch (e) {
    return;
  }
  function sync() {
    var wide = window.innerWidth >= 768;
    var width = window.parent.getComputedStyle(host).getPropertyValue('--sidebar-current-width').trim();
    root.style.setProperty('--chrome-left', (wide && width) || '0px');
    root.classList.toggle('is-night', host.getAttribute('theme-mode') === 'dark');
  }
  function onScroll() {
    host.classList.toggle('lottery-scrolled', window.scrollY > 4);
  }
  sync();
  onScroll();
  new MutationObserver(sync).observe(host, { attributes: true, attributeFilter: ['class', 'theme-mode'] });
  window.addEventListener('resize', sync);
  window.addEventListener('scroll', onScroll, { passive: true });
})();
