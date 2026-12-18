// مساعد دورك الذكي (Dorak Pro AI Assistant)
// معمارية معزولة وقابلة للربط المباشر بـ Gemini API أو أي LLM حقيقي لاحقاً دون تعديل باقي الموقع

window.Dorak = window.Dorak || {};

window.Dorak.AIAssistant = (function () {
  let isOpen = false;
  let hasWelcomed = false;
  let customLLMProvider = null; // يمكن تعيينه مستقبلاً عبر setLLMProvider(fn)
  let chipMode = 'default'; // default | symptoms

  // =========================================================================
  // 1) بناء السياق اللحظي الحي (Real-time Context Builder)
  // =========================================================================
  function buildRealTimeContext() {
    const store = window.Dorak.Store;
    const state = store ? store.getState() : { clinics: window.Dorak.clinics || [] };
    const activeBooking = store ? store.getActiveBooking() : null;

    const clinics = (state.clinics || []).map((c) => {
      const waitingCount = store ? store.getWaitingCount(c) : 0;
      const avgMinutes = store ? store.getAvgMinutes(c) : 10;
      const estWait = store ? store.getEstimatedWaitForNewBooking(c) : null;
      return {
        ...c,
        waitingCount,
        avgMinutes,
        estWait
      };
    });

    return {
      timestamp: new Date().toISOString(),
      clinics,
      activeBooking
    };
  }

  // =========================================================================
  // 2) تطبيع النصوص واكتشاف اللغة (عربي مصري / فصحى / إنجليزي)
  // =========================================================================
  function normalizeText(raw) {
    return (raw || '')
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, '') // إزالة التشكيل
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[^\u0600-\u06FFa-z0-9#\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function detectLanguage(raw) {
    const arabicChars = (raw.match(/[\u0600-\u06FF]/g) || []).length;
    const latinChars = (raw.match(/[a-zA-Z]/g) || []).length;
    return latinChars > arabicChars ? 'en' : 'ar';
  }

  function formatMinutes(mins, lang) {
    if (mins === null || mins === undefined) return lang === 'en' ? 'Closed' : 'مغلق';
    if (lang === 'en') return mins <= 1 ? '~1 min' : `~${mins} mins`;
    if (mins <= 1) return 'دقيقة تقريباً';
    if (mins === 2) return 'دقيقتان تقريباً';
    if (mins <= 10) return `${mins} دقائق تقريباً`;
    return `${mins} دقيقة تقريباً`;
  }

  // =========================================================================
  // 3) مطابقة العيادات والتخصصات والأعراض
  // =========================================================================
  const CLINIC_KEYWORDS = {
    'clinic-1': ['النور', 'احمد', 'المنصور', 'باطنه', 'باطن', 'قلب', 'internal', 'cardio', 'heart', 'ahmed'],
    'clinic-2': ['الشفاء', 'ساره', 'اطفال', 'طفل', 'رضيع', 'حديثي', 'pediatric', 'kids', 'child', 'sara'],
    'clinic-3': ['بسمه', 'عمر', 'الشريف', 'اسنان', 'سنان', 'ضرس', 'dental', 'dentist', 'teeth', 'omar'],
    'clinic-4': ['الرؤيه', 'محمود', 'التهامي', 'عيون', 'عين', 'ليزك', 'نظر', 'eye', 'ophthalmology', 'mahmoud']
  };

  const UNAVAILABLE_SPECIALTIES = [
    { ar: 'الجلدية', en: 'Dermatology', keywords: ['جلديه', 'جلد', 'بشره', 'حبوب', 'اكزيما', 'شعر', 'dermatology', 'skin'] },
    { ar: 'العظام', en: 'Orthopedics', keywords: ['عظام', 'عظم', 'مفاصل', 'ركبه', 'ظهر', 'كسر', 'ortho', 'orthopedic', 'bone', 'back pain'] },
    { ar: 'النساء والتوليد', en: 'OB/GYN', keywords: ['نساء', 'توليد', 'حمل', 'ولاده', 'gynecology', 'pregnant', 'obgyn'] },
    { ar: 'الأنف والأذن والحنجرة', en: 'ENT', keywords: ['انف', 'اذن', 'حنجره', 'ودن', 'جيوب', 'ent', 'ear', 'nose', 'throat'] },
    { ar: 'المخ والأعصاب', en: 'Neurology', keywords: ['مخ', 'اعصاب', 'neurology', 'nerve'] }
  ];

  const EMERGENCY_KEYWORDS = [
    'الم صدر شديد', 'وجع صدر شديد', 'صدري بيوجعني جامد', 'ضيق تنفس شديد', 'مش قادر اتنفس', 'اختناق',
    'اغماء', 'اغمي عليه', 'فقدان الوعي', 'نزيف شديد', 'نزيف حاد', 'جلطه', 'سكته', 'تشنجات', 'تسمم', 'حروق شديده',
    'طوارئ', 'اسعاف', 'chest pain', 'cant breathe', 'cannot breathe', 'shortness of breath',
    'unconscious', 'fainted', 'severe bleeding', 'stroke', 'heart attack', 'seizure', 'emergency'
  ];

  const SYMPTOM_RULES = [
    {
      clinicId: 'clinic-3',
      specialtyAr: 'طب وجراحة الأسنان',
      specialtyEn: 'Dentistry',
      keywords: ['ضرس', 'ضرسي', 'سنان', 'اسناني', 'سنه', 'لثه', 'خراج', 'تسوس', 'toothache', 'tooth', 'gum', 'cavity', 'molar']
    },
    {
      clinicId: 'clinic-2',
      specialtyAr: 'طب الأطفال',
      specialtyEn: 'Pediatrics',
      keywords: ['ابني', 'بنتي', 'طفلي', 'طفل', 'رضيع', 'بيبي', 'تطعيم', 'my child', 'my son', 'my daughter', 'baby', 'toddler']
    },
    {
      clinicId: 'clinic-4',
      specialtyAr: 'طب وجراحة العيون',
      specialtyEn: 'Ophthalmology',
      keywords: ['عيني', 'عيوني', 'زغلله', 'احمرار العين', 'دموع', 'نظري', 'ضعف نظر', 'blurry vision', 'red eye', 'eye pain', 'eyes']
    },
    {
      clinicId: 'clinic-1',
      specialtyAr: 'الباطنة والقلب',
      specialtyEn: 'Internal Medicine & Cardiology',
      keywords: [
        'بطن', 'بطني', 'معده', 'معدتي', 'مغص', 'قولون', 'حموضه', 'ارتجاع', 'غثيان', 'ترجيع', 'اسهال',
        'سخونيه', 'حراره', 'حمي', 'كحه', 'سعال', 'برد', 'انفلونزا', 'زكام', 'تعبان', 'همدان',
        'ضغط', 'دوخه', 'صداع', 'خفقان', 'نهجان',
        'stomach', 'belly', 'abdominal', 'fever', 'cough', 'cold', 'flu', 'headache', 'dizzy', 'dizziness', 'nausea', 'blood pressure'
      ]
    }
  ];

  function findMatchedClinic(normText, clinics) {
    for (const clinic of clinics) {
      const kws = CLINIC_KEYWORDS[clinic.id] || [];
      if (kws.some((kw) => normText.includes(kw))) {
        return clinic;
      }
      if (normText.includes(normalizeText(clinic.name)) || normText.includes(normalizeText(clinic.doctor))) {
        return clinic;
      }
    }
    return null;
  }

  function findUnavailableSpecialty(normText) {
    return UNAVAILABLE_SPECIALTIES.find((s) => s.keywords.some((kw) => normText.includes(kw))) || null;
  }

  function findTicketInQueues(rawText, normText, clinics) {
    // 1. البحث برقم دور مذكور في الرسالة (مثلاً: #14 أو رقم 14)
    const numMatch = rawText.match(/(?:#|رقم\s*|ticket\s*|number\s*)(\d+)/i) || rawText.match(/\b(\d{1,3})\b/);
    if (numMatch) {
      const targetNum = parseInt(numMatch[1], 10);
      for (const clinic of clinics) {
        const found = (clinic.queue || []).find((q) => q.ticketNumber === targetNum);
        if (found) return { clinic, ticket: found };
      }
    }

    // 2. البحث باسم مريض موجود في الطوابير
    const words = normText.split(' ').filter((w) => w.length >= 3);
    for (const clinic of clinics) {
      for (const q of clinic.queue || []) {
        const qName = normalizeText(q.patientName);
        if (words.some((w) => qName.includes(w) && !['دوري', 'حجزي', 'رقم', 'انا', 'فاضلي', 'حاله', 'متابعه', 'مريض'].includes(w))) {
          return { clinic, ticket: q };
        }
      }
    }

    return null;
  }

  // =========================================================================
  // 4) محرك النوايا الذكي (Local Smart Intent Engine)
  // =========================================================================
  function runLocalIntentEngine(rawText, context) {
    const norm = normalizeText(rawText);
    const lang = detectLanguage(rawText);
    const { clinics, activeBooking } = context;
    const openClinics = clinics.filter((c) => c.isOpen);

    // 1. حالة طوارئ طبية
    if (EMERGENCY_KEYWORDS.some((kw) => norm.includes(kw))) {
      return {
        intent: 'emergency',
        lang,
        text:
          lang === 'en'
            ? '**Urgent Medical Warning:** The symptoms you described may require immediate emergency care.'
            : '**تنبيه طبي عاجل:** الأعراض التي ذكرتها قد تتطلب تدخلاً طبياً فورياً ولا يُنصح بالانتظار في العيادات الخارجية.',
        emergencyCard: {
          title: lang === 'en' ? 'Go to Emergency Room Immediately' : 'توجه لأقرب قسم طوارئ فوراً',
          body:
            lang === 'en'
              ? 'Please call local emergency services (123 in Egypt) or head to the nearest hospital ER right away.'
              : 'اتصل بالإسعاف فوراً على رقم **123** أو توجه لأقرب مستشفى طوارئ الآن. سلامتك أولاً.'
        }
      };
    }

    // 2. طلب توجيه لتخصص بشكل عام (من الزر السريع)
    if (norm === 'توجيه لتخصص' || norm.includes('اختار تخصص') || norm.includes('symptom')) {
      chipMode = 'symptoms';
      return {
        intent: 'ask_symptom',
        lang,
        text:
          lang === 'en'
            ? 'Tell me what symptoms you are feeling (e.g., *toothache*, *stomach pain*, *fever*, or *child checkup*) and I will recommend the best available clinic right now.'
            : 'احكيلي ببساطة بتشتكي من إيه؟ (مثلاً: *ضرسي بيوجعني*، *وجع في بطني*، *سخونية وكحة*، أو *كشف أطفال*) وهارشحلك أنسب عيادة متاحة دلوقتي.'
      };
    }

    // 3. سؤال عن تخصص غير متوفر حالياً (مثل جلدية أو عظام)
    const unavailableSpec = findUnavailableSpecialty(norm);
    if (unavailableSpec) {
      const sortedOpen = [...openClinics].sort((a, b) => (a.estWait ?? 999) - (b.estWait ?? 999));
      return {
        intent: 'unavailable_specialty',
        lang,
        text:
          lang === 'en'
            ? `Currently, we don't have a **${unavailableSpec.en}** clinic listed on Dorak yet. However, here are our currently open clinics if you need another specialty:`
            : `حالياً لا يوجد تخصص **${unavailableSpec.ar}** ضمن العيادات المسجلة على دورك بعد، ولكن إليك العيادات المفتوحة والمتاحة الآن لو احتجت تخصصاً آخر:`,
        clinicCards: sortedOpen.slice(0, 3)
      };
    }

    // 4. نية الحجز المباشر (Actionable AI)
    const wantsToBook =
      norm.includes('احجز') ||
      norm.includes('حجز') && (norm.includes('عايز') || norm.includes('اريد') || norm.includes('ممكن') || norm.includes('عند')) ||
      norm.includes('book') ||
      norm.includes('reserve') ||
      norm.includes('appointment');

    const matchedClinic = findMatchedClinic(norm, clinics);

    if (wantsToBook) {
      if (matchedClinic) {
        if (!matchedClinic.isOpen) {
          const alternatives = [...openClinics].sort((a, b) => (a.estWait ?? 999) - (b.estWait ?? 999));
          return {
            intent: 'book_closed',
            lang,
            text:
              lang === 'en'
                ? `**${matchedClinic.name}** is currently closed (${matchedClinic.workingHours}). Here are open clinics you can book right now:`
                : `عذراً، **${matchedClinic.name}** مغلقة أو مكتملة العدد حالياً (${matchedClinic.workingHours}). إليك العيادات المتاحة للحجز الآن:`,
            clinicCards: alternatives
          };
        }
        return {
          intent: 'book_confirm',
          lang,
          text:
            lang === 'en'
              ? `Great choice! Confirm your booking below for **${matchedClinic.name}** and you'll be added to the live queue immediately:`
              : `اختيار ممتاز! أكّد بياناتك هنا وهضيفك فوراً لطابور **${matchedClinic.name}** برقم دور مباشر:`,
          bookingCard: matchedClinic
        };
      }

      // طلب حجز بدون تحديد عيادة
      const sortedOpen = [...openClinics].sort((a, b) => (a.estWait ?? 999) - (b.estWait ?? 999));
      return {
        intent: 'book_choose',
        lang,
        text:
          lang === 'en'
            ? 'Which clinic would you like to book? Pick any open clinic below to confirm immediately:'
            : 'تحب تحجز في أي عيادة؟ اختر من العيادات المفتوحة دلوقتي واضغط **"احجز الآن"** للتأكيد الفوري:',
        clinicCards: sortedOpen
      };
    }

    // 5. متابعة الدور أو البحث برقم/اسم المريض
    const asksStatus =
      norm.includes('دوري') ||
      norm.includes('حجزي') ||
      norm.includes('رقم كام') ||
      norm.includes('انا رقم') ||
      norm.includes('فاضلي') ||
      norm.includes('دوري قرب') ||
      norm.includes('متابعه') ||
      norm.includes('حاله حجز') ||
      norm.includes('my turn') ||
      norm.includes('my ticket') ||
      norm.includes('my booking') ||
      norm.includes('queue position') ||
      /#\d+/.test(rawText);

    if (asksStatus) {
      // أولاً: هل ذكر رقم تذكرة أو اسم محدد في السؤال؟
      const lookup = findTicketInQueues(rawText, norm, clinics);
      let targetClinic = lookup ? lookup.clinic : null;
      let targetTicket = lookup ? lookup.ticket : null;

      // ثانياً: الحجز النشط للمستخدم الحالي
      if (!targetTicket && activeBooking) {
        targetClinic = clinics.find((c) => c.id === activeBooking.clinicId) || null;
        if (targetClinic) {
          targetTicket = (targetClinic.queue || []).find(
            (q) => q.id === activeBooking.id || q.ticketNumber === activeBooking.ticketNumber
          );
        }
      }

      if (!targetTicket || !targetClinic) {
        return {
          intent: 'track_not_found',
          lang,
          text:
            lang === 'en'
              ? 'You don’t have an active booking right now (and I couldn’t find that ticket number). Want me to book you into the fastest clinic?'
              : 'ليس لديك حجز نشط حالياً (أو لم أجد هذا الرقم في الطوابير). تحب أرشحلك أسرع عيادة وتحجز فيها دلوقتي؟',
          clinicCards: [...openClinics].sort((a, b) => (a.estWait ?? 999) - (b.estWait ?? 999)).slice(0, 2)
        };
      }

      const ahead =
        targetTicket.status === 'in_progress'
          ? 0
          : window.Dorak.Store.getPeopleAheadOfTicket(targetClinic, targetTicket.id);
      const hasInside = (targetClinic.queue || []).some((q) => q.status === 'in_progress');
      const est =
        targetTicket.status === 'in_progress'
          ? 0
          : Math.round((hasInside ? targetClinic.avgMinutes * 0.5 : 0) + ahead * targetClinic.avgMinutes);

      return {
        intent: 'track_found',
        lang,
        text:
          lang === 'en'
            ? `Here is the live status for ticket **#${targetTicket.ticketNumber}**:`
            : `إليك الحالة المباشرة لرقم **#${targetTicket.ticketNumber}** الآن:`,
        statusCard: {
          clinic: targetClinic,
          ticket: targetTicket,
          ahead,
          est
        }
      };
    }

    // 6. توجيه طبي أولي بناءً على الأعراض
    const matchedSymptom = SYMPTOM_RULES.find((rule) => rule.keywords.some((kw) => norm.includes(kw)));
    if (matchedSymptom) {
      const recClinic = clinics.find((c) => c.id === matchedSymptom.clinicId);
      const cards = [];
      if (recClinic) cards.push(recClinic);
      // لو العيادة المرشحة مغلقة نضيف أقرب بديل مفتوح
      if (recClinic && !recClinic.isOpen && openClinics.length > 0) {
        cards.push(openClinics[0]);
      }

      return {
        intent: 'symptom_triage',
        lang,
        text:
          lang === 'en'
            ? `Based on what you described, the most suitable specialty is **${matchedSymptom.specialtyEn}**.\nHere is the matching clinic on Dorak:`
            : `بناءً على الأعراض اللي وصفتها، أنسب تخصص لك هو **${matchedSymptom.specialtyAr}**.\nإليك العيادة المناسبة وحالتها المباشرة الآن:`,
        clinicCards: cards,
        disclaimer:
          lang === 'en'
            ? 'Note: This is initial specialty guidance only, not a medical diagnosis. If symptoms are severe, please visit the ER.'
            : 'تنبيه: هذا توجيه أولي لاختيار التخصص المناسب فقط وليس تشخيصاً طبياً. في حال اشتداد الأعراض يرجى التوجه للطوارئ.'
      };
    }

    // 7. سؤال عن توقع الوقت (Smart ETA) أو عيادة محددة
    const asksETA =
      norm.includes('امتي') ||
      norm.includes('وقت') ||
      norm.includes('انتظار') ||
      norm.includes('قد ايه') ||
      norm.includes('هستني') ||
      norm.includes('هدخل') ||
      norm.includes('توقع') ||
      norm.includes('eta') ||
      norm.includes('how long') ||
      norm.includes('wait');

    if (matchedClinic) {
      return {
        intent: 'clinic_detail',
        lang,
        text:
          lang === 'en'
            ? matchedClinic.isOpen
              ? `If you book now at **${matchedClinic.name}**, your estimated wait is **${formatMinutes(matchedClinic.estWait, 'en')}** (${matchedClinic.waitingCount} waiting • avg ${matchedClinic.avgMinutes} min/patient).`
              : `**${matchedClinic.name}** is currently closed (${matchedClinic.workingHours}).`
            : matchedClinic.isOpen
            ? `لو حجزت دلوقتي في **${matchedClinic.name}** (${matchedClinic.doctor})، هتدخل خلال **${formatMinutes(matchedClinic.estWait, 'ar')}** بناءً على سرعة الطابور الفعلية (${matchedClinic.avgMinutes} د/مريض و ${matchedClinic.waitingCount} في الانتظار).`
            : `**${matchedClinic.name}** مغلقة حالياً (${matchedClinic.workingHours}).`,
        clinicCards: [matchedClinic]
      };
    }

    if (asksETA) {
      const sortedByETA = [...openClinics].sort((a, b) => (a.estWait ?? 999) - (b.estWait ?? 999));
      if (sortedByETA.length === 0) {
        return {
          intent: 'eta_none',
          lang,
          text:
            lang === 'en'
              ? 'All clinics are currently closed right now.'
              : 'جميع العيادات مغلقة حالياً، يمكنك المحاولة في مواعيد العمل القادمة.'
        };
      }
      return {
        intent: 'smart_eta',
        lang,
        text:
          lang === 'en'
            ? '**Live Estimated Wait Times** (calculated dynamically from real queue speed):'
            : '**توقع وقت الدخول لو حجزت دلوقتي** (محسوب ديناميكياً من سرعة تحرك الطابور الفعلية):',
        clinicCards: sortedByETA
      };
    }

    // 8. أسئلة التوصية، الزحمة، الفاتح، الأقرب، الأسعار
    const asksRecommend =
      norm.includes('اقل زحمه') ||
      norm.includes('مش زحمه') ||
      norm.includes('اسرع') ||
      norm.includes('فاضي') ||
      norm.includes('هادي') ||
      norm.includes('اقرب') ||
      norm.includes('فاتح') ||
      norm.includes('متاح') ||
      norm.includes('شغال') ||
      norm.includes('عيادات') ||
      norm.includes('سعر') ||
      norm.includes('اسعار') ||
      norm.includes('least crowded') ||
      norm.includes('fastest') ||
      norm.includes('open') ||
      norm.includes('available') ||
      norm.includes('nearest') ||
      norm.includes('clinic') ||
      norm.includes('price');

    if (asksRecommend) {
      let list = [...openClinics];
      if (norm.includes('اقرب') || norm.includes('nearest')) {
        list.sort((a, b) => a.distanceKm - b.distanceKm);
      } else {
        list.sort((a, b) => a.waitingCount - b.waitingCount || (a.estWait ?? 999) - (b.estWait ?? 999));
      }

      if (list.length === 0) {
        return {
          intent: 'none_open',
          lang,
          text:
            lang === 'en'
              ? 'All clinics are currently closed.'
              : 'جميع العيادات مغلقة حالياً. تابعنا فور فتح الحجز.'
        };
      }

      const best = list[0];
      return {
        intent: 'recommend',
        lang,
        text:
          lang === 'en'
            ? `**Best choice right now:** **${best.name}** (${best.waitingCount} waiting • ${formatMinutes(best.estWait, 'en')}). Here are all open clinics:`
            : `**أفضل وأسرع اختيار لك دلوقتي:** **${best.name}** (${best.waitingCount} في الانتظار • وقت متوقع ${formatMinutes(best.estWait, 'ar')}). إليك كل العيادات المفتوحة:`,
        clinicCards: list
      };
    }

    // 9. تحية أو شكر
    if (
      norm.includes('اهلا') ||
      norm.includes('سلام') ||
      norm.includes('مرحبا') ||
      norm.includes('ازيك') ||
      norm.includes('صباح') ||
      norm.includes('مساء') ||
      norm.includes('شكرا') ||
      norm.includes('hello') ||
      norm.includes('hi') ||
      norm.includes('hey') ||
      norm.includes('thanks')
    ) {
      return {
        intent: 'greeting',
        lang,
        text:
          lang === 'en'
            ? 'Hello! I am **Dorak AI Assistant**. Ask me about the fastest clinic, wait times, symptoms guidance, or say *"Book me with Dr. Ahmed"* to book right inside this chat.'
            : 'أهلاً بك في **Dorak (دورك)**! أنا مساعدك الذكي المتصل لحظياً بالعيادات. اسألني عن أقل عيادة زحمة، أو أوصفلي عرضك، أو قولي *"احجزلي عند دكتور أحمد"* وهحجزلك فوراً من هنا.'
      };
    }

    // 10. رد افتراضي ذكي ومفيد
    return {
      intent: 'fallback',
      lang,
      text:
        lang === 'en'
          ? 'I can help you right away! Try asking:\n• *"Which clinic is least crowded?"*\n• *"Book me with Dr. Ahmed"*\n• *"I have a toothache"*\n• *"What is my queue status?"*'
          : 'أقدر أساعدك فوراً في أي حاجة تخص العيادات والطوابير! جرّب تقولي:\n• *"إيه أقل عيادة زحمة دلوقتي؟"*\n• *"احجزلي عند دكتور أحمد"*\n• *"عندي وجع في بطني"* أو *"ضرسي بيوجعني"*\n• *"دوري قرب؟"* أو *"أنا رقم كام؟"*'
    };
  }

  // =========================================================================
  // 5) رسم الرسائل والبطاقات التفاعلية (Rich Cards & Actionable Booking UI)
  // =========================================================================
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatMarkdownLite(text) {
    return escapeHtml(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong class="font-extrabold text-[#0F172A]">$1</strong>')
      .replace(/\*(.+?)\*/g, '<span class="font-semibold text-[#0D9488]">$1</span>')
      .replace(/\n/g, '<br>');
  }

  function buildClinicCardHtml(clinic, lang) {
    const meta = window.Dorak.STATUS_META[clinic.status];
    const waitLabel = clinic.isOpen
      ? `${clinic.waitingCount} ${lang === 'en' ? 'waiting' : 'منتظر'} • ${formatMinutes(clinic.estWait, lang)}`
      : clinic.workingHours;

    return `
      <div class="rounded-2xl bg-white/85 backdrop-blur-md border border-white/90 p-3 shadow-xs hover:border-teal-300 transition space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="font-extrabold text-xs text-[#0F172A] truncate">${escapeHtml(clinic.name)}</div>
            <div class="text-[11px] text-slate-500 truncate">${escapeHtml(clinic.doctor)} • ${clinic.distanceKm} ${lang === 'en' ? 'km' : 'كم'}</div>
          </div>
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${meta.badgeBg} ${meta.badgeText} ${meta.badgeBorder}">
            ${window.Dorak.Icons.statusDot(clinic.status)}
            <span>${meta.label}</span>
          </span>
        </div>

        <div class="flex items-center justify-between text-[11px] bg-slate-50 rounded-xl px-2.5 py-1.5 text-slate-600">
          <span class="inline-flex items-center gap-1.5">
            ${window.Dorak.Icons.svg('clock', 'w-3.5 h-3.5 text-[#0D9488]')}
            <span>${escapeHtml(waitLabel)}</span>
          </span>
          <span class="font-bold text-[#0F172A]">${clinic.price} ${lang === 'en' ? 'EGP' : 'ج.م'}</span>
        </div>

        ${
          clinic.isOpen
            ? `<button
                type="button"
                data-ai-open-book="${clinic.id}"
                class="w-full py-1.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-bold transition cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                ${window.Dorak.Icons.svg('zap', 'w-3.5 h-3.5')}
                <span>${lang === 'en' ? 'Book Now in Chat' : 'احجز الآن من الشات'}</span>
              </button>`
            : `<div class="text-center text-[11px] font-semibold text-slate-400 py-1">
                ${lang === 'en' ? 'Booking currently closed' : 'الحجز مغلق حالياً'}
              </div>`
        }
      </div>
    `;
  }

  function buildBookingCardHtml(clinic, lang) {
    const active = window.Dorak.Store ? window.Dorak.Store.getActiveBooking() : null;
    const user = window.Dorak.Auth ? window.Dorak.Auth.getCurrentUser() : null;
    const preName = (user && user.role === 'patient' && user.name) || (active && active.patientName) || '';
    const prePhone = (user && user.role === 'patient' && user.phone) || (active && active.phone) || '';
    const nextTicket = clinic.lastTicket + 1;
    const formId = `ai-book-form-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    return `
      <div class="rounded-2xl bg-teal-50/70 border border-teal-200 p-3.5 space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="font-black text-xs text-[#0F172A]">${escapeHtml(clinic.name)}</div>
          <span class="text-xs font-black text-[#0D9488] bg-white px-2 py-0.5 rounded-lg border border-teal-200">#${nextTicket}</span>
        </div>
        <div class="text-[11px] text-slate-600 flex items-center justify-between">
          <span class="inline-flex items-center gap-1">${window.Dorak.Icons.svg('stethoscope', 'w-3.5 h-3.5 text-[#0D9488]')} ${escapeHtml(clinic.doctor)}</span>
          <span class="inline-flex items-center gap-1">${window.Dorak.Icons.svg('clock', 'w-3.5 h-3.5 text-[#0D9488]')} ${formatMinutes(clinic.estWait, lang)}</span>
        </div>

        <form id="${formId}" data-ai-book-form="${clinic.id}" class="space-y-2 pt-1">
          <input
            type="text"
            name="patientName"
            required
            value="${escapeHtml(preName)}"
            placeholder="${lang === 'en' ? 'Patient full name' : 'اسم المريض'}"
            class="w-full px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs focus:outline-none focus:border-[#0D9488]"
          />
          <input
            type="tel"
            name="patientPhone"
            required
            value="${escapeHtml(prePhone)}"
            placeholder="${lang === 'en' ? 'Phone number (01xxxxxxxxx)' : 'رقم الموبايل (01xxxxxxxxx)'}"
            class="w-full px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs focus:outline-none focus:border-[#0D9488]"
          />
          <div class="grid grid-cols-2 gap-1.5">
            <label class="cursor-pointer">
              <input type="radio" name="paymentMethod" value="online" class="peer sr-only" checked />
              <div class="text-center py-1.5 px-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700 peer-checked:bg-[#0D9488] peer-checked:text-white peer-checked:border-[#0D9488] transition">
                ${lang === 'en' ? 'Pay Online' : 'دفع أونلاين'}
              </div>
            </label>
            <label class="cursor-pointer">
              <input type="radio" name="paymentMethod" value="cash" class="peer sr-only" />
              <div class="text-center py-1.5 px-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700 peer-checked:bg-[#0D9488] peer-checked:text-white peer-checked:border-[#0D9488] transition">
                ${lang === 'en' ? 'Cash at Clinic' : 'كاش في العيادة'}
              </div>
            </label>
          </div>
          <button
            type="submit"
            class="w-full py-2 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white text-xs font-black shadow-xs transition cursor-pointer inline-flex items-center justify-center gap-1.5"
          >
            ${window.Dorak.Icons.svg('check-circle', 'w-3.5 h-3.5')}
            <span>${lang === 'en' ? `Confirm Booking (${clinic.price} EGP)` : `تأكيد الحجز (${clinic.price} ج.م)`}</span>
          </button>
        </form>
      </div>
    `;
  }

  function buildStatusCardHtml(statusCard, lang) {
    const { clinic, ticket, ahead, est } = statusCard;
    const statusLabels = {
      in_progress: lang === 'en' ? 'Your Turn Now' : 'دورك الآن — تفضل بالدخول',
      waiting: lang === 'en' ? 'Waiting in Queue' : 'في قائمة الانتظار',
      postponed: lang === 'en' ? 'Postponed Temporarily' : 'مؤجّل مؤقتاً من الاستقبال',
      done: lang === 'en' ? 'Consultation Completed' : 'تم الكشف بنجاح',
      cancelled: lang === 'en' ? 'Cancelled' : 'تم إلغاء الحجز'
    };

    return `
      <div class="rounded-2xl bg-[#0F172A] text-white p-3.5 space-y-2.5 shadow-sm">
        <div class="flex items-center justify-between gap-2">
          <div>
            <div class="text-[11px] text-teal-300 font-bold">${escapeHtml(clinic.name)}</div>
            <div class="text-xs font-extrabold">${escapeHtml(ticket.patientName)}</div>
          </div>
          <div class="text-xl font-black text-[#10B981]">#${ticket.ticketNumber}</div>
        </div>
        <div class="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white/10 text-center">
          ${statusLabels[ticket.status] || ticket.status}
        </div>
        ${
          ticket.status === 'waiting' || ticket.status === 'postponed'
            ? `<div class="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                <div class="bg-white/10 rounded-xl p-1.5">
                  <div class="text-slate-300 text-[10px]">${lang === 'en' ? 'Inside' : 'بالداخل'}</div>
                  <div class="font-extrabold">#${clinic.currentTicket}</div>
                </div>
                <div class="bg-white/10 rounded-xl p-1.5">
                  <div class="text-slate-300 text-[10px]">${lang === 'en' ? 'Ahead' : 'قبلك'}</div>
                  <div class="font-extrabold">${ahead}</div>
                </div>
                <div class="bg-white/10 rounded-xl p-1.5">
                  <div class="text-slate-300 text-[10px]">${lang === 'en' ? 'ETA' : 'متبقي'}</div>
                  <div class="font-extrabold text-amber-300">${formatMinutes(est, lang)}</div>
                </div>
              </div>`
            : ''
        }
      </div>
    `;
  }

  function appendUserBubble(text) {
    const container = document.getElementById('chat-messages');
    if (!container) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'flex justify-start animate-fade-up';
    wrapper.innerHTML = `<div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#0D9488] text-white px-4 py-2.5 text-sm leading-relaxed shadow-xs">${escapeHtml(text)}</div>`;
    container.appendChild(wrapper);
    container.scrollTop = container.scrollHeight;
  }

  function appendBotResponse(res) {
    const container = document.getElementById('chat-messages');
    if (!container) return;

    const wrapper = document.createElement('div');
    wrapper.className = 'flex justify-end animate-fade-up';

    const bubble = document.createElement('div');
    bubble.className = 'max-w-[92%] w-full rounded-2xl rounded-tl-sm bg-white/85 backdrop-blur-md border border-white/90 text-slate-800 p-3.5 text-sm leading-relaxed shadow-xs space-y-2.5';

    let html = `<div>${formatMarkdownLite(res.text)}</div>`;

    if (res.emergencyCard) {
      html += `
        <div class="rounded-2xl bg-rose-50 border-2 border-rose-300 p-3 text-rose-900 space-y-1">
          <div class="inline-flex items-center gap-1.5 font-black text-xs text-rose-700">
            ${window.Dorak.Icons.svg('shield-alert', 'w-4 h-4')}
            <span>${escapeHtml(res.emergencyCard.title)}</span>
          </div>
          <div class="text-xs leading-relaxed">${formatMarkdownLite(res.emergencyCard.body)}</div>
        </div>
      `;
    }

    if (res.statusCard) {
      html += buildStatusCardHtml(res.statusCard, res.lang);
    }

    if (res.bookingCard) {
      html += buildBookingCardHtml(res.bookingCard, res.lang);
    }

    if (Array.isArray(res.clinicCards) && res.clinicCards.length > 0) {
      html += `<div class="space-y-2">${res.clinicCards.map((c) => buildClinicCardHtml(c, res.lang)).join('')}</div>`;
    }

    if (res.disclaimer) {
      html += `<div class="flex items-start gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-2 leading-relaxed">${window.Dorak.Icons.svg('alert-triangle', 'w-3.5 h-3.5 mt-0.5 text-amber-600')}<span>${escapeHtml(res.disclaimer)}</span></div>`;
    }

    bubble.innerHTML = html;
    wrapper.appendChild(bubble);
    container.appendChild(wrapper);

    // ربط أزرار "احجز الآن من الشات" داخل الكروت
    bubble.querySelectorAll('[data-ai-open-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const clinicId = btn.getAttribute('data-ai-open-book');
        const ctx = buildRealTimeContext();
        const clinic = ctx.clinics.find((c) => c.id === clinicId);
        if (!clinic || !clinic.isOpen) {
          appendBotResponse({
            lang: res.lang,
            text: res.lang === 'en' ? 'Sorry, this clinic just closed.' : 'عذراً، تم إغلاق الحجز في هذه العيادة للتو.'
          });
          return;
        }
        appendBotResponse({
          lang: res.lang,
          text:
            res.lang === 'en'
              ? `Enter your details to confirm booking in **${clinic.name}**:`
              : `أكّد بياناتك لإتمام الحجز الفوري في **${clinic.name}**:`,
          bookingCard: clinic
        });
      });
    });

    // ربط فورم تأكيد الحجز الفعلي داخل الشات
    bubble.querySelectorAll('[data-ai-book-form]').forEach((form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const clinicId = form.getAttribute('data-ai-book-form');
        const name = form.querySelector('[name="patientName"]').value.trim();
        const phone = form.querySelector('[name="patientPhone"]').value.trim();
        const paymentRadio = form.querySelector('input[name="paymentMethod"]:checked');
        const paymentMethod = paymentRadio ? paymentRadio.value : 'cash';
        if (!name || !phone) return;

        const created = window.Dorak.Store.addBooking(clinicId, name, phone, {
          paymentMethod,
          onlineChannel: 'بطاقة بنكية'
        });
        if (!created) {
          appendBotResponse({
            lang: res.lang,
            text: res.lang === 'en' ? 'Could not complete booking (clinic may be closed).' : 'تعذر إتمام الحجز لأن العيادة مغلقة حالياً.'
          });
          return;
        }

        // تعطيل الفورم بعد نجاح الحجز
        form.innerHTML = `<div class="inline-flex items-center justify-center gap-1.5 w-full text-xs font-extrabold text-emerald-700 bg-emerald-100 rounded-xl py-2">${window.Dorak.Icons.svg('check-circle', 'w-4 h-4')}<span>تم تأكيد الحجز برقم #${created.ticketNumber}</span></div>`;

        const updatedCtx = buildRealTimeContext();
        const updatedClinic = updatedCtx.clinics.find((c) => c.id === clinicId);
        const ticket = updatedClinic ? updatedClinic.queue.find((q) => q.id === created.id) : null;

        if (updatedClinic && ticket) {
          const ahead = window.Dorak.Store.getPeopleAheadOfTicket(updatedClinic, ticket.id);
          const hasInside = updatedClinic.queue.some((q) => q.status === 'in_progress');
          const est = ticket.status === 'in_progress' ? 0 : Math.round((hasInside ? updatedClinic.avgMinutes * 0.5 : 0) + ahead * updatedClinic.avgMinutes);
          appendBotResponse({
            lang: res.lang,
            text:
              res.lang === 'en'
                ? `**Booking Confirmed!** You've been added live to **${updatedClinic.name}**'s queue:`
                : `**تم تأكيد حجزك بنجاح!** تم إضافتك فوراً لطابور **${updatedClinic.name}** وظهرت الآن في لوحة تحكم العيادة:`,
            statusCard: { clinic: updatedClinic, ticket, ahead, est }
          });
        }

        renderQuickChips();
      });
    });

    container.scrollTop = container.scrollHeight;
  }

  function showTypingIndicator() {
    const container = document.getElementById('chat-messages');
    if (!container) return;
    removeTypingIndicator();
    const el = document.createElement('div');
    el.id = 'ai-typing-indicator';
    el.className = 'flex justify-end animate-fade-up';
    el.innerHTML = `
      <div class="rounded-2xl rounded-tl-sm bg-white border border-slate-200 px-4 py-2.5 shadow-xs flex items-center gap-2 text-xs text-slate-500">
        <span>مساعد دورك يفكر</span>
        <span class="typing-dots inline-flex gap-1">
          <span></span><span></span><span></span>
        </span>
      </div>
    `;
    container.appendChild(el);
    container.scrollTop = container.scrollHeight;
  }

  function removeTypingIndicator() {
    const existing = document.getElementById('ai-typing-indicator');
    if (existing) existing.remove();
  }

  // =========================================================================
  // 6) أزرار الاقتراحات السريعة الديناميكية (Context-Aware Quick Chips)
  // =========================================================================
  function renderQuickChips() {
    const wrap = document.getElementById('chat-quick-chips');
    if (!wrap) return;

    const ctx = buildRealTimeContext();
    let chips = [];

    if (chipMode === 'symptoms') {
      chips = [
        { icon: 'sparkles', label: 'ضرسي بيوجعني', prompt: 'ضرسي بيوجعني' },
        { icon: 'thermometer', label: 'سخونية وكحة', prompt: 'عندي سخونية وكحة' },
        { icon: 'baby', label: 'كشف أطفال', prompt: 'ابني تعبان وعايز دكتور أطفال' },
        { icon: 'eye', label: 'زغللة في العين', prompt: 'عندي زغللة في عيني' },
        { icon: 'corner-up-right', label: 'رجوع', prompt: '__BACK__' }
      ];
    } else if (ctx.activeBooking) {
      chips = [
        { icon: 'clipboard-list', label: 'حالة حجزي ودوري', prompt: 'دوري قرب؟ أنا رقم كام؟' },
        { icon: 'zap', label: 'أسرع عيادة دلوقتي؟', prompt: 'إيه أقل عيادة زحمة دلوقتي؟' },
        { icon: 'stethoscope', label: 'توجيه لتخصص', prompt: 'توجيه لتخصص' },
        { icon: 'clock', label: 'توقع وقت الدخول', prompt: 'لو حجزت دلوقتي هدخل بعد قد إيه؟' }
      ];
    } else {
      chips = [
        { icon: 'zap', label: 'أسرع عيادة دلوقتي؟', prompt: 'إيه أقل عيادة زحمة دلوقتي؟' },
        { icon: 'clock', label: 'توقع وقت دخولي', prompt: 'لو حجزت دلوقتي هدخل بعد قد إيه؟' },
        { icon: 'stethoscope', label: 'توجيه لتخصص', prompt: 'توجيه لتخصص' },
        { icon: 'calendar', label: 'احجزلي كشف', prompt: 'عايز أحجز كشف' }
      ];
    }

    wrap.innerHTML = chips
      .map(
        (c) =>
          `<button type="button" data-ai-chip="${escapeHtml(c.prompt)}" class="inline-flex items-center gap-1.5 text-[11px] font-bold bg-teal-50 hover:bg-teal-100 text-[#0D9488] border border-teal-100 px-2.5 py-1 rounded-full transition cursor-pointer shrink-0">${window.Dorak.Icons.svg(c.icon, 'w-3 h-3')}<span>${escapeHtml(c.label)}</span></button>`
      )
      .join('');

    wrap.querySelectorAll('[data-ai-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prompt = btn.getAttribute('data-ai-chip');
        if (prompt === '__BACK__') {
          chipMode = 'default';
          renderQuickChips();
          return;
        }
        sendMessage(prompt);
      });
    });
  }

  // =========================================================================
  // 7) إرسال الرسالة ومعالجتها (مع دعم LLM Provider مستقبلي)
  // =========================================================================
  async function sendMessage(rawText) {
    const cleaned = (rawText || '').trim();
    if (!cleaned) return;

    if (!isOpen) toggleChat(true);
    appendUserBubble(cleaned);
    showTypingIndicator();

    const context = buildRealTimeContext();

    // تأخير بسيط واقعي لإظهار تأثير الكتابة
    await new Promise((r) => setTimeout(r, 420));

    let response;
    try {
      if (typeof customLLMProvider === 'function') {
        response = await customLLMProvider(cleaned, context);
      } else {
        response = runLocalIntentEngine(cleaned, context);
      }
    } catch (err) {
      console.error('Dorak AI error:', err);
      response = runLocalIntentEngine(cleaned, context);
    }

    removeTypingIndicator();
    appendBotResponse(response);
    if (response.intent !== 'ask_symptom') {
      chipMode = 'default';
    }
    renderQuickChips();
  }

  function toggleChat(forceState) {
    const panel = document.getElementById('chat-panel');
    const badge = document.getElementById('chat-unread-badge');
    if (!panel) return;

    isOpen = typeof forceState === 'boolean' ? forceState : !isOpen;
    if (isOpen) {
      panel.classList.remove('hidden');
      if (badge) badge.classList.add('hidden');
      if (!hasWelcomed) {
        hasWelcomed = true;
        appendBotResponse({
          lang: 'ar',
          text:
            'أهلاً بك في **مساعد دورك الذكي**.\nمتصل الآن لحظياً بكل العيادات. تقدر تسألني بالعربي أو بالإنجليزي:\n• *"إيه أقل عيادة زحمة؟"*\n• *"احجزلي عند دكتور أحمد"*\n• *"ضرسي بيوجعني"* أو *"دوري قرب؟"*'
        });
      }
      renderQuickChips();
      const input = document.getElementById('chat-input');
      if (input) setTimeout(() => input.focus(), 100);
    } else {
      panel.classList.add('hidden');
    }
  }

  // واجهة جاهزة لربط Gemini API أو أي LLM لاحقاً بدون تعديل باقي الموقع
  function setLLMProvider(providerFn) {
    customLLMProvider = providerFn;
  }

  function init() {
    const toggleBtn = document.getElementById('chat-toggle-btn');
    const closeBtn = document.getElementById('chat-close-btn');
    const heroAskBtn = document.getElementById('hero-ai-btn');
    const form = document.getElementById('chat-form');
    const input = document.getElementById('chat-input');

    if (toggleBtn) toggleBtn.addEventListener('click', () => toggleChat());
    if (closeBtn) closeBtn.addEventListener('click', () => toggleChat(false));
    if (heroAskBtn) heroAskBtn.addEventListener('click', () => toggleChat(true));
    document.querySelectorAll('[data-open-ai-chat]').forEach((btn) => {
      btn.addEventListener('click', () => toggleChat(true));
    });

    if (form && input) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!input.value.trim()) return;
        const val = input.value;
        input.value = '';
        sendMessage(val);
      });
    }

    // تحديث الاقتراحات السريعة تلقائياً عند تغير الحالة المشتركة
    if (window.Dorak.Store) {
      window.Dorak.Store.subscribe(() => {
        if (isOpen) renderQuickChips();
      });
    }

    renderQuickChips();
  }

  return {
    init,
    toggleChat,
    sendMessage,
    buildRealTimeContext,
    setLLMProvider
  };
})();
