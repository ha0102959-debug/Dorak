// محرك الاستنتاج الذكي المدرب خصيصاً لمنصة Dorak (Dorak Custom ML Inference Engine)
// يعمل 100% محلياً داخل المتصفح (GitHub Pages و file://) بدون أي API خارجي أو Rate Limit
// يعتمد على أوزان الموديل المدرب في js/dorak-model.js (Word + Char N-grams TF-IDF + Multinomial Logistic Regression)

window.Dorak = window.Dorak || {};

window.Dorak.MLEngine = (function () {
  // =========================================================================
  // 1) تطبيع النصوص واستخراج الميزات (مطابق 100% لـ training/train_model.py)
  // =========================================================================
  function normalizeText(raw) {
    return (raw || '')
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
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

  function extractFeatures(normText) {
    if (!normText) return [];
    const words = normText.split(' ');
    const feats = [];

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w.length >= 2) feats.push(`w:${w}`);
    }

    for (let i = 0; i < words.length - 1; i++) {
      if (words[i].length >= 2 && words[i + 1].length >= 2) {
        feats.push(`b:${words[i]}_${words[i + 1]}`);
      }
    }

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (w.length >= 3) {
        const padded = `<${w}>`;
        for (const n of [3, 4]) {
          if (padded.length >= n) {
            for (let j = 0; j <= padded.length - n; j++) {
              feats.push(`c:${padded.slice(j, j + n)}`);
            }
          }
        }
      }
    }

    return feats;
  }

  // فهرس سريع للـ Vocabulary لكل موديل
  const vocabIndexCache = new WeakMap();

  function getVocabMap(model) {
    let map = vocabIndexCache.get(model);
    if (!map) {
      map = new Map();
      const vocab = model.vocab || [];
      for (let i = 0; i < vocab.length; i++) {
        map.set(vocab[i], i);
      }
      vocabIndexCache.set(model, map);
    }
    return map;
  }

  function vectorize(text, model) {
    const norm = normalizeText(text);
    const feats = extractFeatures(norm);
    const counts = new Map();

    for (let i = 0; i < feats.length; i++) {
      const f = feats[i];
      counts.set(f, (counts.get(f) || 0) + 1);
    }

    const vocabMap = getVocabMap(model);
    const idf = model.idf || [];
    const boosts = model.featureBoost || { w: 1, b: 0.8, c: 0.85 };
    const vec = new Map();
    let normSq = 0;

    counts.forEach((c, f) => {
      const idx = vocabMap.get(f);
      if (idx !== undefined) {
        const tf = 1.0 + Math.log(c);
        const boost = boosts[f[0]] || 1;
        const val = tf * idf[idx] * boost;
        vec.set(idx, val);
        normSq += val * val;
      }
    });

    if (normSq > 0) {
      const invNorm = 1.0 / Math.sqrt(normSq);
      vec.forEach((val, idx) => {
        vec.set(idx, val * invNorm);
      });
    }

    return vec;
  }

  function softmax(logits) {
    let maxVal = -Infinity;
    for (let i = 0; i < logits.length; i++) {
      if (logits[i] > maxVal) maxVal = logits[i];
    }
    const exps = new Array(logits.length);
    let sum = 0;
    for (let i = 0; i < logits.length; i++) {
      const e = Math.exp(logits[i] - maxVal);
      exps[i] = e;
      sum += e;
    }
    return exps.map((e) => e / (sum || 1));
  }

  function predict(text, model) {
    if (!model || !model.classes || !model.sparseWeights) {
      return { label: null, confidence: 0, top3: [] };
    }

    const vec = vectorize(text, model);
    const classes = model.classes;
    const bias = model.bias || [];
    const sparseWeights = model.sparseWeights;
    const logits = new Array(classes.length);

    for (let c = 0; c < classes.length; c++) {
      let score = bias[c] || 0;
      const row = sparseWeights[c] || [];
      for (let k = 0; k < row.length; k += 2) {
        const featIdx = row[k];
        const weight = row[k + 1];
        const xVal = vec.get(featIdx);
        if (xVal !== undefined) {
          score += weight * xVal;
        }
      }
      logits[c] = score;
    }

    const probs = softmax(logits);
    const ranked = classes
      .map((label, i) => ({ label, confidence: probs[i] }))
      .sort((a, b) => b.confidence - a.confidence);

    return {
      label: ranked[0] ? ranked[0].label : null,
      confidence: ranked[0] ? ranked[0].confidence : 0,
      top3: ranked.slice(0, 3),
      matchedFeatures: vec.size
    };
  }

  // =========================================================================
  // 2) استخراج الكيانات ومطابقة العيادات ديناميكياً (يدعم العيادات الجديدة)
  // =========================================================================
  function findClinicByText(normText, clinics, specialtyMeta) {
    if (!normText || !Array.isArray(clinics)) return null;

    // 1. مطابقة مباشرة باسم العيادة أو الطبيب أو التخصص أو المنطقة
    let bestClinic = null;
    let bestScore = 0;

    for (const clinic of clinics) {
      const nameNorm = normalizeText(clinic.name);
      const docNorm = normalizeText(clinic.doctor);
      const specNorm = normalizeText(clinic.specialty);
      const locNorm = normalizeText(clinic.location);

      let score = 0;
      if (nameNorm && normText.includes(nameNorm)) score += 10;
      if (docNorm && normText.includes(docNorm)) score += 10;
      if (specNorm && normText.includes(specNorm)) score += 8;

      // مطابقة الكلمات المميزة في الاسم أو الدكتور أو التخصص
      const stopWords = new Set(['عياده', 'مركز', 'دكتور', 'دكتوره', 'طب', 'وجراحه', 'شارع', 'ال']);
      const tokens = `${nameNorm} ${docNorm} ${specNorm}`.split(' ').filter((w) => w.length >= 3 && !stopWords.has(w));
      for (const tok of tokens) {
        if (normText.includes(tok)) score += 3;
      }

      if (locNorm) {
        const locTokens = locNorm.split(' ').filter((w) => w.length >= 4 && !stopWords.has(w));
        for (const lt of locTokens) {
          if (normText.includes(lt)) score += 2;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestClinic = clinic;
      }
    }

    if (bestScore >= 3) return bestClinic;

    // 2. مطابقة عبر مصطلحات التخصصات في الموديل
    if (specialtyMeta) {
      for (const specKey of Object.keys(specialtyMeta)) {
        const terms = specialtyMeta[specKey].clinicMatchTerms || [];
        if (terms.some((t) => normText.includes(normalizeText(t)))) {
          const matched = findClinicsForSpecialty(specKey, clinics, specialtyMeta);
          if (matched.length > 0) return matched[0];
        }
      }
    }

    return null;
  }

  function findClinicsForSpecialty(specKey, clinics, specialtyMeta) {
    if (!specKey || !specialtyMeta || !specialtyMeta[specKey]) return [];
    const terms = (specialtyMeta[specKey].clinicMatchTerms || []).map(normalizeText);
    const labelAr = normalizeText(specialtyMeta[specKey].labelAr);
    const labelEn = normalizeText(specialtyMeta[specKey].labelEn);

    const matched = (clinics || []).filter((c) => {
      const haystack = normalizeText(`${c.name} ${c.specialty} ${c.doctor} ${c.doctorTitle || ''}`);
      if (terms.some((t) => t && haystack.includes(t))) return true;
      if (labelAr && haystack.includes(labelAr)) return true;
      if (labelEn && haystack.includes(labelEn)) return true;
      return false;
    });

    // ترتيب العيادات المطابقة: المفتوحة أولاً ثم الأقل انتظاراً
    return matched.sort((a, b) => {
      if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
      return (a.estWait ?? 999) - (b.estWait ?? 999);
    });
  }

  function findTicketInQueues(rawText, normText, clinics) {
    const numMatch = rawText.match(/(?:#|رقم\s*|ticket\s*|number\s*)(\d+)/i) || rawText.match(/\b(\d{1,3})\b/);
    if (numMatch) {
      const targetNum = parseInt(numMatch[1], 10);
      for (const clinic of clinics) {
        const found = (clinic.queue || []).find((q) => q.ticketNumber === targetNum);
        if (found) return { clinic, ticket: found };
      }
    }

    const ignored = new Set(['دوري', 'حجزي', 'رقم', 'انا', 'فاضلي', 'حاله', 'متابعه', 'مريض', 'احجز', 'عياده']);
    const words = normText.split(' ').filter((w) => w.length >= 3 && !ignored.has(w));
    for (const clinic of clinics) {
      for (const q of clinic.queue || []) {
        const qName = normalizeText(q.patientName);
        if (words.some((w) => qName.includes(w))) {
          return { clinic, ticket: q };
        }
      }
    }

    return null;
  }

  // فحص أمان فوري للطوارئ الحرجة حتى مع الجمل القصيرة جداً
  const CRITICAL_EMERGENCY_TERMS = [
    'الم صدر شديد', 'وجع صدر شديد', 'ضيق تنفس شديد', 'مش قادر اتنفس', 'اختناق',
    'اغمي عليه', 'فقدان الوعي', 'نزيف شديد', 'نزيف حاد', 'جلطه', 'سكته',
    'تشنجات', 'تسمم', 'اسعاف', 'طوارئ',
    'chest pain', 'cant breathe', 'cannot breathe', 'unconscious', 'severe bleeding', 'heart attack', 'stroke', 'seizure', 'emergency'
  ];

  // =========================================================================
  // 3) المحرك الذكي الرئيسي (يُربط بـ window.Dorak.AIAssistant.setLLMProvider)
  // =========================================================================
  function handleMessage(rawText, context) {
    const bundle = window.Dorak.ML_MODEL;
    if (!bundle || !bundle.intentModel || !bundle.specialtyModel) {
      throw new Error('Dorak ML_MODEL is not loaded');
    }

    const norm = normalizeText(rawText);
    const lang = detectLanguage(rawText);
    const clinics = (context && context.clinics) || [];
    const activeBooking = context ? context.activeBooking : null;
    const openClinics = clinics.filter((c) => c.isOpen);
    const specialtyMeta = bundle.specialtyMeta || {};

    // تشغيل الموديلين المدربين في أقل من 5ms
    const intentPred = predict(rawText, bundle.intentModel);
    const specPred = predict(rawText, bundle.specialtyModel);

    // حسم النية مع أولوية الأمان والكيانات الواضحة
    let intent = intentPred.label;
    const confidence = intentPred.confidence;

    if (CRITICAL_EMERGENCY_TERMS.some((kw) => norm.includes(normalizeText(kw)))) {
      intent = 'emergency';
    } else if (/#\d+/.test(rawText)) {
      intent = 'track_status';
    } else if (confidence < 0.28 || intentPred.matchedFeatures === 0) {
      // إذا لم يجد الموديل ثقة كافية، نفحص إن كان ذكر اسم عيادة أو تخصص
      const fallbackClinic = findClinicByText(norm, clinics, specialtyMeta);
      if (fallbackClinic) {
        intent = 'clinic_detail';
      } else {
        intent = 'fallback';
      }
    }

    const matchedClinic = findClinicByText(norm, clinics, specialtyMeta);
    const sortedFastest = [...openClinics].sort(
      (a, b) => a.waitingCount - b.waitingCount || (a.estWait ?? 999) - (b.estWait ?? 999)
    );
    const sortedByETA = [...openClinics].sort((a, b) => (a.estWait ?? 999) - (b.estWait ?? 999));

    // --- 1. الطوارئ الطبية ---
    if (intent === 'emergency') {
      return {
        intent: 'emergency',
        confidence,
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

    // --- 2. قائمة اختيار التخصص ---
    if (intent === 'ask_symptom_menu') {
      return {
        intent: 'ask_symptom',
        confidence,
        lang,
        text:
          lang === 'en'
            ? 'Tell me what symptoms you are feeling (e.g., *toothache*, *stomach pain*, *fever*, or *child checkup*) and my trained model will recommend the right specialty and clinic right now.'
            : 'احكيلي ببساطة بتشتكي من إيه؟ (مثلاً: *ضرسي بيوجعني*، *وجع في بطني*، *سخونية وكحة*، أو *ابني تعبان*) وهارشحلك أنسب تخصص وعيادة متاحة دلوقتي.'
      };
    }

    // --- 3. التوجيه الطبي للأعراض (يستخدم Specialty ML Model + العيادات الديناميكية) ---
    if (intent === 'symptom_triage') {
      const specKey = specPred.label;
      const specInfo = specialtyMeta[specKey];
      const matchingClinics = findClinicsForSpecialty(specKey, clinics, specialtyMeta);

      if (specInfo && matchingClinics.length > 0) {
        const primary = matchingClinics[0];
        const cards = [primary];
        if (!primary.isOpen && sortedFastest.length > 0) {
          const alt = sortedFastest.find((c) => c.id !== primary.id);
          if (alt) cards.push(alt);
        }

        return {
          intent: 'symptom_triage',
          confidence,
          predictedSpecialty: specKey,
          lang,
          text:
            lang === 'en'
              ? `Based on your symptoms, the most suitable specialty is **${specInfo.labelEn}**.\nHere is the matching clinic on Dorak:`
              : `بناءً على الأعراض اللي وصفتها، أنسب تخصص لك هو **${specInfo.labelAr}**.\nإليك العيادة المناسبة وحالتها المباشرة الآن:`,
          clinicCards: cards,
          disclaimer:
            lang === 'en'
              ? 'Note: This is initial specialty guidance only, not a medical diagnosis. If symptoms are severe, please visit the ER.'
              : 'تنبيه: هذا توجيه أولي لاختيار التخصص المناسب فقط وليس تشخيصاً طبياً. في حال اشتداد الأعراض يرجى التوجه للطوارئ.'
        };
      }

      if (specInfo) {
        return {
          intent: 'unavailable_specialty',
          confidence,
          predictedSpecialty: specKey,
          lang,
          text:
            lang === 'en'
              ? `Based on your symptoms, the right specialty is **${specInfo.labelEn}**, which doesn't have a registered clinic on Dorak yet. Here are our currently open clinics if you need another specialty:`
              : `أنسب تخصص للأعراض دي هو **${specInfo.labelAr}**، لكن لا توجد عيادة مسجلة بهذا التخصص على دورك حالياً. إليك العيادات المفتوحة الآن لو احتجت تخصصاً آخر:`,
          clinicCards: sortedFastest.slice(0, 3),
          disclaimer:
            lang === 'en'
              ? 'Note: This is initial specialty guidance only, not a medical diagnosis.'
              : 'تنبيه: هذا توجيه أولي لاختيار التخصص فقط وليس تشخيصاً طبياً.'
        };
      }
    }

    // --- 4. الحجز المباشر ---
    if (intent === 'book_appointment') {
      // لو لم يطابق اسم عيادة مباشرة، نجرب مطابقة التخصص من الموديل لو الثقة عالية
      let targetClinic = matchedClinic;
      if (!targetClinic && specPred.confidence >= 0.45) {
        const bySpec = findClinicsForSpecialty(specPred.label, clinics, specialtyMeta);
        if (bySpec.length > 0) targetClinic = bySpec[0];
      }

      if (targetClinic) {
        if (!targetClinic.isOpen) {
          return {
            intent: 'book_closed',
            confidence,
            lang,
            text:
              lang === 'en'
                ? `**${targetClinic.name}** is currently closed (${targetClinic.workingHours}). Here are open clinics you can book right now:`
                : `عذراً، **${targetClinic.name}** غير متاحة للحجز حالياً (${targetClinic.workingHours}). إليك العيادات المفتوحة الآن:`,
            clinicCards: sortedFastest
          };
        }

        return {
          intent: 'book_confirm',
          confidence,
          lang,
          text:
            lang === 'en'
              ? `Great choice! Confirm your details below for **${targetClinic.name}** and you'll join the live queue immediately:`
              : `اختيار ممتاز! أكّد بياناتك هنا وهضيفك فوراً لطابور **${targetClinic.name}** برقم دور مباشر:`,
          bookingCard: targetClinic
        };
      }

      return {
        intent: 'book_choose',
        confidence,
        lang,
        text:
          lang === 'en'
            ? 'Which clinic would you like to book? Pick any open clinic below to confirm immediately:'
            : 'تحب تحجز في أي عيادة؟ اختر من العيادات المفتوحة دلوقتي واضغط **"احجز الآن"** للتأكيد الفوري:',
        clinicCards: sortedFastest
      };
    }

    // --- 5. متابعة الدور وحالة الحجز ---
    if (intent === 'track_status') {
      const lookup = findTicketInQueues(rawText, norm, clinics);
      let targetClinic = lookup ? lookup.clinic : null;
      let targetTicket = lookup ? lookup.ticket : null;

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
          confidence,
          lang,
          text:
            lang === 'en'
              ? 'You don’t have an active booking right now (and I couldn’t find that ticket number). Want to book into the fastest clinic?'
              : 'ليس لديك حجز نشط حالياً (أو لم أجد هذا الرقم في الطوابير). تحب أرشحلك أسرع عيادة وتحجز فيها دلوقتي؟',
          clinicCards: sortedFastest.slice(0, 2)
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
        confidence,
        lang,
        text:
          lang === 'en'
            ? `Here is the live status for ticket **#${targetTicket.ticketNumber}**:`
            : `إليك الحالة المباشرة لرقم **#${targetTicket.ticketNumber}** الآن:`,
        statusCard: { clinic: targetClinic, ticket: targetTicket, ahead, est }
      };
    }

    // --- 6. إلغاء الحجز ---
    if (intent === 'cancel_booking') {
      if (!activeBooking) {
        return {
          intent: 'cancel_none',
          confidence,
          lang,
          text:
            lang === 'en'
              ? 'You do not have an active booking to cancel right now.'
              : 'لا يوجد لديك حجز نشط حالياً لإلغائه.'
        };
      }

      const clinic = clinics.find((c) => c.id === activeBooking.clinicId);
      const ticket = clinic
        ? (clinic.queue || []).find((q) => q.id === activeBooking.id || q.ticketNumber === activeBooking.ticketNumber)
        : null;

      if (clinic && ticket && ticket.status !== 'cancelled' && ticket.status !== 'done') {
        if (window.Dorak.Store) {
          window.Dorak.Store.cancelTicket(clinic.id, ticket.id);
          window.Dorak.Store.saveActiveBooking(null);
        }
        return {
          intent: 'cancel_done',
          confidence,
          lang,
          text:
            lang === 'en'
              ? `Done! Your booking **#${ticket.ticketNumber}** at **${clinic.name}** has been cancelled and the clinic queue was updated.`
              : `تم إلغاء حجزك رقم **#${ticket.ticketNumber}** في **${clinic.name}** بنجاح وتحديث طابور العيادة لحظياً.`
        };
      }

      return {
        intent: 'cancel_none',
        confidence,
        lang,
        text:
          lang === 'en'
            ? 'Your booking is already completed or cancelled.'
            : 'حجزك تم إنهاؤه أو إلغاؤه بالفعل.'
      };
    }

    // --- 7. توقع وقت الدخول (Smart ETA) أو تفاصيل عيادة ---
    if (intent === 'smart_eta' || intent === 'clinic_detail') {
      if (matchedClinic) {
        return {
          intent: 'clinic_detail',
          confidence,
          lang,
          text:
            lang === 'en'
              ? matchedClinic.isOpen
                ? `At **${matchedClinic.name}**, estimated wait is **${formatMinutes(matchedClinic.estWait, 'en')}** (${matchedClinic.waitingCount} waiting • avg ${matchedClinic.avgMinutes} min/patient • fee ${matchedClinic.price} EGP).`
                : `**${matchedClinic.name}** is currently closed (${matchedClinic.workingHours}).`
              : matchedClinic.isOpen
              ? `لو حجزت دلوقتي في **${matchedClinic.name}** (${matchedClinic.doctor})، هتدخل خلال **${formatMinutes(matchedClinic.estWait, 'ar')}** (${matchedClinic.waitingCount} في الانتظار • سرعة ${matchedClinic.avgMinutes} د/مريض • الكشف ${matchedClinic.price} ج.م).`
              : `**${matchedClinic.name}** مغلقة حالياً (${matchedClinic.workingHours}).`,
          clinicCards: [matchedClinic]
        };
      }

      if (sortedByETA.length === 0) {
        return {
          intent: 'eta_none',
          confidence,
          lang,
          text: lang === 'en' ? 'All clinics are currently closed.' : 'جميع العيادات مغلقة حالياً.'
        };
      }

      return {
        intent: 'smart_eta',
        confidence,
        lang,
        text:
          lang === 'en'
            ? '**Live Estimated Wait Times** (calculated dynamically from real queue speed):'
            : '**توقع وقت الدخول لو حجزت دلوقتي** (محسوب ديناميكياً من سرعة تحرك الطابور الفعلية):',
        clinicCards: sortedByETA
      };
    }

    // --- 8. أقل زحمة / أسرع عيادة / العيادات المفتوحة ---
    if (intent === 'recommend_fastest') {
      if (sortedFastest.length === 0) {
        return {
          intent: 'none_open',
          confidence,
          lang,
          text: lang === 'en' ? 'All clinics are currently closed.' : 'جميع العيادات مغلقة حالياً.'
        };
      }
      const best = sortedFastest[0];
      return {
        intent: 'recommend',
        confidence,
        lang,
        text:
          lang === 'en'
            ? `**Fastest clinic right now:** **${best.name}** (${best.waitingCount} waiting • ${formatMinutes(best.estWait, 'en')}). Here are all open clinics:`
            : `**أسرع وأقل عيادة زحمة دلوقتي:** **${best.name}** (${best.waitingCount} في الانتظار • وقت متوقع ${formatMinutes(best.estWait, 'ar')}). إليك كل العيادات المفتوحة:`,
        clinicCards: sortedFastest
      };
    }

    // --- 9. أقرب عيادة / المواقع ---
    if (intent === 'recommend_nearest') {
      const sortedNearest = [...openClinics].sort((a, b) => (a.distanceKm || 99) - (b.distanceKm || 99));
      if (matchedClinic) {
        return {
          intent: 'recommend_nearest',
          confidence,
          lang,
          text:
            lang === 'en'
              ? `**${matchedClinic.name}** is located at **${matchedClinic.location}** (${matchedClinic.distanceKm} km away).`
              : `عنوان **${matchedClinic.name}** هو: **${matchedClinic.location}** (يبعد ${matchedClinic.distanceKm} كم).`,
          clinicCards: [matchedClinic]
        };
      }
      if (sortedNearest.length === 0) {
        return {
          intent: 'none_open',
          confidence,
          lang,
          text: lang === 'en' ? 'All clinics are currently closed.' : 'جميع العيادات مغلقة حالياً.'
        };
      }
      const nearest = sortedNearest[0];
      return {
        intent: 'recommend_nearest',
        confidence,
        lang,
        text:
          lang === 'en'
            ? `**Nearest open clinic:** **${nearest.name}** (${nearest.distanceKm} km — ${nearest.location}).`
            : `**أقرب عيادة مفتوحة لك:** **${nearest.name}** على بعد **${nearest.distanceKm} كم** (${nearest.location}):`,
        clinicCards: sortedNearest
      };
    }

    // --- 10. الأسعار وطرق الدفع ---
    if (intent === 'clinic_prices') {
      if (matchedClinic) {
        return {
          intent: 'clinic_prices',
          confidence,
          lang,
          text:
            lang === 'en'
              ? `Consultation fee at **${matchedClinic.name}** is **${matchedClinic.price} EGP**. You can pay online (Card / Wallet / Meeza) or cash at reception.`
              : `سعر الكشف في **${matchedClinic.name}** هو **${matchedClinic.price} ج.م**. تقدر تدفع أونلاين (بطاقة / محفظة / ميزة) أو كاش في الاستقبال.`,
          clinicCards: [matchedClinic]
        };
      }
      const byPrice = [...clinics].sort((a, b) => (a.price || 0) - (b.price || 0));
      const lines = byPrice.map((c) => `• **${c.name}**: ${c.price} ${lang === 'en' ? 'EGP' : 'ج.م'}`).join('\n');
      return {
        intent: 'clinic_prices',
        confidence,
        lang,
        text:
          lang === 'en'
            ? `**Consultation Prices on Dorak** (Online & Cash payment supported):\n${lines}`
            : `**أسعار الكشف في عيادات دورك** (يدعم الدفع أونلاين أو كاش في الاستقبال):\n${lines}`,
        clinicCards: sortedFastest.slice(0, 2)
      };
    }

    // --- 11. مواعيد العمل ---
    if (intent === 'clinic_hours') {
      if (matchedClinic) {
        return {
          intent: 'clinic_hours',
          confidence,
          lang,
          text:
            lang === 'en'
              ? `Working hours for **${matchedClinic.name}**: **${matchedClinic.workingHours}**.`
              : `مواعيد عمل **${matchedClinic.name}**: **${matchedClinic.workingHours}**.`,
          clinicCards: [matchedClinic]
        };
      }
      const lines = clinics.map((c) => `• **${c.name}**: ${c.workingHours}`).join('\n');
      return {
        intent: 'clinic_hours',
        confidence,
        lang,
        text:
          lang === 'en'
            ? `**Clinic Working Hours:**\n${lines}`
            : `**مواعيد عمل العيادات على دورك:**\n${lines}`
      };
    }

    // --- 12. التحية ---
    if (intent === 'greeting') {
      return {
        intent: 'greeting',
        confidence,
        lang,
        text:
          lang === 'en'
            ? 'Hello! I am **Dorak AI** (powered by our custom trained model). Ask me about the fastest clinic, wait times, prices, symptoms guidance, or say *"Book me with Dr. Ahmed"*!'
            : 'أهلاً بك في **Dorak (دورك)**! أنا مساعدك الذكي المدرب خصيصاً لـ دورك ومتصل لحظياً بالعيادات. اسألني عن أقل عيادة زحمة، أو الأسعار، أو أوصفلي عرضك، أو قولي *"احجزلي عند دكتور أحمد"*!'
      };
    }

    // --- 13. الشكر والوداع ---
    if (intent === 'thanks_bye') {
      return {
        intent: 'thanks_bye',
        confidence,
        lang,
        text:
          lang === 'en'
            ? 'You are welcome! Wishing you good health. I am here anytime you need to check queues or book a clinic.'
            : 'العفو، تحت أمرك في أي وقت! ألف سلامة عليك، ولو احتجت تحجز أو تتابع دورك أنا موجود دايماً.'
      };
    }

    // --- 14. الرد الافتراضي ---
    return {
      intent: 'fallback',
      confidence,
      lang,
      text:
        lang === 'en'
          ? 'I can help you right away! Try asking:\n• *"Which clinic is least crowded?"*\n• *"Book me with Dr. Ahmed"*\n• *"I have a toothache"*\n• *"What is my queue status?"*'
          : 'أقدر أساعدك فوراً في أي حاجة تخص العيادات والطوابير! جرّب تقولي:\n• *"إيه أقل عيادة زحمة دلوقتي؟"*\n• *"احجزلي عند دكتور أحمد"*\n• *"عندي وجع في بطني"* أو *"ضرسي بيوجعني"*\n• *"سعر الكشف كام؟"* أو *"دوري قرب؟"*'
    };
  }

  // ربط تلقائي بـ AIAssistant فور تحميل الصفحة
  function attach() {
    if (window.Dorak.AIAssistant && typeof window.Dorak.AIAssistant.setLLMProvider === 'function' && window.Dorak.ML_MODEL) {
      window.Dorak.AIAssistant.setLLMProvider(handleMessage);
      return true;
    }
    return false;
  }

  if (!attach()) {
    document.addEventListener('DOMContentLoaded', attach);
  }

  return {
    normalizeText,
    predictIntent: (text) => predict(text, window.Dorak.ML_MODEL && window.Dorak.ML_MODEL.intentModel),
    predictSpecialty: (text) => predict(text, window.Dorak.ML_MODEL && window.Dorak.ML_MODEL.specialtyModel),
    handleMessage,
    attach
  };
})();
