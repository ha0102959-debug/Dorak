// منطق شاشة صالة الانتظار (TV Mode) في منصة Dorak (دورك)
// متصل لحظياً بـ localStorage / Shared State مع صوت تنبيه هادئ (Web Audio Chime)

window.Dorak = window.Dorak || {};

(function () {
  const SESSION_CLINIC_KEY = 'dorak_selected_clinic_id';
  let clinicId = null;
  let lastRenderedTicketId = null;
  let soundEnabled = true;
  let audioCtx = null;

  // قراءة العيادة المطلوبة من رابط الصفحة (?clinic=clinic-1) أو من الجلسة
  function resolveClinicId() {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get('clinic');
      if (fromUrl && window.Dorak.clinics.some((c) => c.id === fromUrl)) {
        return fromUrl;
      }
      const fromSession = sessionStorage.getItem(SESSION_CLINIC_KEY);
      if (fromSession && window.Dorak.clinics.some((c) => c.id === fromSession)) {
        return fromSession;
      }
    } catch (e) {
      // تجاهل
    }
    return window.Dorak.clinics && window.Dorak.clinics[0] ? window.Dorak.clinics[0].id : null;
  }

  // تشغيل صوت تنبيه طبي هادئ (Soft Chime) باستخدام Web Audio API بدون ملفات خارجية
  function ensureAudioContext() {
    if (!audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) audioCtx = new AudioCtx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playGentleChime() {
    if (!soundEnabled) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5 (نغمة استقبال هادئة)
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);

        gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.16, now + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.55);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.6);
      });
    } catch (e) {
      // تجاهل إذا منع المتصفح التشغيل التلقائي قبل أول نقرة
    }
  }

  function triggerCallHighlight() {
    const ring = document.getElementById('tv-current-ring');
    const banner = document.getElementById('tv-call-banner');

    if (ring) {
      ring.classList.remove('tv-call-flash');
      void ring.offsetWidth; // إعادة تشغيل الحركة
      ring.classList.add('tv-call-flash');
    }

    if (banner) {
      banner.classList.remove('hidden');
      clearTimeout(window._tvBannerTimer);
      window._tvBannerTimer = setTimeout(() => {
        banner.classList.add('hidden');
      }, 4500);
    }

    playGentleChime();
  }

  function updateClock() {
    const now = new Date();
    const clockEl = document.getElementById('tv-clock');
    const dateEl = document.getElementById('tv-date');
    if (clockEl) {
      clockEl.textContent = now.toLocaleTimeString('ar-EG', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
    }
    if (dateEl) {
      dateEl.textContent = now.toLocaleDateString('ar-EG', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      });
    }
  }

  function updateSoundButton() {
    const iconEl = document.getElementById('tv-sound-icon');
    const labelEl = document.getElementById('tv-sound-label');
    if (iconEl) {
      iconEl.innerHTML = window.Dorak.Icons.svg(soundEnabled ? 'volume-2' : 'volume-x', 'w-4 h-4');
    }
    if (labelEl) {
      labelEl.textContent = soundEnabled ? 'الصوت مفعّل' : 'صامت';
    }
  }

  function updateFullscreenButton() {
    const isFs = Boolean(document.fullscreenElement);
    const iconEl = document.getElementById('tv-fullscreen-icon');
    const labelEl = document.getElementById('tv-fullscreen-label');
    if (iconEl) {
      iconEl.innerHTML = window.Dorak.Icons.svg(isFs ? 'minimize' : 'maximize', 'w-4 h-4');
    }
    if (labelEl) {
      labelEl.textContent = isFs ? 'إنهاء ملء الشاشة' : 'ملء الشاشة';
    }
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  function renderTV() {
    const clinic = (window.Dorak.clinics || []).find((c) => c.id === clinicId);
    if (!clinic) return;

    const meta = window.Dorak.STATUS_META[clinic.status];
    const avgMinutes = window.Dorak.Store.getAvgMinutes(clinic);
    const currentObj = (clinic.queue || []).find((q) => q.status === 'in_progress');
    const upcoming = window.Dorak.Store.getWaitingQueue(clinic);

    // ترويسة العيادة
    document.getElementById('tv-clinic-name').textContent = clinic.name;
    document.getElementById('tv-doctor-name').textContent = clinic.doctor;
    document.getElementById('tv-clinic-specialty').textContent = clinic.specialty;

    const badge = document.getElementById('tv-status-badge');
    badge.className = `inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}`;
    badge.innerHTML = `${window.Dorak.Icons.statusDot(clinic.status)}<span>${meta.label}</span>`;

    // الرقم الحالي بالداخل
    const numEl = document.getElementById('tv-current-number');
    const patientEl = document.getElementById('tv-current-patient');
    const subEl = document.getElementById('tv-current-sub');

    if (currentObj) {
      numEl.textContent = `#${currentObj.ticketNumber}`;
      patientEl.textContent = currentObj.patientName;
      subEl.textContent = 'يرجى التوجه إلى غرفة الكشف الآن';

      if (lastRenderedTicketId !== null && lastRenderedTicketId !== currentObj.id) {
        triggerCallHighlight();
      }
      lastRenderedTicketId = currentObj.id;
    } else {
      numEl.textContent = '#—';
      patientEl.textContent = clinic.isOpen ? 'في انتظار المريض التالي' : 'الحجز مغلق حالياً';
      subEl.textContent = clinic.isOpen
        ? 'سيظهر الرقم التالي هنا فور النداء من الاستقبال'
        : `مواعيد العمل القادمة: ${clinic.workingHours}`;
      lastRenderedTicketId = 'none';
    }

    // الأرقام القادمة (أول 4 مرضى)
    const waitingPill = document.getElementById('tv-waiting-pill');
    if (waitingPill) waitingPill.textContent = `${upcoming.length} في الانتظار`;

    const avgEl = document.getElementById('tv-avg-minutes');
    if (avgEl) avgEl.textContent = `${avgMinutes} دقيقة`;

    const listEl = document.getElementById('tv-upcoming-list');
    const nextFour = upcoming.slice(0, 4);

    if (nextFour.length === 0) {
      listEl.innerHTML = `
        <div class="glass-sub rounded-2xl p-8 text-center">
          <div class="w-12 h-12 rounded-2xl bg-teal-50 text-[#0D9488] flex items-center justify-center mx-auto mb-3">
            ${window.Dorak.Icons.svg('check-circle', 'w-6 h-6')}
          </div>
          <div class="font-bold text-slate-700 text-sm">لا يوجد مرضى في الانتظار حالياً</div>
          <p class="text-xs text-slate-500 mt-1">الطابور هادئ ويمكن الحجز والدخول مباشرة</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = nextFour
      .map((item, idx) => {
        const isNextUp = idx === 0;
        const estMins = Math.round((currentObj ? avgMinutes * 0.5 : 0) + idx * avgMinutes);
        return `
          <div class="${
            isNextUp
              ? 'bg-teal-50/80 border-2 border-[#0D9488]/45 shadow-sm'
              : 'glass-sub border border-slate-200/70'
          } rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3 transition">
            <div class="flex items-center gap-3.5 min-w-0">
              <div class="${
                isNextUp
                  ? 'bg-[#0D9488] text-white'
                  : 'bg-slate-100 text-[#0F172A]'
              } w-14 h-12 rounded-xl flex items-center justify-center text-xl font-black shrink-0">
                #${item.ticketNumber}
              </div>
              <div class="min-w-0">
                <div class="font-extrabold text-base text-[#0F172A] truncate">${item.patientName}</div>
                <div class="text-xs text-slate-500 mt-0.5">
                  ${isNextUp ? 'استعد للدخول — أنت التالي مباشرة' : `متوقع بعد ~${estMins} دقيقة`}
                </div>
              </div>
            </div>

            <span class="${
              item.status === 'postponed'
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : isNextUp
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-sky-50 text-sky-700 border-sky-200'
            } px-2.5 py-1 rounded-full text-xs font-bold border shrink-0">
              ${item.status === 'postponed' ? 'مؤجّل' : isNextUp ? 'التالي' : 'في الانتظار'}
            </span>
          </div>
        `;
      })
      .join('');
  }

  function init() {
    clinicId = resolveClinicId();

    // تفعيل الصوت عند أول تفاعل للمستخدم مع الشاشة
    document.addEventListener('click', () => ensureAudioContext(), { once: true });

    updateSoundButton();
    updateFullscreenButton();
    updateClock();
    setInterval(updateClock, 1000);

    // زر الصوت (وعند التفعيل يشغل نغمة اختبار خفيفة)
    const soundBtn = document.getElementById('tv-sound-btn');
    if (soundBtn) {
      soundBtn.addEventListener('click', () => {
        soundEnabled = !soundEnabled;
        updateSoundButton();
        if (soundEnabled) playGentleChime();
      });
    }

    // زر ملء الشاشة
    const fsBtn = document.getElementById('tv-fullscreen-btn');
    if (fsBtn) fsBtn.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', updateFullscreenButton);

    // زر الخروج والعودة للوحة التحكم
    const exitBtn = document.getElementById('tv-exit-btn');
    if (exitBtn) {
      exitBtn.addEventListener('click', () => {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        window.location.href = 'dashboard.html';
      });
    }

    // الاستماع الفوري لأي تحديث من لوحة تحكم العيادة أو بوابة المريض
    window.Dorak.Store.subscribe(() => {
      renderTV();
    });

    renderTV();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
