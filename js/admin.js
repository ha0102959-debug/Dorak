// منطق لوحة تحكم المدير العام (Super Admin Panel) لمنصة Dorak (دورك)

window.Dorak = window.Dorak || {};

(function () {
  let clinicFilter = 'all'; // all | pending | approved | suspended

  function showToast(message, type = 'success') {
    const toast = document.getElementById('admin-toast');
    const textEl = document.getElementById('admin-toast-text');
    if (!toast || !textEl) return;

    textEl.textContent = message;
    toast.classList.remove('hidden', 'bg-slate-900', 'bg-emerald-600', 'bg-rose-600', 'bg-amber-600');
    if (type === 'error') toast.classList.add('bg-rose-600');
    else if (type === 'warning') toast.classList.add('bg-amber-600');
    else if (type === 'info') toast.classList.add('bg-slate-900');
    else toast.classList.add('bg-emerald-600');

    clearTimeout(window._adminToastTimer);
    window._adminToastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, 3600);
  }

  function formatMoney(num) {
    return Number(num || 0).toLocaleString('en-US', { maximumFractionDigits: 1 });
  }

  function getApprovalBadge(clinic) {
    if (clinic.approvalStatus === 'pending') {
      return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200"><span class="w-2 h-2 rounded-full bg-[#F59E0B] live-dot"></span>قيد المراجعة</span>';
    }
    if (clinic.approvalStatus === 'suspended') {
      return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200"><span class="w-2 h-2 rounded-full bg-[#EF4444]"></span>موقوفة مؤقتاً</span>';
    }
    return '<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"><span class="w-2 h-2 rounded-full bg-[#10B981]"></span>مفعّلة</span>';
  }

  function getPaymentBadge(tx) {
    if (tx.paymentMethod === 'online') {
      return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">${window.Dorak.Icons.svg('credit-card', 'w-3.5 h-3.5')}<span>مدفوع أونلاين</span></span>`;
    }
    return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">${window.Dorak.Icons.svg('banknote', 'w-3.5 h-3.5 text-slate-500')}<span>كاش في الاستقبال</span></span>`;
  }

  function checkAdminAccess() {
    const user = window.Dorak.Auth ? window.Dorak.Auth.getCurrentUser() : null;
    const isAdmin = Boolean(user && user.role === 'admin');
    const guardEl = document.getElementById('admin-guard-screen');
    const mainEl = document.getElementById('admin-main-screen');

    if (isAdmin) {
      guardEl.classList.add('hidden');
      mainEl.classList.remove('hidden');
      renderAdminPanel();
    } else {
      mainEl.classList.add('hidden');
      guardEl.classList.remove('hidden');
    }
  }

  function renderAdminPanel() {
    const stats = window.Dorak.Store.getGlobalPlatformStats();
    const clinics = window.Dorak.clinics || [];

    // 1. بطاقات الإحصائيات العامة للمنصة
    document.getElementById('global-total-clinics').textContent = stats.totalClinics;
    document.getElementById('global-clinics-breakdown').textContent = `مفعّلة: ${stats.approvedClinics} • قيد المراجعة: ${stats.pendingClinics} • موقوفة: ${stats.suspendedClinics}`;
    document.getElementById('global-total-bookings').textContent = stats.totalBookings;
    document.getElementById('global-waiting-now').textContent = `في الانتظار حالياً: ${stats.totalWaitingNow} مريض`;
    document.getElementById('global-commission').textContent = formatMoney(stats.totalCommission);
    document.getElementById('global-gross-total').textContent = `من إجمالي حجوزات: ${formatMoney(stats.totalGross)} ج.م`;
    document.getElementById('global-online-gross').textContent = formatMoney(stats.totalOnlineGross);
    document.getElementById('pending-count-pill').textContent = stats.pendingClinics;

    // 2. جدول إدارة العيادات والموافقات
    const filteredClinics = clinics.filter((c) => {
      if (clinicFilter === 'all') return true;
      return (c.approvalStatus || 'approved') === clinicFilter;
    });

    const clinicsTbody = document.getElementById('admin-clinics-tbody');
    const clinicsEmpty = document.getElementById('admin-clinics-empty');

    if (filteredClinics.length === 0) {
      clinicsTbody.innerHTML = '';
      clinicsEmpty.classList.remove('hidden');
    } else {
      clinicsEmpty.classList.add('hidden');
      clinicsTbody.innerHTML = filteredClinics
        .map((clinic) => {
          const fin = window.Dorak.Store.getClinicFinancials(clinic);
          const status = clinic.approvalStatus || 'approved';
          return `
            <tr class="${status === 'pending' ? 'bg-amber-50/40' : 'hover:bg-slate-50/70'} transition">
              <td class="py-3.5 px-5">
                <div class="font-extrabold text-[#0F172A]">${clinic.name}</div>
                <div class="text-xs text-[#0D9488] font-semibold">${clinic.specialty}</div>
              </td>
              <td class="py-3.5 px-5">
                <div class="font-bold text-slate-800 text-xs">${clinic.doctor}</div>
                <div class="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                  <span>${clinic.location}</span>
                  <a href="${clinic.mapsUrl}" target="_blank" rel="noopener" class="text-[#0D9488] hover:underline font-bold">الخريطة</a>
                </div>
              </td>
              <td class="py-3.5 px-5 font-extrabold text-[#0F172A]">${clinic.price} ج.م</td>
              <td class="py-3.5 px-5">${getApprovalBadge(clinic)}</td>
              <td class="py-3.5 px-5">
                <div class="text-xs font-extrabold text-[#0F172A]">إيراد: ${formatMoney(fin.totalGross)} ج.م</div>
                <div class="text-[11px] font-bold text-amber-600">عمولة: ${formatMoney(fin.totalCommission)} ج.م</div>
              </td>
              <td class="py-3.5 px-5 text-left">
                <div class="inline-flex items-center gap-1.5 flex-wrap justify-end">
                  ${
                    status !== 'approved'
                      ? `<button type="button" data-admin-action="approve" data-clinic-id="${clinic.id}" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#10B981] hover:bg-emerald-600 text-white text-xs font-bold transition cursor-pointer">
                          ${window.Dorak.Icons.svg('check', 'w-3.5 h-3.5')}
                          <span>موافقة / تفعيل</span>
                        </button>`
                      : `<button type="button" data-admin-action="suspend" data-clinic-id="${clinic.id}" class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-bold transition cursor-pointer">
                          ${window.Dorak.Icons.svg('ban', 'w-3.5 h-3.5')}
                          <span>إيقاف مؤقت</span>
                        </button>`
                  }
                  <button type="button" data-admin-action="delete" data-clinic-id="${clinic.id}" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition cursor-pointer" title="حذف العيادة">
                    ${window.Dorak.Icons.svg('trash-2', 'w-3.5 h-3.5')}
                    <span>حذف</span>
                  </button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');

      clinicsTbody.querySelectorAll('[data-admin-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const action = btn.getAttribute('data-admin-action');
          const id = btn.getAttribute('data-clinic-id');
          const target = clinics.find((c) => c.id === id);
          if (!target) return;

          if (action === 'approve') {
            window.Dorak.Store.approveClinic(id);
            showToast(`تمت الموافقة وتفعيل "${target.name}" — أصبحت متاحة للحجز الآن في بوابة المريض.`);
          } else if (action === 'suspend') {
            window.Dorak.Store.suspendClinic(id);
            showToast(`تم إيقاف "${target.name}" مؤقتاً ولن تستقبل حجوزات جديدة.`, 'warning');
          } else if (action === 'delete') {
            if (window.confirm(`هل أنت متأكد من حذف "${target.name}" نهائياً من المنصة؟`)) {
              window.Dorak.Store.deleteClinic(id);
              showToast(`تم حذف "${target.name}" من المنصة.`, 'error');
            }
          }
        });
      });
    }

    // 3. جدول مراقبة الحجوزات والمدفوعات الأخيرة على مستوى المنصة
    const txTbody = document.getElementById('admin-tx-tbody');
    const txEmpty = document.getElementById('admin-tx-empty');
    const txBadge = document.getElementById('admin-tx-total-badge');
    if (txBadge) txBadge.textContent = `${stats.allTransactions.length} عملية`;

    if (stats.allTransactions.length === 0) {
      txTbody.innerHTML = '';
      txEmpty.classList.remove('hidden');
    } else {
      txEmpty.classList.add('hidden');
      txTbody.innerHTML = stats.allTransactions
        .slice(0, 15)
        .map((tx) => {
          const isCancelled = tx.status === 'cancelled';
          return `
            <tr class="${isCancelled ? 'opacity-60' : 'hover:bg-slate-50/70'} transition">
              <td class="py-3 px-5">
                <div class="font-bold text-slate-800">${tx.patientName}</div>
                <div class="text-[11px] text-slate-500">رقم الدور #${tx.ticketNumber}</div>
              </td>
              <td class="py-3 px-5">
                <div class="font-bold text-[#0F172A] text-xs">${tx.clinicName}</div>
                <div class="text-[11px] text-slate-500">${tx.clinicSpecialty}</div>
              </td>
              <td class="py-3 px-5 font-extrabold text-[#0F172A] ${isCancelled ? 'line-through' : ''}">
                ${formatMoney(tx.amount)} ج.م
              </td>
              <td class="py-3 px-5">${getPaymentBadge(tx)}</td>
              <td class="py-3 px-5 font-bold text-amber-600">
                ${isCancelled ? '0 ج.م' : `${formatMoney(tx.commission)} ج.م`}
              </td>
              <td class="py-3 px-5">
                ${
                  isCancelled
                    ? '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">ملغي</span>'
                    : tx.status === 'done'
                    ? '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700">تم الكشف</span>'
                    : tx.status === 'in_progress'
                    ? '<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 live-dot"></span>بالداخل الآن</span>'
                    : '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-sky-50 text-sky-700 border border-sky-200">في الانتظار</span>'
                }
              </td>
            </tr>
          `;
        })
        .join('');
    }
  }

  function init() {
    // نموذج دخول المدير العام داخل صفحة admin.html
    const loginForm = document.getElementById('admin-login-form');
    const errorBox = document.getElementById('admin-login-error');
    if (loginForm) {
      loginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const email = document.getElementById('admin-email-input').value;
        const pass = document.getElementById('admin-pass-input').value;
        const res = window.Dorak.Auth.login(email, pass);
        if (!res.ok || res.user.role !== 'admin') {
          errorBox.textContent = 'بيانات المدير العام غير صحيحة. تأكد من الإيميل وكلمة المرور.';
          errorBox.classList.remove('hidden');
          return;
        }
        errorBox.classList.add('hidden');
        checkAdminAccess();
        showToast('أهلاً بك في لوحة تحكم المدير العام لمنصة Dorak.');
      });
    }

    // فلاتر جدول العيادات
    const filterBtns = document.querySelectorAll('[data-admin-filter]');
    filterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        clinicFilter = btn.getAttribute('data-admin-filter');
        filterBtns.forEach((b) => {
          b.classList.remove('bg-[#0F172A]', 'text-white');
          b.classList.add('bg-white/75', 'text-slate-700', 'border', 'border-slate-200');
        });
        btn.classList.remove('bg-white/75', 'text-slate-700', 'border', 'border-slate-200');
        btn.classList.add('bg-[#0F172A]', 'text-white');
        renderAdminPanel();
      });
    });

    // زر إعادة ضبط البيانات
    const resetBtn = document.getElementById('admin-reset-demo-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        window.Dorak.Store.resetDemoData();
        showToast('تمت إعادة ضبط بيانات المنصة للحالة التجريبية.', 'info');
      });
    }

    // المزامنة اللحظية مع المخزن ونظام الحسابات
    window.Dorak.Store.subscribe(() => {
      const user = window.Dorak.Auth.getCurrentUser();
      if (user && user.role === 'admin') {
        renderAdminPanel();
      }
    });

    window.Dorak.Auth.subscribe(() => {
      checkAdminAccess();
    });

    checkAdminAccess();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
