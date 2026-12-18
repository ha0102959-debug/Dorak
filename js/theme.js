// مدير الوضع الليلي والنهاري (Dark / Light Mode) لمنصة Dorak (دورك)
// يحفظ الاختيار في localStorage ويزامنه تلقائياً بين بوابة المريض ولوحة العيادات

window.Dorak = window.Dorak || {};

window.Dorak.Theme = (function () {
  const THEME_KEY = 'dorak_theme_mode';

  function getSavedTheme() {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (e) {
      // تجاهل
    }
    return 'light';
  }

  function applyTheme(mode) {
    const isDark = mode === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    updateToggleButtons(isDark);
  }

  function updateToggleButtons(isDark) {
    const iconSvg = window.Dorak.Icons
      ? window.Dorak.Icons.svg(isDark ? 'sun' : 'moon', 'w-4 h-4')
      : '';
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      const icon = btn.querySelector('[data-theme-icon]');
      const label = btn.querySelector('[data-theme-label]');
      if (icon) icon.innerHTML = iconSvg;
      if (label) label.textContent = isDark ? 'نهاري' : 'ليلي';
      btn.setAttribute('title', isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي');
      btn.setAttribute('aria-label', isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي');
    });
  }

  function toggle() {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (e) {
      // تجاهل
    }
    applyTheme(next);
  }

  // تطبيق فوري قبل اكتمال الرسم لمنع أي وميض أبيض
  applyTheme(getSavedTheme());

  document.addEventListener('DOMContentLoaded', () => {
    applyTheme(getSavedTheme());
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', toggle);
    });
  });

  // مزامنة تلقائية إذا تغير الوضع في تبويب آخر (بين بوابة المريض ولوحة العيادات)
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY && (e.newValue === 'dark' || e.newValue === 'light')) {
      applyTheme(e.newValue);
    }
  });

  return { toggle, applyTheme, getSavedTheme };
})();
