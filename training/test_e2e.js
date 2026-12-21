// اختبار شامل End-to-End: الموديل + المخزن الحقيقي + العيادات + الحجز والإلغاء من الشات
// التشغيل: node training/test_e2e.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const mem = {};
const sandbox = {
  console, setInterval() {}, setTimeout,
  localStorage: { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => (mem[k] = String(v)), removeItem: (k) => delete mem[k] },
  document: { addEventListener() {} }
};
sandbox.window = sandbox;
sandbox.window.addEventListener = () => {};
vm.createContext(sandbox);
for (const f of ['js/mockData.js', 'js/store.js', 'js/dorak-model.js', 'js/ml-engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox);
}
const D = sandbox.Dorak;

function ctx() {
  const s = D.Store;
  return {
    clinics: s.getState().clinics.map((c) => ({ ...c, waitingCount: s.getWaitingCount(c), avgMinutes: s.getAvgMinutes(c), estWait: s.getEstimatedWaitForNewBooking(c) })),
    activeBooking: s.getActiveBooking()
  };
}

let pass = 0, total = 0;
function check(msg, predicate, label) {
  total++;
  const res = D.MLEngine.handleMessage(msg, ctx());
  const ok = predicate(res);
  if (ok) pass++;
  const cards = (res.clinicCards || []).map((c) => c.name).slice(0, 2).join(' | ');
  console.log(`${ok ? 'OK  ' : 'FAIL'} [${res.intent}] ${label}\n      > ${msg}\n      < ${res.text.split('\n')[0].slice(0, 110)}${cards ? `\n        cards: ${cards}` : ''}${res.bookingCard ? `\n        booking: ${res.bookingCard.name}` : ''}`);
  return res;
}

check('ضرسي بيوجعني جامد', (r) => r.clinicCards && r.clinicCards[0].id === 'clinic-3', 'symptom -> dental clinic');
check('ابني سخن ومش بياكل', (r) => r.clinicCards && r.clinicCards[0].id === 'clinic-2', 'symptom -> pediatrics');
check('عندي طفح جلدي وحكة', (r) => r.intent === 'unavailable_specialty', 'dermatology not registered yet');
check('صدري بيوجعني جامد ومش قادر اتنفس', (r) => r.intent === 'emergency', 'emergency');
check('احجزلي عند دكتور احمد', (r) => r.bookingCard && r.bookingCard.id === 'clinic-1', 'book specific doctor');
check('عايز احجز عيون', (r) => r.intent === 'book_closed', 'eye clinic is closed -> alternatives');
check('ايه اقل عيادة زحمة', (r) => r.intent === 'recommend' && r.clinicCards.length > 0, 'fastest clinic');
check('كشف الاسنان بكام', (r) => r.intent === 'clinic_prices' && /250/.test(r.text), 'price of dental');
check('مركز الرؤية بيفتح امتى', (r) => r.intent === 'clinic_hours' && r.clinicCards[0].id === 'clinic-4', 'hours of eye clinic');
check('شوفلي رقم 25', (r) => r.intent === 'track_found', 'track ticket by number');

// إضافة عيادة جلدية جديدة واعتمادها -> لازم الموديل يرشحها تلقائياً
const derm = D.Store.addClinic({ name: 'عيادة ديرما كير', doctor: 'د. ليلى حسن', specialty: 'جلدية وتجميل', price: 300, area: 'الدقي', address: 'شارع التحرير' });
D.Store.approveClinic(derm.id);
check('عندي طفح جلدي وحكة', (r) => r.clinicCards && r.clinicCards[0].id === derm.id, 'NEW dermatology clinic auto-recommended');

// حجز ثم إلغاء من الشات
const b = D.Store.addBooking('clinic-1', 'مريض تجريبي', '01000000000', { paymentMethod: 'cash' });
check('دوري قرب؟', (r) => r.intent === 'track_found' && r.statusCard.ticket.id === b.id, 'track my active booking');
check('عايز الغي حجزي', (r) => r.intent === 'cancel_done', 'cancel booking from chat');
console.log(`  ticket status after cancel: ${D.Store.getState().clinics.find((c) => c.id === 'clinic-1').queue.find((q) => q.id === b.id).status}`);

console.log(`\nE2E: ${pass}/${total} passed`);
