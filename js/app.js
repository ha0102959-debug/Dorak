// المنطق الرئيسي لبوابة المريض في منصة Dorak (دورك) — مرتبط لحظياً بالمخزن المشترك

window.Dorak = window.Dorak || {};

(function () {
  let currentFilter = 'all';
  let searchQuery = '';
  let selectedClinicId = null;

  function showToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    const toastText = document.getElementById('toast-text');
    if (!toast || !toastText) return;

    toastText.textContent = message;
    toast.classList.remove('hidden', 'bg-slate-900', 'bg-emerald-600', 'bg-rose-600');
    if (type === 'error') {
      toast.classList.add('bg-rose-600');
    } else if (type === 'info') {
      toast.classList.add('bg-slate-900');
    } else {
      toast.classList.add('bg-emerald-600');
    }

    clearTimeout(window._dorakToastTimer);
    window._dorakToastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 3500);
  }

  function getClinicIconSvg(type) {
    const map = {
      heart: 'heart-pulse',
      baby: 'baby',
      sparkles: 'sparkles',
      eye: 'eye'
    };
    return window.Dorak.Icons.svg(map[type] || 'heart-pulse', 'w-6 h-6');
  }

  function updateSummaryStats() {
    const clinics = window.Dorak.clinics || [];
    const availableCount = clinics.filter((c) => c.status === 'available').length;
    const openCount = clinics.filter((c) => c.status === 'available' || c.status === 'moderate').length;
    const totalWaiting = clinics.reduce((sum, c) => sum + window.Dorak.Store.getWaitingCount(c), 0);

    const elOpen = document.getElementById('stat-open-clinics');
    const elQuiet = document.getElementById('stat-quiet-clinics');
    const elWaiting = document.getElementById('stat-total-waiting');
    const elAllCount = document.getElementById('filter-all-count');

    if (elOpen) elOpen.textContent = `${openCount} من ${clinics.length}`;
    if (elQuiet) elQuiet.textContent = availableCount;
    if (elWaiting) elWaiting.textContent = totalWaiting;
    if (elAllCount) elAllCount.textContent = clinics.length;
  }

  function renderActiveBooking() {
    const section = document.getElementById('active-booking-section');
    if (!section) return;

    const activeBooking = window.Dorak.Store.getActiveBooking();
    if (!activeBooking) {
      section.classList.add('hidden');
      section.innerHTML = '';
      return;
    }

    const clinic = window.Dorak.clinics.find((c) => c.id === activeBooking.clinicId);
    if (!clinic) {
      section.classList.add('hidden');
      return;
    }

    const ticket = clinic.queue.find(
      (q) => q.id === activeBooking.id || q.ticketNumber === activeBooking.ticketNumber
    );
    const ticketStatus = ticket ? ticket.status : 'waiting';

    // حالات انتهاء أو إلغاء الحجز من لوحة تحكم العيادة
    if (ticketStatus === 'cancelled' || ticketStatus === 'done') {
      const isDone = ticketStatus === 'done';
      section.classList.remove('hidden');
      section.innerHTML = `
        <div class="rounded-3xl ${
          isDone
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-rose-50 border-rose-200 text-rose-900'
        } border p-6 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-fade-up">
          <div>
            <div class="inline-flex items-center gap-2 text-sm font-black mb-1">
              ${isDone ? window.Dorak.Icons.svg('check-circle', 'w-4 h-4 text-emerald-600') : window.Dorak.Icons.svg('x-circle', 'w-4 h-4 text-rose-600')}
              <span>${isDone ? 'تم إتمام الكشف بنجاح' : 'تم إلغاء الحجز'}</span>
            </div>
            <p class="text-sm opacity-90">
              ${
                isDone
                  ? `نتمنى لك الشفاء العاجل يا ${activeBooking.patientName}. تم إنهاء دورك (#${activeBooking.ticketNumber}) في ${clinic.name}.`
                  : `تم إلغاء دورك (#${activeBooking.ticketNumber}) في ${clinic.name}. يمكنك الحجز مجدداً في أي عيادة متاحة.`
              }
            </p>
          </div>
          <button id="dismiss-booking-btn" type="button" class="px-5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-800 text-sm font-bold hover:bg-slate-50 transition cursor-pointer shrink-0">
            إغلاق التنبيه
          </button>
        </div>
      `;
      const dismissBtn = document.getElementById('dismiss-booking-btn');
      if (dismissBtn) {
        dismissBtn.addEventListener('click', () => {
          window.Dorak.Store.saveActiveBooking(null);
          renderAll();
        });
      }
      return;
    }

    const isMyTurn = ticketStatus === 'in_progress';
    const isPostponed = ticketStatus === 'postponed';
    const peopleAhead = isMyTurn
      ? 0
      : window.Dorak.Store.getPeopleAheadOfTicket(clinic, activeBooking.id || activeBooking.ticketNumber);
    const avgMinutes = window.Dorak.Store.getAvgMinutes(clinic);
    const hasSomeoneInside = clinic.queue.some((q) => q.status === 'in_progress');
    const estMinutes = isMyTurn
      ? 0
      : Math.round((hasSomeoneInside ? avgMinutes * 0.5 : 0) + peopleAhead * avgMinutes);

    const initialAhead = Math.max(1, activeBooking.initialAhead || 1);
    const progressPct = isMyTurn
      ? 100
      : Math.min(95, Math.max(12, Math.round(((initialAhead - peopleAhead) / initialAhead) * 100)));

    let badgeClass = 'bg-teal-500/20 text-teal-200 border border-teal-400/30';
    let badgeDot = 'bg-teal-400';
    let badgeText = 'تتبع مباشر لدورك في الطابور (متصل بلوحة العيادة)';

    if (isMyTurn) {
      badgeClass = 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30';
      badgeDot = 'bg-emerald-400';
      badgeText = 'دورك الآن — تفضل بالدخول إلى العيادة';
    } else if (isPostponed) {
      badgeClass = 'bg-amber-500/20 text-amber-200 border border-amber-400/30';
      badgeDot = 'bg-amber-400';
      badgeText = 'تم تأجيل دورك مؤقتاً من الاستقبال — سيتم نداؤك قريباً';
    }

    section.classList.remove('hidden');
    section.innerHTML = `
      <div class="glass-dark rounded-3xl text-white p-6 md:p-7 animate-fade-up">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div class="space-y-2">
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold ${badgeClass}">
              <span class="w-2 h-2 rounded-full ${badgeDot} live-dot"></span>
              ${badgeText}
            </div>
            <h2 class="text-xl md:text-2xl font-extrabold">
              ${clinic.name} <span class="text-teal-300 font-semibold text-base">(${clinic.doctor})</span>
            </h2>
            <p class="text-slate-300 text-sm flex flex-wrap items-center gap-2">
              <span>المريض: <span class="text-white font-semibold">${activeBooking.patientName}</span></span>
              <span>•</span>
              <span>العنوان: ${clinic.location}</span>
              <span>•</span>
              <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                activeBooking.paymentMethod === 'online'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                  : 'bg-white/10 text-slate-200 border border-white/15'
              }">
                ${window.Dorak.Icons.svg(activeBooking.paymentMethod === 'online' ? 'credit-card' : 'banknote', 'w-3.5 h-3.5')}
                <span>${activeBooking.paymentMethod === 'online' ? 'مدفوع أونلاين' : 'الدفع في الاستقبال'}</span>
              </span>
            </p>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 lg:max-w-2xl">
            <div class="rounded-2xl bg-white/10 backdrop-blur-sm p-3.5 text-center border border-white/10">
              <div class="text-xs text-slate-300 mb-1">رقم دورك</div>
              <div class="text-2xl md:text-3xl font-black text-[#10B981]">#${activeBooking.ticketNumber}</div>
            </div>
            <div class="rounded-2xl bg-white/10 backdrop-blur-sm p-3.5 text-center border border-white/10">
              <div class="text-xs text-slate-300 mb-1">بالداخل الآن</div>
              <div class="text-xl md:text-2xl font-extrabold text-white">#${clinic.currentTicket}</div>
              <div class="text-[11px] text-teal-200 truncate mt-0.5">${clinic.currentPatient}</div>
            </div>
            <div class="rounded-2xl bg-white/10 backdrop-blur-sm p-3.5 text-center border border-white/10">
              <div class="text-xs text-slate-300 mb-1">فاضلك كام واحد</div>
              <div class="text-2xl md:text-3xl font-extrabold text-white">${isMyTurn ? '0' : peopleAhead}</div>
              <div class="text-[11px] text-slate-300 mt-0.5">${isMyTurn ? 'ادخل الآن' : peopleAhead === 0 ? 'أنت التالي!' : 'قبلك في الدور'}</div>
            </div>
            <div class="rounded-2xl bg-white/10 backdrop-blur-sm p-3.5 text-center border border-white/10">
              <div class="text-xs text-slate-300 mb-1">الوقت المتوقع</div>
              <div class="text-2xl md:text-3xl font-extrabold text-amber-300">${isMyTurn ? 'الآن' : `~${estMinutes} د`}</div>
              <div class="text-[11px] text-slate-300 mt-0.5">سرعة الطابور: ${avgMinutes} د/مريض</div>
            </div>
          </div>
        </div>

        <!-- شريط التقدم وأزرار التحكم -->
        <div class="mt-6 pt-5 border-t border-white/10 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div class="flex-1">
            <div class="flex justify-between text-xs text-slate-300 mb-1.5">
              <span>تقدمك في الطابور</span>
              <span class="font-bold text-teal-300">${progressPct}%</span>
            </div>
            <div class="w-full h-2.5 bg-white/10 rounded-full overflow-hidden">
              <div class="h-full bg-gradient-to-l from-[#10B981] to-[#0D9488] rounded-full transition-all duration-500" style="width: ${progressPct}%"></div>
            </div>
          </div>

          <div class="flex items-center gap-2.5">
            ${
              !isMyTurn
                ? `<button id="simulate-next-btn" type="button" class="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-bold transition cursor-pointer shadow-md">
                    ${window.Dorak.Icons.svg('zap', 'w-4 h-4')}
                    <span>محاكاة دخول المريض التالي</span>
                  </button>`
                : `<button id="finish-visit-btn" type="button" class="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-sm font-bold transition cursor-pointer shadow-md">
                    ${window.Dorak.Icons.svg('check-circle', 'w-4 h-4')}
                    <span>إنهاء الكشف</span>
                  </button>`
            }
            <button id="cancel-booking-btn" type="button" class="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-rose-500/80 text-white text-sm font-semibold transition cursor-pointer">
              إلغاء الحجز
            </button>
          </div>
        </div>
      </div>
    `;

    const simBtn = document.getElementById('simulate-next-btn');
    if (simBtn) {
      simBtn.addEventListener('click', () => {
        const res = window.Dorak.Store.callNextPatient(clinic.id);
        if (res.ok && res.called) {
          showToast(`تحرك الطابور! بالداخل الآن رقم #${res.called.ticketNumber}`, 'info');
        }
      });
    }

    const finishBtn = document.getElementById('finish-visit-btn');
    if (finishBtn) {
      finishBtn.addEventListener('click', () => {
        window.Dorak.Store.callNextPatient(clinic.id);
        window.Dorak.Store.saveActiveBooking(null);
        renderAll();
        showToast('تم إنهاء الكشف بنجاح، نتمنى لك الشفاء العاجل.');
      });
    }

    const cancelBtn = document.getElementById('cancel-booking-btn');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        if (ticket) {
          window.Dorak.Store.cancelTicket(clinic.id, ticket.id);
        }
        window.Dorak.Store.saveActiveBooking(null);
        renderAll();
        showToast('تم إلغاء حجزك وتحديث قائمة العيادة.', 'info');
      });
    }
  }

  function renderClinics() {
    const grid = document.getElementById('clinics-grid');
    const emptyState = document.getElementById('empty-state');
    if (!grid) return;

    const activeBooking = window.Dorak.Store.getActiveBooking();
    const filtered = (window.Dorak.clinics || []).filter((clinic) => {
      const matchesFilter = currentFilter === 'all' || clinic.status === currentFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        clinic.name.toLowerCase().includes(q) ||
        clinic.specialty.toLowerCase().includes(q) ||
        clinic.doctor.toLowerCase().includes(q) ||
        clinic.location.toLowerCase().includes(q);
      return matchesFilter && matchesSearch;
    });

    if (filtered.length === 0) {
      grid.innerHTML = '';
      if (emptyState) emptyState.classList.remove('hidden');
      return;
    }

    if (emptyState) emptyState.classList.add('hidden');

    grid.innerHTML = filtered
      .map((clinic) => {
        const meta = window.Dorak.STATUS_META[clinic.status];
        const waiting = window.Dorak.Store.getWaitingCount(clinic);
        const avg = window.Dorak.Store.getAvgMinutes(clinic);
        const estWait = window.Dorak.Store.getEstimatedWaitForNewBooking(clinic);
        const activeTicket =
          activeBooking && activeBooking.clinicId === clinic.id
            ? clinic.queue.find((q) => q.id === activeBooking.id)
            : null;
        const isBookedHere =
          activeTicket && (activeTicket.status === 'waiting' || activeTicket.status === 'in_progress' || activeTicket.status === 'postponed');

        return `
          <article class="glass-card glass-card-hover rounded-3xl p-6 flex flex-col justify-between">
            <div>
              <!-- رأس البطاقة: الأيقونة + حالة العيادة -->
              <div class="flex items-start justify-between gap-3 mb-4">
                <div class="flex items-center gap-3">
                  <div class="w-12 h-12 rounded-2xl ${
                    clinic.status === 'closed' ? 'bg-slate-100 text-slate-400' : 'bg-teal-50 text-[#0D9488]'
                  } flex items-center justify-center shrink-0">
                    ${getClinicIconSvg(clinic.icon)}
                  </div>
                  <div>
                    <span class="inline-block text-xs font-bold text-[#0D9488] bg-teal-50 px-2.5 py-0.5 rounded-lg mb-1">
                      ${clinic.specialty}
                    </span>
                    <h3 class="text-lg font-extrabold text-[#0F172A] leading-snug">${clinic.name}</h3>
                  </div>
                </div>

                <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border shrink-0 ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}">
                  ${window.Dorak.Icons.statusDot(clinic.status)}
                  <span>${meta.label}</span>
                </span>
              </div>

              <!-- الطبيب والموقع -->
              <div class="space-y-1.5 text-sm text-slate-600 mb-5">
                <div class="flex items-center gap-2 font-semibold text-slate-800">
                  <span class="text-[#0D9488]">${window.Dorak.Icons.svg('stethoscope', 'w-4 h-4')}</span>
                  <span>${clinic.doctor}</span>
                  <span class="inline-flex items-center gap-1 text-xs font-semibold text-amber-500 mr-auto">
                    ${window.Dorak.Icons.svg('star', 'w-3.5 h-3.5')}
                    <span>${clinic.rating}</span>
                  </span>
                </div>
                <div class="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span class="inline-flex items-center gap-1.5 min-w-0">
                    ${window.Dorak.Icons.svg('map-pin', 'w-3.5 h-3.5 text-slate-400')}
                    <span class="truncate">${clinic.location}</span>
                  </span>
                  <div class="inline-flex items-center gap-2 shrink-0">
                    <a
                      href="${clinic.mapsUrl}"
                      target="_blank"
                      rel="noopener"
                      class="inline-flex items-center gap-1 text-[11px] font-bold text-[#0D9488] hover:underline"
                      title="عرض موقع العيادة على خرائط جوجل"
                    >
                      <span>الخريطة</span>
                      ${window.Dorak.Icons.svg('external-link', 'w-3 h-3')}
                    </a>
                    <span class="text-slate-300">•</span>
                    <span class="font-bold text-slate-700">${clinic.distanceKm} كم</span>
                  </div>
                </div>
              </div>

              <!-- صندوق الطابور اللحظي -->
              ${
                clinic.status === 'pending'
                  ? `<div class="rounded-2xl bg-amber-50/75 border border-amber-200 p-4 text-center mb-5">
                      <div class="text-sm font-bold text-amber-800 mb-1">هذه العيادة قيد المراجعة من إدارة Dorak</div>
                      <div class="text-xs text-amber-700">سيتم تفعيل استقبال الحجوزات فور اعتماد العيادة</div>
                    </div>`
                  : clinic.status === 'suspended'
                  ? `<div class="rounded-2xl bg-rose-50/75 border border-rose-200 p-4 text-center mb-5">
                      <div class="text-sm font-bold text-rose-800 mb-1">العيادة موقوفة مؤقتاً من الإدارة</div>
                      <div class="text-xs text-rose-700">الحجز غير متاح حالياً لهذه العيادة</div>
                    </div>`
                  : clinic.status === 'closed'
                  ? `<div class="glass-sub rounded-2xl p-4 text-center mb-5">
                      <div class="text-sm font-bold text-slate-700 mb-1">الحجز مغلق أو مكتمل لهذا اليوم</div>
                      <div class="text-xs text-slate-600">مواعيد العمل القادمة: ${clinic.workingHours}</div>
                    </div>`
                  : `<div class="glass-sub rounded-2xl p-4 mb-5">
                      <div class="grid grid-cols-3 gap-2 text-center divide-x divide-x-reverse divide-slate-200/80">
                        <div>
                          <div class="text-[11px] text-slate-600 mb-0.5">بالداخل الآن</div>
                          <div class="text-lg font-extrabold text-[#0F172A]">#${clinic.currentTicket}</div>
                          <div class="text-[11px] text-slate-600 truncate px-1">${clinic.currentPatient}</div>
                        </div>
                        <div>
                          <div class="text-[11px] text-slate-600 mb-0.5">في الانتظار</div>
                          <div class="text-lg font-extrabold text-[#0D9488]">${waiting}</div>
                          <div class="text-[11px] text-slate-600">${waiting === 1 ? 'مريض واحد' : 'مرضى'}</div>
                        </div>
                        <div>
                          <div class="text-[11px] text-slate-600 mb-0.5">الوقت المتوقع</div>
                          <div class="text-lg font-extrabold text-[#10B981]">~${estWait} د</div>
                          <div class="text-[11px] text-slate-600">سرعة ${avg} د/مريض</div>
                        </div>
                      </div>
                    </div>`
              }
            </div>

            <!-- التذييل: السعر وزر الحجز -->
            <div class="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
              <div>
                <div class="text-xs text-slate-400">سعر الكشف</div>
                <div class="text-base font-extrabold text-[#0F172A]">${clinic.price} <span class="text-xs font-semibold text-slate-500">ج.م</span></div>
              </div>

              ${
                clinic.status === 'pending'
                  ? `<button disabled class="px-5 py-2.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 text-sm font-bold cursor-not-allowed">
                      قيد المراجعة
                    </button>`
                  : clinic.status === 'suspended'
                  ? `<button disabled class="px-5 py-2.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-sm font-bold cursor-not-allowed">
                      موقوفة مؤقتاً
                    </button>`
                  : clinic.status === 'closed'
                  ? `<button disabled class="px-5 py-2.5 rounded-xl bg-slate-100 text-slate-400 text-sm font-bold cursor-not-allowed">
                      مغلق حالياً
                    </button>`
                  : isBookedHere
                  ? `<button type="button" onclick="document.getElementById('active-booking-section').scrollIntoView({behavior:'smooth'})" class="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-sm font-bold hover:bg-emerald-100 transition cursor-pointer">
                      ${window.Dorak.Icons.svg('check', 'w-4 h-4')}
                      <span>محجوز (#${activeBooking.ticketNumber})</span>
                    </button>`
                  : `<button type="button" data-book-clinic="${clinic.id}" class="px-5 py-2.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-bold shadow-sm hover:shadow-md transition cursor-pointer">
                      احجز دورك الآن
                    </button>`
              }
            </div>
          </article>
        `;
      })
      .join('');

    // ربط أزرار الحجز
    grid.querySelectorAll('[data-book-clinic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openBookingModal(btn.getAttribute('data-book-clinic'));
      });
    });
  }

  function syncPaymentUI() {
    const selectedMethod = document.querySelector('input[name="paymentMethod"]:checked');
    const isOnline = !selectedMethod || selectedMethod.value === 'online';
    const onlineBox = document.getElementById('online-payment-options');
    const submitBtn = document.getElementById('booking-submit-btn');
    const priceLabel = document.getElementById('modal-price-label');

    if (onlineBox) onlineBox.classList.toggle('hidden', !isOnline);
    if (priceLabel) {
      priceLabel.textContent = isOnline
        ? 'إجمالي سعر الكشف (دفع أونلاين فوري):'
        : 'إجمالي سعر الكشف (يُدفع كاش في الاستقبال):';
    }
    if (submitBtn) {
      submitBtn.textContent = isOnline
        ? 'تأكيد الدفع الأونلاين وحجز الدور'
        : 'تأكيد الحجز (الدفع في الاستقبال)';
    }
  }

  function openBookingModal(clinicId) {
    const clinic = window.Dorak.clinics.find((c) => c.id === clinicId);
    if (!clinic || !clinic.isOpen) return;

    selectedClinicId = clinicId;
    const modal = document.getElementById('booking-modal');
    const nextTicket = clinic.lastTicket + 1;
    const waiting = window.Dorak.Store.getWaitingCount(clinic);
    const estWait = window.Dorak.Store.getEstimatedWaitForNewBooking(clinic);

    document.getElementById('modal-clinic-name').textContent = clinic.name;
    document.getElementById('modal-doctor-name').textContent = `${clinic.doctor} • ${clinic.location}`;
    document.getElementById('modal-next-ticket').textContent = `#${nextTicket}`;
    document.getElementById('modal-ahead-count').textContent = `${waiting} مرضى`;
    document.getElementById('modal-est-wait').textContent = `~${estWait} دقيقة`;
    document.getElementById('modal-price').textContent = `${clinic.price} ج.م`;

    // تعبئة بيانات المريض تلقائياً إذا كان مسجل دخول
    const currentUser = window.Dorak.Auth ? window.Dorak.Auth.getCurrentUser() : null;
    const nameInput = document.getElementById('patient-name-input');
    const phoneInput = document.getElementById('patient-phone-input');
    if (currentUser && currentUser.role === 'patient') {
      if (nameInput && !nameInput.value) nameInput.value = currentUser.name || '';
      if (phoneInput && !phoneInput.value) phoneInput.value = currentUser.phone || '';
    }

    syncPaymentUI();
    modal.classList.remove('hidden');
    setTimeout(() => {
      if (nameInput) nameInput.focus();
    }, 80);
  }

  function closeBookingModal() {
    const modal = document.getElementById('booking-modal');
    if (modal) modal.classList.add('hidden');
    selectedClinicId = null;
  }

  function handleBookingSubmit(e) {
    e.preventDefault();
    const clinic = window.Dorak.clinics.find((c) => c.id === selectedClinicId);
    if (!clinic || !clinic.isOpen) {
      showToast('عذراً، تم إغلاق الحجز في هذه العيادة للتو.', 'error');
      closeBookingModal();
      return;
    }

    const nameInput = document.getElementById('patient-name-input');
    const phoneInput = document.getElementById('patient-phone-input');
    const patientName = nameInput.value.trim();
    const patientPhone = phoneInput.value.trim();

    if (!patientName || !patientPhone) {
      showToast('من فضلك أدخل اسم المريض ورقم الموبايل.', 'error');
      return;
    }

    const paymentMethodInput = document.querySelector('input[name="paymentMethod"]:checked');
    const onlineChannelInput = document.querySelector('input[name="onlineChannel"]:checked');
    const paymentMethod = paymentMethodInput ? paymentMethodInput.value : 'cash';
    const onlineChannel = onlineChannelInput ? onlineChannelInput.value : 'بطاقة بنكية';

    const booking = window.Dorak.Store.addBooking(clinic.id, patientName, patientPhone, {
      paymentMethod,
      onlineChannel
    });
    if (!booking) {
      showToast('تعذر إتمام الحجز حالياً.', 'error');
      return;
    }

    closeBookingModal();
    e.target.reset();
    syncPaymentUI();
    renderAll();

    if (paymentMethod === 'online') {
      showToast(`تم تأكيد الدفع الأونلاين (${clinic.price} ج.م عبر ${onlineChannel}) وحجز دورك #${booking.ticketNumber}.`);
    } else {
      showToast(`تم تأكيد حجزك بنجاح! رقم دورك #${booking.ticketNumber} (الدفع في الاستقبال).`);
    }
    const tracker = document.getElementById('active-booking-section');
    if (tracker) tracker.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderAll() {
    updateSummaryStats();
    renderActiveBooking();
    renderClinics();
  }

  function init() {
    // الاستماع لأي تحديث لحظي من لوحة تحكم العيادات
    window.Dorak.Store.subscribe(() => {
      renderAll();
    });

    // الفلاتر
    const filterButtons = document.querySelectorAll('[data-filter]');
    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        currentFilter = btn.getAttribute('data-filter');
        filterButtons.forEach((b) => {
          b.classList.remove('bg-[#0F172A]', 'text-white', 'shadow-sm');
          b.classList.add('bg-white', 'text-slate-600', 'border', 'border-slate-200');
        });
        btn.classList.remove('bg-white', 'text-slate-600', 'border', 'border-slate-200');
        btn.classList.add('bg-[#0F172A]', 'text-white', 'shadow-sm');
        renderClinics();
      });
    });

    // البحث
    const searchInput = document.getElementById('clinic-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value;
        renderClinics();
      });
    }

    // نافذة الحجز وطريقة الدفع
    const bookingForm = document.getElementById('booking-form');
    if (bookingForm) bookingForm.addEventListener('submit', handleBookingSubmit);
    document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
      radio.addEventListener('change', syncPaymentUI);
    });

    const closeModalBtn = document.getElementById('close-modal-btn');
    const modalBackdrop = document.getElementById('modal-backdrop');
    if (closeModalBtn) closeModalBtn.addEventListener('click', closeBookingModal);
    if (modalBackdrop) modalBackdrop.addEventListener('click', closeBookingModal);

    // تشغيل مساعد دورك الذكي
    if (window.Dorak.AIAssistant) {
      window.Dorak.AIAssistant.init();
    }

    renderAll();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
