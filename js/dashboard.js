// منطق لوحة تحكم العيادات والمراكز الطبية في منصة Dorak (دورك)

window.Dorak = window.Dorak || {};

(function () {
  const SESSION_CLINIC_KEY = 'dorak_selected_clinic_id';
  let activeClinicId = null;
  let activeQueueTab = 'active'; // active | history
  let knownTicketIds = new Set();

  function showToast(message, type = 'success') {
    const toast = document.getElementById('dash-toast');
    const textEl = document.getElementById('dash-toast-text');
    if (!toast || !textEl) return;

    textEl.textContent = message;
    toast.classList.remove('hidden', 'bg-slate-900', 'bg-emerald-600', 'bg-rose-600', 'bg-amber-600');
    if (type === 'error') toast.classList.add('bg-rose-600');
    else if (type === 'warning') toast.classList.add('bg-amber-600');
    else if (type === 'info') toast.classList.add('bg-slate-900');
    else toast.classList.add('bg-emerald-600');

    clearTimeout(window._dashToastTimer);
    window._dashToastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 3800);
  }

  function getSelectedClinic() {
    if (!activeClinicId) return null;
    return (window.Dorak.clinics || []).find((c) => c.id === activeClinicId) || null;
  }

  function syncKnownTickets(clinic) {
    knownTicketIds = new Set((clinic && clinic.queue ? clinic.queue : []).map((q) => q.id));
  }

  function detectNewBookings(clinic) {
    if (!clinic || !clinic.queue) return;
    const newItems = clinic.queue.filter(
      (q) => !knownTicketIds.has(q.id) && (q.status === 'waiting' || q.status === 'in_progress')
    );
    if (newItems.length > 0) {
      const latest = newItems[newItems.length - 1];
      showToast(`حجز جديد وصل الآن: ${latest.patientName} — رقم #${latest.ticketNumber}`);
    }
    syncKnownTickets(clinic);
  }

  function selectClinic(clinicId, isLockedClinicAccount = false) {
    activeClinicId = clinicId;
    try {
      sessionStorage.setItem(SESSION_CLINIC_KEY, clinicId);
    } catch (e) {
      // تجاهل
    }

    const clinic = getSelectedClinic();
    syncKnownTickets(clinic);

    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('dashboard-screen').classList.remove('hidden');

    // إذا كان مسجل دخول بحساب عيادة محدد، نخفي تبديل العيادات ليرى عيادته فقط
    if (isLockedClinicAccount) {
      document.getElementById('clinic-switcher').classList.add('hidden');
      document.getElementById('logout-clinic-btn').classList.add('hidden');
    } else {
      document.getElementById('clinic-switcher').classList.remove('hidden');
      document.getElementById('logout-clinic-btn').classList.remove('hidden');
    }

    renderSwitcher();
    renderDashboard();
  }

  function logoutClinic() {
    activeClinicId = null;
    try {
      sessionStorage.removeItem(SESSION_CLINIC_KEY);
    } catch (e) {
      // تجاهل
    }
    document.getElementById('dashboard-screen').classList.add('hidden');
    document.getElementById('clinic-switcher').classList.add('hidden');
    document.getElementById('logout-clinic-btn').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
    renderLoginCards();
  }

  function renderLoginCards() {
    const grid = document.getElementById('login-clinics-grid');
    if (!grid) return;

    grid.innerHTML = (window.Dorak.clinics || [])
      .map((clinic) => {
        const meta = window.Dorak.STATUS_META[clinic.status];
        const waiting = window.Dorak.Store.getWaitingCount(clinic);
        return `
          <div class="glass-card glass-card-hover rounded-3xl p-6 flex flex-col justify-between gap-4">
            <div>
              <div class="flex items-start justify-between gap-2 mb-3">
                <span class="text-xs font-bold text-[#0D9488] bg-teal-50 px-2.5 py-0.5 rounded-lg">${clinic.specialty}</span>
                <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}">
                  ${window.Dorak.Icons.statusDot(clinic.status)}
                  <span>${meta.label}</span>
                </span>
              </div>
              <h2 class="text-lg font-black text-[#0F172A]">${clinic.name}</h2>
              <p class="text-sm text-slate-600 mt-0.5">${clinic.doctor} • ${clinic.location}</p>
              <div class="mt-3 flex items-center gap-4 text-xs text-slate-500">
                <span class="inline-flex items-center gap-1.5">${window.Dorak.Icons.svg('users', 'w-3.5 h-3.5 text-[#0D9488]')} في الانتظار: <strong class="text-slate-800">${waiting}</strong></span>
                <span class="inline-flex items-center gap-1.5">${window.Dorak.Icons.svg('calendar', 'w-3.5 h-3.5 text-[#0D9488]')} حجوزات اليوم: <strong class="text-slate-800">${clinic.stats.todayBookings}</strong></span>
              </div>
            </div>

            <button
              type="button"
              data-select-clinic="${clinic.id}"
              class="w-full py-2.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-extrabold transition cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <span>دخول لوحة تحكم العيادة</span>
              ${window.Dorak.Icons.svg('arrow-left', 'w-4 h-4')}
            </button>
          </div>
        `;
      })
      .join('');

    grid.querySelectorAll('[data-select-clinic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectClinic(btn.getAttribute('data-select-clinic'));
      });
    });
  }

  function renderSwitcher() {
    const switcher = document.getElementById('clinic-switcher');
    if (!switcher) return;

    switcher.innerHTML = (window.Dorak.clinics || [])
      .map(
        (c) =>
          `<option value="${c.id}" ${c.id === activeClinicId ? 'selected' : ''}>${c.name}</option>`
      )
      .join('');
  }

  function getTicketStatusBadge(status) {
    const map = {
      in_progress:
        '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 live-dot"></span>بالداخل الآن</span>',
      waiting:
        '<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-sky-50 text-sky-700 border border-sky-200">في الانتظار</span>',
      postponed:
        '<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">مؤجّل</span>',
      done:
        '<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600">تم الكشف</span>',
      cancelled:
        '<span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">ملغي</span>'
    };
    return map[status] || map.waiting;
  }

  function getPaymentBadge(item) {
    if (item.paymentMethod === 'online') {
      return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
        ${window.Dorak.Icons.svg('credit-card', 'w-3.5 h-3.5')}
        <span>مدفوع أونلاين</span>
      </span>`;
    }
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
      ${window.Dorak.Icons.svg('banknote', 'w-3.5 h-3.5 text-slate-500')}
      <span>كاش في الاستقبال</span>
    </span>`;
  }

  function formatMoney(num) {
    return Number(num || 0).toLocaleString('en-US', { maximumFractionDigits: 1 });
  }

  function renderFinancials(clinic) {
    const fin = window.Dorak.Store.getClinicFinancials(clinic);

    document.getElementById('fin-total-gross').textContent = formatMoney(fin.totalGross);
    document.getElementById('fin-gross-breakdown').textContent = `أونلاين ${formatMoney(fin.onlineGross)} + كاش ${formatMoney(fin.cashGross)} ج.م`;
    document.getElementById('fin-online-gross').textContent = formatMoney(fin.onlineGross);
    document.getElementById('fin-commission').textContent = formatMoney(fin.totalCommission);

    const settlementTitle = document.getElementById('fin-settlement-title');
    const settlementVal = document.getElementById('fin-settlement-value');
    const settlementSub = document.getElementById('fin-settlement-sub');

    if (fin.settlementAmount >= 0) {
      settlementTitle.textContent = 'صافي مستحق للعيادة من Dorak';
      settlementVal.textContent = formatMoney(fin.settlementAmount);
      settlementVal.className = 'text-2xl sm:text-3xl font-black text-[#0D9488]';
    } else {
      settlementTitle.textContent = 'مطلوب تسويته لمنصة Dorak';
      settlementVal.textContent = formatMoney(Math.abs(fin.settlementAmount));
      settlementVal.className = 'text-2xl sm:text-3xl font-black text-rose-600';
    }
    settlementSub.textContent = `صافي أرباح العيادة الكلي (بعد العمولة): ${formatMoney(fin.clinicNetEarnings)} ج.م`;

    const countEl = document.getElementById('fin-tx-count');
    if (countEl) countEl.textContent = `${fin.transactions.length} عملية`;

    const tbody = document.getElementById('fin-tx-tbody');
    const emptyEl = document.getElementById('fin-tx-empty');
    if (!tbody) return;

    if (fin.transactions.length === 0) {
      tbody.innerHTML = '';
      if (emptyEl) emptyEl.classList.remove('hidden');
      return;
    }

    if (emptyEl) emptyEl.classList.add('hidden');
    tbody.innerHTML = fin.transactions
      .slice(0, 8)
      .map((tx) => {
        const isCancelled = tx.status === 'cancelled';
        return `
          <tr class="${isCancelled ? 'opacity-60' : 'hover:bg-slate-50/70'} transition">
            <td class="py-3 px-5">
              <div class="font-bold text-slate-800">${tx.patientName}</div>
              <div class="text-[11px] text-slate-500">رقم الدور #${tx.ticketNumber}</div>
            </td>
            <td class="py-3 px-5 font-extrabold text-[#0F172A] ${isCancelled ? 'line-through' : ''}">
              ${formatMoney(tx.amount)} ج.م
            </td>
            <td class="py-3 px-5">${getPaymentBadge(tx)}</td>
            <td class="py-3 px-5 font-bold text-amber-600">
              ${isCancelled ? '0 ج.م' : `${formatMoney(tx.commission)} ج.م`}
            </td>
            <td class="py-3 px-5 font-extrabold text-[#0D9488]">
              ${isCancelled ? '0 ج.م' : `${formatMoney(tx.netClinic)} ج.م`}
            </td>
            <td class="py-3 px-5">
              ${
                isCancelled
                  ? '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">ملغي</span>'
                  : '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">مؤكد</span>'
              }
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderDashboard() {
    const clinic = getSelectedClinic();
    if (!clinic) return;

    const meta = window.Dorak.STATUS_META[clinic.status];
    const waitingCount = window.Dorak.Store.getWaitingCount(clinic);
    const avgMinutes = window.Dorak.Store.getAvgMinutes(clinic);
    const currentTicketObj = clinic.queue.find((q) => q.status === 'in_progress');

    // ترويسة العيادة
    document.getElementById('dash-clinic-specialty').textContent = clinic.specialty;
    document.getElementById('dash-clinic-name').textContent = clinic.name;
    document.getElementById('dash-clinic-meta').innerHTML = `
      <span>${clinic.doctor} • ${clinic.location} • الكشف: ${clinic.price} ج.م</span>
      <a href="${clinic.mapsUrl}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-xs font-bold text-[#0D9488] hover:underline mr-2">
        ${window.Dorak.Icons.svg('map-pin', 'w-3.5 h-3.5')}
        <span>عرض على خرائط جوجل</span>
      </a>
    `;

    const badge = document.getElementById('dash-clinic-status-badge');
    badge.className = `inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-bold border ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}`;
    badge.innerHTML = `${window.Dorak.Icons.statusDot(clinic.status)}<span>${meta.label}</span>`;

    // زر فتح / إغلاق الحجز
    const toggleBtn = document.getElementById('toggle-booking-btn');
    if (clinic.approvalStatus === 'pending') {
      toggleBtn.className =
        'px-5 py-3 rounded-2xl bg-amber-50 text-amber-700 border border-amber-200 font-extrabold text-sm cursor-not-allowed inline-flex items-center gap-2';
      toggleBtn.innerHTML = `${window.Dorak.Icons.svg('clock', 'w-4 h-4')}<span>بانتظار موافقة الإدارة</span>`;
      toggleBtn.disabled = true;
    } else if (clinic.approvalStatus === 'suspended') {
      toggleBtn.className =
        'px-5 py-3 rounded-2xl bg-rose-50 text-rose-700 border border-rose-200 font-extrabold text-sm cursor-not-allowed inline-flex items-center gap-2';
      toggleBtn.innerHTML = `${window.Dorak.Icons.svg('ban', 'w-4 h-4')}<span>العيادة موقوفة من الإدارة</span>`;
      toggleBtn.disabled = true;
    } else if (clinic.isOpen) {
      toggleBtn.disabled = false;
      toggleBtn.className =
        'px-5 py-3 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold text-sm transition cursor-pointer inline-flex items-center gap-2';
      toggleBtn.innerHTML = `${window.Dorak.Icons.svg('lock', 'w-4 h-4')}<span>إغلاق الحجز الآن</span>`;
    } else {
      toggleBtn.disabled = false;
      toggleBtn.className =
        'px-5 py-3 rounded-2xl bg-[#10B981] hover:bg-emerald-600 text-white font-extrabold text-sm shadow-sm transition cursor-pointer inline-flex items-center gap-2';
      toggleBtn.innerHTML = `${window.Dorak.Icons.svg('unlock', 'w-4 h-4')}<span>فتح الحجز الآن</span>`;
    }

    // بطاقات الإحصائيات
    document.getElementById('kpi-today-bookings').textContent = clinic.stats.todayBookings;
    document.getElementById('kpi-month-bookings').textContent = clinic.stats.monthBookings;
    document.getElementById('kpi-waiting-now').textContent = waitingCount;
    document.getElementById('kpi-cancelled-today').textContent = clinic.stats.cancelledToday;
    document.getElementById('kpi-avg-duration').textContent = avgMinutes;

    // المريض الحالي بالداخل
    const postponeCurrentBtn = document.getElementById('postpone-current-btn');
    const cancelCurrentBtn = document.getElementById('cancel-current-btn');
    if (currentTicketObj) {
      document.getElementById('current-ticket-badge').textContent = `#${currentTicketObj.ticketNumber}`;
      document.getElementById('current-patient-name').textContent = currentTicketObj.patientName;
      document.getElementById('current-patient-phone').textContent = `موبايل: ${currentTicketObj.phone || 'غير مسجل'}`;
      postponeCurrentBtn.disabled = false;
      cancelCurrentBtn.disabled = false;
      postponeCurrentBtn.classList.remove('opacity-40', 'cursor-not-allowed');
      cancelCurrentBtn.classList.remove('opacity-40', 'cursor-not-allowed');
    } else {
      document.getElementById('current-ticket-badge').textContent = '#—';
      document.getElementById('current-patient-name').textContent = 'لا يوجد مريض داخل الغرفة حالياً';
      document.getElementById('current-patient-phone').textContent =
        waitingCount > 0 ? 'اضغط "نداء التالي" لإدخال المريض القادم' : 'قائمة الانتظار فارغة حالياً';
      postponeCurrentBtn.disabled = true;
      cancelCurrentBtn.disabled = true;
      postponeCurrentBtn.classList.add('opacity-40', 'cursor-not-allowed');
      cancelCurrentBtn.classList.add('opacity-40', 'cursor-not-allowed');
    }

    // تحديث قسم المحفظة والتسويات المالية + الرسوم البيانية التفاعلية
    renderFinancials(clinic);
    if (window.Dorak.Analytics) {
      window.Dorak.Analytics.render(clinic);
    }

    // جدول الطابور
    const tbody = document.getElementById('queue-table-body');
    const emptyState = document.getElementById('queue-empty-state');

    const rows =
      activeQueueTab === 'active'
        ? clinic.queue.filter((q) => q.status === 'in_progress' || q.status === 'waiting' || q.status === 'postponed')
        : clinic.queue.filter((q) => q.status === 'done' || q.status === 'cancelled').reverse();

    if (rows.length === 0) {
      tbody.innerHTML = '';
      emptyState.classList.remove('hidden');
      return;
    }

    emptyState.classList.add('hidden');
    tbody.innerHTML = rows
      .map((item) => {
        const isActive = item.status === 'in_progress' || item.status === 'waiting' || item.status === 'postponed';
        return `
          <tr class="${item.status === 'in_progress' ? 'bg-emerald-50/40' : 'hover:bg-slate-50/80'} transition">
            <td class="py-3.5 px-5 font-black text-base text-[#0F172A]">#${item.ticketNumber}</td>
            <td class="py-3.5 px-5 font-bold text-slate-800">${item.patientName}</td>
            <td class="py-3.5 px-5">${getPaymentBadge(item)}</td>
            <td class="py-3.5 px-5 text-slate-500 text-xs font-mono" dir="ltr">${item.phone || '—'}</td>
            <td class="py-3.5 px-5">${getTicketStatusBadge(item.status)}</td>
            <td class="py-3.5 px-5 text-left">
              ${
                isActive
                  ? `<div class="inline-flex items-center gap-1.5 flex-wrap justify-end">
                      ${
                        item.status !== 'in_progress'
                          ? `<button type="button" data-action="call" data-ticket-id="${item.id}" class="px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold transition cursor-pointer">
                              إدخال الآن
                            </button>`
                          : ''
                      }
                      ${
                        item.status !== 'postponed'
                          ? `<button type="button" data-action="postpone" data-ticket-id="${item.id}" class="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-bold transition cursor-pointer">
                              تأجيل
                            </button>`
                          : ''
                      }
                      <button type="button" data-action="cancel" data-ticket-id="${item.id}" class="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition cursor-pointer">
                        إلغاء
                      </button>
                    </div>`
                  : '<span class="text-xs text-slate-400">—</span>'
              }
            </td>
          </tr>
        `;
      })
      .join('');

    // ربط أزرار الصفوف
    tbody.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-action');
        const ticketId = btn.getAttribute('data-ticket-id');
        if (action === 'call') {
          window.Dorak.Store.callSpecificTicket(clinic.id, ticketId);
          showToast('تم نداء المريض وإدخاله الآن — تم التحديث في بوابة المريض!');
        } else if (action === 'postpone') {
          window.Dorak.Store.postponeTicket(clinic.id, ticketId);
          showToast('تم تأجيل دور المريض ونقله لآخر قائمة الانتظار.', 'warning');
        } else if (action === 'cancel') {
          window.Dorak.Store.cancelTicket(clinic.id, ticketId);
          showToast('تم إلغاء الحجز وتحديث الإحصائيات وبوابة المريض.', 'error');
        }
      });
    });
  }

  function handleResetDemo() {
    window.Dorak.Store.resetDemoData();
    const clinic = getSelectedClinic();
    if (clinic) syncKnownTickets(clinic);
    if (activeClinicId) {
      renderDashboard();
    } else {
      renderLoginCards();
    }
    showToast('تمت إعادة ضبط البيانات التجريبية بنجاح.', 'info');
  }

  function init() {
    // الاشتراك في التحديثات اللحظية القادمة من بوابة المريض
    window.Dorak.Store.subscribe(() => {
      if (activeClinicId) {
        const clinic = getSelectedClinic();
        detectNewBookings(clinic);
        renderDashboard();
      } else {
        renderLoginCards();
      }
    });

    // تبديل العيادة من القائمة المنسدلة
    const switcher = document.getElementById('clinic-switcher');
    if (switcher) {
      switcher.addEventListener('change', (e) => {
        selectClinic(e.target.value);
      });
    }

    // زر تغيير العيادة
    const logoutBtn = document.getElementById('logout-clinic-btn');
    if (logoutBtn) logoutBtn.addEventListener('click', logoutClinic);

    // زر فتح شاشة صالة الانتظار (TV Mode)
    const tvModeBtn = document.getElementById('open-tv-mode-btn');
    if (tvModeBtn) {
      tvModeBtn.addEventListener('click', () => {
        if (!activeClinicId) return;
        window.open(`tv.html?clinic=${encodeURIComponent(activeClinicId)}`, '_blank', 'noopener');
      });
    }

    // زر فتح / إغلاق الحجز
    const toggleBookingBtn = document.getElementById('toggle-booking-btn');
    if (toggleBookingBtn) {
      toggleBookingBtn.addEventListener('click', () => {
        if (!activeClinicId) return;
        const isNowOpen = window.Dorak.Store.toggleClinicOpen(activeClinicId);
        if (isNowOpen === null) {
          showToast('لا يمكن فتح الحجز قبل موافقة مدير منصة Dorak على العيادة.', 'warning');
          return;
        }
        showToast(
          isNowOpen
            ? 'تم فتح الحجز في العيادة — أصبحت متاحة الآن في بوابة المريض.'
            : 'تم إغلاق الحجز في العيادة — تظهر مغلقة الآن في بوابة المريض.',
          isNowOpen ? 'success' : 'error'
        );
      });
    }

    // زر نداء التالي
    const callNextBtn = document.getElementById('call-next-btn');
    if (callNextBtn) {
      callNextBtn.addEventListener('click', () => {
        if (!activeClinicId) return;
        const res = window.Dorak.Store.callNextPatient(activeClinicId);
        if (res.called) {
          showToast(`تم نداء رقم #${res.called.ticketNumber} (${res.called.patientName}) — تم التحديث لايف.`);
        } else {
          showToast(res.message || 'لا يوجد مرضى آخرون في الانتظار.', 'info');
        }
      });
    }

    // زر تأجيل المريض الحالي
    const postponeCurrentBtn = document.getElementById('postpone-current-btn');
    if (postponeCurrentBtn) {
      postponeCurrentBtn.addEventListener('click', () => {
        const clinic = getSelectedClinic();
        if (!clinic) return;
        const current = clinic.queue.find((q) => q.status === 'in_progress');
        if (!current) return;
        window.Dorak.Store.postponeTicket(clinic.id, current.id);
        showToast(`تم تأجيل رقم #${current.ticketNumber} وإدخال المريض التالي.`, 'warning');
      });
    }

    // زر إلغاء المريض الحالي
    const cancelCurrentBtn = document.getElementById('cancel-current-btn');
    if (cancelCurrentBtn) {
      cancelCurrentBtn.addEventListener('click', () => {
        const clinic = getSelectedClinic();
        if (!clinic) return;
        const current = clinic.queue.find((q) => q.status === 'in_progress');
        if (!current) return;
        window.Dorak.Store.cancelTicket(clinic.id, current.id);
        showToast(`تم إلغاء حجز رقم #${current.ticketNumber}.`, 'error');
      });
    }

    // تبويبات جدول الطابور
    const tabBtns = document.querySelectorAll('[data-queue-tab]');
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeQueueTab = btn.getAttribute('data-queue-tab');
        tabBtns.forEach((b) => {
          b.classList.remove('bg-[#0F172A]', 'text-white');
          b.classList.add('bg-slate-100', 'text-slate-600');
        });
        btn.classList.remove('bg-slate-100', 'text-slate-600');
        btn.classList.add('bg-[#0F172A]', 'text-white');
        renderDashboard();
      });
    });

    // نافذة إضافة حجز من الاستقبال
    const walkinModal = document.getElementById('walkin-modal');
    const openWalkinBtn = document.getElementById('open-walkin-btn');
    const closeWalkinBtn = document.getElementById('close-walkin-btn');
    const walkinBackdrop = document.getElementById('walkin-backdrop');
    const walkinForm = document.getElementById('walkin-form');

    function closeWalkin() {
      if (walkinModal) walkinModal.classList.add('hidden');
    }

    if (openWalkinBtn) {
      openWalkinBtn.addEventListener('click', () => {
        const clinic = getSelectedClinic();
        if (!clinic || !clinic.isOpen) {
          showToast('افتح الحجز أولاً لإضافة مريض جديد للطابور.', 'warning');
          return;
        }
        walkinModal.classList.remove('hidden');
        setTimeout(() => document.getElementById('walkin-name').focus(), 80);
      });
    }
    if (closeWalkinBtn) closeWalkinBtn.addEventListener('click', closeWalkin);
    if (walkinBackdrop) walkinBackdrop.addEventListener('click', closeWalkin);
    if (walkinForm) {
      walkinForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!activeClinicId) return;
        const name = document.getElementById('walkin-name').value.trim();
        const phone = document.getElementById('walkin-phone').value.trim();
        const payRadio = document.querySelector('input[name="walkinPayment"]:checked');
        const paymentMethod = payRadio ? payRadio.value : 'cash';
        if (!name || !phone) return;

        // إضافة الحجز بدون استبدال تذكرة المريض في بوابة المريض
        const previousPatientBooking = window.Dorak.Store.getActiveBooking();
        const created = window.Dorak.Store.addBooking(activeClinicId, name, phone, {
          paymentMethod,
          onlineChannel: 'بطاقة بنكية'
        });
        window.Dorak.Store.saveActiveBooking(previousPatientBooking);

        if (created) {
          syncKnownTickets(getSelectedClinic());
          showToast(`تمت إضافة ${name} للطابور برقم #${created.ticketNumber}`);
        }
        e.target.reset();
        closeWalkin();
        renderDashboard();
      });
    }

    // أزرار إعادة الضبط
    const resetLoginBtn = document.getElementById('reset-demo-login-btn');
    const resetDashBtn = document.getElementById('reset-demo-dash-btn');
    if (resetLoginBtn) resetLoginBtn.addEventListener('click', handleResetDemo);
    if (resetDashBtn) resetDashBtn.addEventListener('click', handleResetDemo);

    // أزرار فتح نافذة تسجيل الدخول / إنشاء حساب عيادة من شاشة اختيار العيادة
    const dashLoginBtn = document.getElementById('dash-open-login-btn');
    const dashRegBtn = document.getElementById('dash-open-register-clinic-btn');
    if (dashLoginBtn && window.Dorak.Auth) {
      dashLoginBtn.addEventListener('click', () => window.Dorak.Auth.openAuthModal('login'));
    }
    if (dashRegBtn && window.Dorak.Auth) {
      dashRegBtn.addEventListener('click', () => window.Dorak.Auth.openAuthModal('register', 'clinic'));
    }

    // الاستجابة لتسجيل الدخول أو الخروج من Auth
    if (window.Dorak.Auth) {
      window.Dorak.Auth.subscribe((user) => {
        if (user && user.role === 'clinic' && user.clinicId) {
          selectClinic(user.clinicId, true);
        } else if (!user) {
          logoutClinic();
        }
      });

      const currentUser = window.Dorak.Auth.getCurrentUser();
      if (currentUser && currentUser.role === 'clinic' && currentUser.clinicId) {
        if (window.Dorak.clinics.some((c) => c.id === currentUser.clinicId)) {
          selectClinic(currentUser.clinicId, true);
          return;
        }
      }
    }

    // استعادة العيادة المختارة في نفس الجلسة (للوضع التجريبي السريع)
    try {
      const savedId = sessionStorage.getItem(SESSION_CLINIC_KEY);
      if (savedId && window.Dorak.clinics.some((c) => c.id === savedId)) {
        selectClinic(savedId, false);
        return;
      }
    } catch (e) {
      // تجاهل
    }

    renderLoginCards();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
