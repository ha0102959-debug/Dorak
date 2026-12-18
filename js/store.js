// نظام الحالة المشتركة (Shared State) والمزامنة اللحظية بين بوابة المريض ولوحة تحكم العيادات
// يعتمد على localStorage + storage event + BroadcastChannel + فحص تلقائي خفيف لضمان العمل الفوري حتى على ملفات file://

window.Dorak = window.Dorak || {};

window.Dorak.Store = (function () {
  const STATE_KEY = 'dorak_shared_state_v2';
  const BOOKING_KEY = 'dorak_active_booking_v2';
  const COMMISSION_RATE = 0.05; // عمولة منصة Dorak: 5% على كل حجز نشط أو مكتمل
  const listeners = [];
  let lastSeenVersion = 0;
  let channel = null;

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('dorak_live_sync');
    }
  } catch (e) {
    channel = null;
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function computeClinicStatus(clinic) {
    if (clinic.approvalStatus === 'pending') return 'pending';
    if (clinic.approvalStatus === 'suspended') return 'suspended';
    if (!clinic.isOpen) return 'closed';
    const waitingCount = getWaitingCount(clinic);
    return waitingCount >= 5 ? 'moderate' : 'available';
  }

  function hydrateClinic(clinic) {
    clinic.approvalStatus = clinic.approvalStatus || 'approved';
    if (clinic.approvalStatus !== 'approved') {
      clinic.isOpen = false;
    }
    clinic.queue = Array.isArray(clinic.queue)
      ? clinic.queue.map((item) => ({
          ...item,
          paymentMethod: item.paymentMethod === 'online' ? 'online' : 'cash',
          amount: typeof item.amount === 'number' ? item.amount : clinic.price || 0
        }))
      : [];
    clinic.recentDurations = Array.isArray(clinic.recentDurations) && clinic.recentDurations.length
      ? clinic.recentDurations
      : [10];
    clinic.stats = clinic.stats || { todayBookings: 0, monthBookings: 0, cancelledToday: 0 };

    const activeEntry = clinic.queue.find((q) => q.status === 'in_progress');
    if (activeEntry) {
      clinic.currentTicket = activeEntry.ticketNumber;
      clinic.currentPatient = activeEntry.patientName;
    } else if (!clinic.isOpen) {
      clinic.currentPatient = 'الحجز مغلق حالياً';
    } else {
      clinic.currentPatient = 'لا يوجد مريض بالداخل حالياً';
    }

    clinic.status = computeClinicStatus(clinic);
    if (!clinic.mapsUrl) {
      const q = encodeURIComponent(`${clinic.name || ''} ${clinic.location || ''}`.trim());
      clinic.mapsUrl = `https://www.google.com/maps/search/?api=1&query=${q}`;
    }
    return clinic;
  }

  function buildInitialState() {
    const clinics = deepClone(window.Dorak.INITIAL_CLINICS || []).map(hydrateClinic);
    return {
      version: Date.now(),
      clinics
    };
  }

  function readState() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.clinics) && parsed.clinics.length > 0) {
          parsed.clinics = parsed.clinics.map(hydrateClinic);
          lastSeenVersion = parsed.version || 0;
          window.Dorak.clinics = parsed.clinics;
          return parsed;
        }
      }
    } catch (e) {
      // في حال تلف البيانات المخزنة نعيد التهيئة
    }
    const fresh = buildInitialState();
    writeState(fresh, false);
    return fresh;
  }

  function writeState(state, notifyRemote = true) {
    state.version = Date.now();
    state.clinics = state.clinics.map(hydrateClinic);
    lastSeenVersion = state.version;
    window.Dorak.clinics = state.clinics;

    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (e) {
      // تجاهل أخطاء التخزين
    }

    if (notifyRemote && channel) {
      try {
        channel.postMessage({ type: 'STATE_UPDATED', version: state.version });
      } catch (e) {
        // تجاهل
      }
    }

    notifyListeners(state);
  }

  function notifyListeners(state) {
    listeners.forEach((fn) => {
      try {
        fn(state);
      } catch (e) {
        console.error('Dorak listener error:', e);
      }
    });
  }

  function subscribe(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  // دوال الحساب الديناميكي المشتركة
  function getAvgMinutes(clinic) {
    if (!clinic || !clinic.recentDurations || clinic.recentDurations.length === 0) return 10;
    const sum = clinic.recentDurations.reduce((acc, v) => acc + v, 0);
    return Math.round(sum / clinic.recentDurations.length);
  }

  function getWaitingQueue(clinic) {
    if (!clinic || !Array.isArray(clinic.queue)) return [];
    return clinic.queue.filter((q) => q.status === 'waiting' || q.status === 'postponed');
  }

  function getWaitingCount(clinic) {
    if (!clinic || !clinic.isOpen) return 0;
    return getWaitingQueue(clinic).length;
  }

  function getEstimatedWaitForNewBooking(clinic) {
    if (!clinic || !clinic.isOpen) return null;
    const waiting = getWaitingCount(clinic);
    const hasActive = clinic.queue.some((q) => q.status === 'in_progress');
    const avg = getAvgMinutes(clinic);
    return Math.round((hasActive ? avg * 0.5 : 0) + waiting * avg);
  }

  // حساب عدد الأشخاص قبل تذكرة معينة في الطابور
  function getPeopleAheadOfTicket(clinic, ticketIdOrNumber) {
    if (!clinic || !Array.isArray(clinic.queue)) return 0;
    const activeWaiting = clinic.queue.filter((q) => q.status === 'waiting' || q.status === 'postponed');
    const idx = activeWaiting.findIndex(
      (q) => q.id === ticketIdOrNumber || q.ticketNumber === ticketIdOrNumber
    );
    return idx >= 0 ? idx : 0;
  }

  // حساب المحفظة والتسويات المالية لحظياً للعيادة (عمولة 5% على كل حجز غير ملغي)
  function getClinicFinancials(clinic) {
    if (!clinic || !Array.isArray(clinic.queue)) {
      return {
        commissionRatePct: Math.round(COMMISSION_RATE * 100),
        totalGross: 0,
        onlineGross: 0,
        cashGross: 0,
        totalCommission: 0,
        clinicNetEarnings: 0,
        settlementAmount: 0, // موجب = مستحق للعيادة من المنصة، سالب = مطلوب تسويته للمنصة
        transactions: []
      };
    }

    let onlineGross = 0;
    let cashGross = 0;
    let totalCommission = 0;

    const transactions = clinic.queue.map((item) => {
      const amount = typeof item.amount === 'number' ? item.amount : clinic.price || 0;
      const isCancelled = item.status === 'cancelled';
      const isOnline = item.paymentMethod === 'online';
      const commission = isCancelled ? 0 : Math.round(amount * COMMISSION_RATE * 10) / 10;
      const netClinic = isCancelled ? 0 : Math.round((amount - commission) * 10) / 10;

      if (!isCancelled) {
        if (isOnline) onlineGross += amount;
        else cashGross += amount;
        totalCommission += commission;
      }

      return {
        id: item.id,
        ticketNumber: item.ticketNumber,
        patientName: item.patientName,
        amount,
        paymentMethod: isOnline ? 'online' : 'cash',
        onlineChannel: item.onlineChannel || 'بطاقة بنكية',
        commission,
        netClinic,
        status: item.status,
        bookedAt: item.bookedAt
      };
    });

    const totalGross = onlineGross + cashGross;
    totalCommission = Math.round(totalCommission * 10) / 10;
    const clinicNetEarnings = Math.round((totalGross - totalCommission) * 10) / 10;
    // المنصة تحصل الأونلاين وتخصم إجمالي عمولتها (على الأونلاين والكاش)
    const settlementAmount = Math.round((onlineGross - totalCommission) * 10) / 10;

    return {
      commissionRatePct: Math.round(COMMISSION_RATE * 100),
      totalGross,
      onlineGross,
      cashGross,
      totalCommission,
      clinicNetEarnings,
      settlementAmount,
      transactions: transactions.reverse()
    };
  }

  // --- عمليات التعديل المشتركة ---

  // 1. حجز مريض جديد (من بوابة المريض أو الشات أو الاستقبال)
  function addBooking(clinicId, patientName, phone, paymentOptions = {}) {
    const state = readState();
    const clinic = state.clinics.find((c) => c.id === clinicId);
    if (!clinic || !clinic.isOpen) return null;

    const newTicketNumber = clinic.lastTicket + 1;
    clinic.lastTicket = newTicketNumber;

    const paymentMethod = paymentOptions.paymentMethod === 'online' ? 'online' : 'cash';
    const onlineChannel = paymentOptions.onlineChannel || 'بطاقة بنكية';
    const hasInProgress = clinic.queue.some((q) => q.status === 'in_progress');
    const ticketObj = {
      id: `t-${clinic.id}-${newTicketNumber}-${Date.now()}`,
      ticketNumber: newTicketNumber,
      patientName,
      phone,
      paymentMethod,
      onlineChannel: paymentMethod === 'online' ? onlineChannel : null,
      amount: clinic.price || 0,
      status: hasInProgress ? 'waiting' : 'in_progress',
      bookedAt: new Date().toISOString()
    };

    clinic.queue.push(ticketObj);
    clinic.stats.todayBookings += 1;
    clinic.stats.monthBookings += 1;

    writeState(state);

    const ahead = getPeopleAheadOfTicket(clinic, ticketObj.id);
    const bookingRef = {
      id: ticketObj.id,
      clinicId: clinic.id,
      ticketNumber: newTicketNumber,
      patientName,
      phone,
      paymentMethod,
      onlineChannel: ticketObj.onlineChannel,
      amount: ticketObj.amount,
      initialAhead: Math.max(1, ahead),
      bookedAt: ticketObj.bookedAt
    };
    saveActiveBooking(bookingRef);
    return bookingRef;
  }

  // 2. نداء المريض التالي (من لوحة تحكم العيادة أو المحاكاة)
  function callNextPatient(clinicId) {
    const state = readState();
    const clinic = state.clinics.find((c) => c.id === clinicId);
    if (!clinic) return { ok: false, message: 'العيادة غير موجودة' };

    const current = clinic.queue.find((q) => q.status === 'in_progress');
    if (current) {
      current.status = 'done';
      // تسجيل مدة كشف واقعية لتحديث المتوسط الديناميكي
      const baseAvg = getAvgMinutes(clinic);
      const delta = Math.floor(Math.random() * 5) - 2; // بين -2 و +2 دقيقة
      const actualDuration = Math.max(5, baseAvg + delta);
      clinic.recentDurations.push(actualDuration);
      if (clinic.recentDurations.length > 6) clinic.recentDurations.shift();
    }

    // الأولوية لـ waiting ثم postponed
    let next = clinic.queue.find((q) => q.status === 'waiting');
    if (!next) {
      next = clinic.queue.find((q) => q.status === 'postponed');
    }

    if (next) {
      next.status = 'in_progress';
      writeState(state);
      return { ok: true, called: next, clinic };
    }

    writeState(state);
    return { ok: true, called: null, clinic, message: 'لا يوجد مرضى آخرون في قائمة الانتظار حالياً.' };
  }

  // 3. تأجيل مريض (إرجاعه خطوة أو وضعه كمؤجل في آخر المنتظرين)
  function postponeTicket(clinicId, ticketId) {
    const state = readState();
    const clinic = state.clinics.find((c) => c.id === clinicId);
    if (!clinic) return false;

    const idx = clinic.queue.findIndex((q) => q.id === ticketId);
    if (idx === -1) return false;

    const [item] = clinic.queue.splice(idx, 1);
    const wasInProgress = item.status === 'in_progress';
    item.status = 'postponed';
    // وضعه في نهاية قائمة الانتظار
    clinic.queue.push(item);

    // إذا كان المريض المؤجل هو المريض الحالي بالداخل، نُدخل التالي تلقائياً
    if (wasInProgress) {
      const next = clinic.queue.find((q) => q.status === 'waiting');
      if (next) next.status = 'in_progress';
    }

    writeState(state);
    return true;
  }

  // 4. إعادة مريض مؤجل إلى قائمة الانتظار العادية أو إدخاله الآن
  function callSpecificTicket(clinicId, ticketId) {
    const state = readState();
    const clinic = state.clinics.find((c) => c.id === clinicId);
    if (!clinic) return false;

    const target = clinic.queue.find((q) => q.id === ticketId);
    if (!target) return false;

    const current = clinic.queue.find((q) => q.status === 'in_progress');
    if (current && current.id !== target.id) {
      current.status = 'done';
    }

    target.status = 'in_progress';
    writeState(state);
    return true;
  }

  // 5. إلغاء حجز مريض (سواء من المريض أو من لوحة التحكم)
  function cancelTicket(clinicId, ticketId) {
    const state = readState();
    const clinic = state.clinics.find((c) => c.id === clinicId);
    if (!clinic) return false;

    const target = clinic.queue.find((q) => q.id === ticketId);
    if (!target || target.status === 'cancelled' || target.status === 'done') return false;

    const wasInProgress = target.status === 'in_progress';
    target.status = 'cancelled';
    clinic.stats.cancelledToday += 1;

    if (wasInProgress) {
      const next = clinic.queue.find((q) => q.status === 'waiting') || clinic.queue.find((q) => q.status === 'postponed');
      if (next) next.status = 'in_progress';
    }

    writeState(state);
    return true;
  }

  // 6. فتح / إغلاق الحجز في العيادة
  function toggleClinicOpen(clinicId) {
    const state = readState();
    const clinic = state.clinics.find((c) => c.id === clinicId);
    if (!clinic || clinic.approvalStatus !== 'approved') return null;

    clinic.isOpen = !clinic.isOpen;
    writeState(state);
    return clinic.isOpen;
  }

  // 7. إضافة عيادة جديدة من نموذج إنشاء حساب عيادة (تبدأ بحالة قيد المراجعة حتى يوافق المدير العام)
  function addClinic({ name, doctor, specialty, price, area, address, location, mapsUrl }) {
    const state = readState();
    const specLower = (specialty || '').toLowerCase();
    let icon = 'heart';
    if (specLower.includes('أسنان') || specLower.includes('اسنان') || specLower.includes('dental')) icon = 'sparkles';
    else if (specLower.includes('أطفال') || specLower.includes('اطفال') || specLower.includes('pediatric')) icon = 'baby';
    else if (specLower.includes('عيون') || specLower.includes('eye')) icon = 'eye';

    const cleanArea = (area || '').trim();
    const cleanAddress = (address || '').trim();
    const combinedLocation =
      cleanArea && cleanAddress
        ? `${cleanArea} - ${cleanAddress}`
        : cleanArea || cleanAddress || (location || 'القاهرة — فرع جديد').trim();

    const cleanMaps = (mapsUrl || '').trim();
    const fallbackMaps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      `${(name || '').trim()} ${combinedLocation}`
    )}`;

    const newClinic = hydrateClinic({
      id: `clinic-${Date.now()}`,
      name: (name || 'عيادة جديدة').trim(),
      specialty: (specialty || 'طب عام').trim(),
      doctor: (doctor || 'د. طبيب العيادة').trim(),
      doctorTitle: (specialty || 'استشاري').trim(),
      area: cleanArea,
      address: cleanAddress,
      location: combinedLocation,
      mapsUrl: cleanMaps || fallbackMaps,
      distanceKm: 1.5,
      approvalStatus: 'pending',
      isOpen: false,
      currentTicket: 0,
      currentPatient: 'قيد المراجعة من الإدارة',
      lastTicket: 0,
      recentDurations: [10],
      price: Math.max(50, Number(price) || 250),
      workingHours: '10:00 ص - 10:00 م',
      rating: 5.0,
      icon,
      stats: {
        todayBookings: 0,
        monthBookings: 0,
        cancelledToday: 0
      },
      queue: []
    });

    state.clinics.unshift(newClinic);
    writeState(state);
    return newClinic;
  }

  // --- عمليات المدير العام (Super Admin) ---
  function approveClinic(clinicId) {
    const state = readState();
    const clinic = state.clinics.find((c) => c.id === clinicId);
    if (!clinic) return false;
    clinic.approvalStatus = 'approved';
    clinic.isOpen = true;
    writeState(state);
    return true;
  }

  function suspendClinic(clinicId) {
    const state = readState();
    const clinic = state.clinics.find((c) => c.id === clinicId);
    if (!clinic) return false;
    clinic.approvalStatus = 'suspended';
    clinic.isOpen = false;
    writeState(state);
    return true;
  }

  function deleteClinic(clinicId) {
    const state = readState();
    const before = state.clinics.length;
    state.clinics = state.clinics.filter((c) => c.id !== clinicId);
    if (state.clinics.length === before) return false;
    writeState(state);
    return true;
  }

  function getGlobalPlatformStats() {
    const state = readState();
    const clinics = state.clinics || [];

    let approvedClinics = 0;
    let pendingClinics = 0;
    let suspendedClinics = 0;
    let totalBookings = 0;
    let totalWaitingNow = 0;
    let totalGross = 0;
    let totalOnlineGross = 0;
    let totalCommission = 0;
    const allTransactions = [];

    clinics.forEach((c) => {
      if (c.approvalStatus === 'pending') pendingClinics += 1;
      else if (c.approvalStatus === 'suspended') suspendedClinics += 1;
      else approvedClinics += 1;

      const fin = getClinicFinancials(c);
      totalBookings += (c.queue || []).length;
      totalWaitingNow += getWaitingCount(c);
      totalGross += fin.totalGross;
      totalOnlineGross += fin.onlineGross;
      totalCommission += fin.totalCommission;

      fin.transactions.forEach((tx) => {
        allTransactions.push({
          ...tx,
          clinicId: c.id,
          clinicName: c.name,
          clinicSpecialty: c.specialty
        });
      });
    });

    allTransactions.sort((a, b) => new Date(b.bookedAt || 0) - new Date(a.bookedAt || 0));

    return {
      totalClinics: clinics.length,
      approvedClinics,
      pendingClinics,
      suspendedClinics,
      totalBookings,
      totalWaitingNow,
      totalGross: Math.round(totalGross * 10) / 10,
      totalOnlineGross: Math.round(totalOnlineGross * 10) / 10,
      totalCommission: Math.round(totalCommission * 10) / 10,
      allTransactions
    };
  }

  // 8. إعادة ضبط البيانات التجريبية
  function resetDemoData() {
    localStorage.removeItem(BOOKING_KEY);
    const fresh = buildInitialState();
    writeState(fresh);
    return fresh;
  }

  // --- إدارة حجز المريض النشط في المتصفح ---
  function getActiveBooking() {
    try {
      const raw = localStorage.getItem(BOOKING_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveActiveBooking(booking) {
    try {
      if (booking) {
        localStorage.setItem(BOOKING_KEY, JSON.stringify(booking));
      } else {
        localStorage.removeItem(BOOKING_KEY);
      }
    } catch (e) {
      // تجاهل
    }
  }

  // --- المزامنة التلقائية بين التبويبات بدون Reload ---
  function checkForExternalUpdate() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version && parsed.version !== lastSeenVersion) {
        lastSeenVersion = parsed.version;
        parsed.clinics = parsed.clinics.map(hydrateClinic);
        window.Dorak.clinics = parsed.clinics;
        notifyListeners(parsed);
      }
    } catch (e) {
      // تجاهل
    }
  }

  window.addEventListener('storage', (e) => {
    if (e.key === STATE_KEY || e.key === BOOKING_KEY) {
      checkForExternalUpdate();
    }
  });

  if (channel) {
    channel.addEventListener('message', () => {
      checkForExternalUpdate();
    });
  }

  // فحص خفيف كل ثانية لضمان المزامنة الفورية حتى لو كان المتصفح يفتح الملفات عبر file://
  setInterval(checkForExternalUpdate, 1000);
  window.addEventListener('focus', checkForExternalUpdate);

  // تهيئة فورية للبيانات عند تحميل الملف
  readState();

  // إتاحة الدوال المساعدة مباشرة على window.Dorak للتوافق مع الشات بوت وباقي الملفات
  window.Dorak.getAvgMinutes = getAvgMinutes;
  window.Dorak.getWaitingCount = getWaitingCount;
  window.Dorak.getEstimatedWaitForNewBooking = getEstimatedWaitForNewBooking;
  window.Dorak.getActiveBooking = getActiveBooking;

  return {
    getState: readState,
    subscribe,
    getAvgMinutes,
    getWaitingQueue,
    getWaitingCount,
    getEstimatedWaitForNewBooking,
    getPeopleAheadOfTicket,
    getClinicFinancials,
    addBooking,
    callNextPatient,
    postponeTicket,
    callSpecificTicket,
    cancelTicket,
    toggleClinicOpen,
    addClinic,
    approveClinic,
    suspendClinic,
    deleteClinic,
    getGlobalPlatformStats,
    resetDemoData,
    getActiveBooking,
    saveActiveBooking
  };
})();
