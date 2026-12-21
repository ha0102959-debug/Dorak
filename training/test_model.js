// اختبار الموديل المدرب على جمل جديدة لم يرها أثناء التدريب
// التشغيل: node training/test_model.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const sandbox = { window: {}, document: { addEventListener() {} }, console };
sandbox.window.Dorak = {};
vm.createContext(sandbox);
for (const f of ['js/mockData.js', 'js/dorak-model.js', 'js/ml-engine.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox);
}
const D = sandbox.window.Dorak;

const intentTests = [
  ['صدري واجعني جامد ومش عارف اتنفس', 'emergency'],
  ['في حد اغمى عليه هنا', 'emergency'],
  ['عايز احجز عند دكتورة سارة', 'book_appointment'],
  ['ينفع تحجزلي كشف عيون', 'book_appointment'],
  ['انا رقم 13 فاضل كتير', 'track_status'],
  ['هو دوري لسه', 'track_status'],
  ['عايز الغي الميعاد', 'cancel_booking'],
  ['الانتظار هياخد قد ايه دلوقتي', 'smart_eta'],
  ['انهي عيادة فاضية دلوقتي', 'recommend_fastest'],
  ['فين اقرب دكتور ليا', 'recommend_nearest'],
  ['كشف الباطنة بكام', 'clinic_prices'],
  ['العيادة بتفتح امتى', 'clinic_hours'],
  ['مش عارف اكشف فين', 'ask_symptom_menu'],
  ['ازيكم', 'greeting'],
  ['متشكر يا باشا', 'thanks_bye'],
  ['عندي مغص ووجع في معدتي', 'symptom_triage'],
  ['which clinic has the shortest wait', 'recommend_fastest'],
  ['book me with the dentist', 'book_appointment'],
  ['thank you so much', 'thanks_bye']
];

const specTests = [
  ['ضرسي وارم ومش قادر امضغ', 'dentistry'],
  ['بنتي سخنة ومش بتاكل', 'pediatrics'],
  ['عيني بتحرقني ومش شايف كويس', 'ophthalmology'],
  ['عندي حكة وحبوب في جسمي', 'dermatology'],
  ['ضهري وركبتي واجعني', 'orthopedics'],
  ['مراتي حامل ومحتاجة متابعة', 'obgyn'],
  ['ودني بتصفر وزوري ملتهب', 'ent'],
  ['صداع نصفي وتنميل', 'neurology'],
  ['عندي كحة وسخونية', 'internal_cardio'],
  ['my tooth is killing me', 'dentistry'],
  ['knee and back pain', 'orthopedics']
];

function run(name, tests, fn) {
  let ok = 0;
  console.log(`\n=== ${name} ===`);
  for (const [text, expected] of tests) {
    const p = fn(text);
    const pass = p.label === expected;
    if (pass) ok++;
    console.log(`${pass ? 'OK  ' : 'FAIL'} ${(p.confidence * 100).toFixed(0).padStart(3)}%  ${p.label.padEnd(18)} <- ${text}${pass ? '' : `  (expected ${expected})`}`);
  }
  console.log(`Accuracy: ${ok}/${tests.length} (${((ok / tests.length) * 100).toFixed(0)}%)`);
}

run('Intent Model', intentTests, D.MLEngine.predictIntent);
run('Specialty Model', specTests, D.MLEngine.predictSpecialty);

const t0 = Date.now();
for (let i = 0; i < 1000; i++) D.MLEngine.predictIntent('عايز احجز عند دكتور احمد');
console.log(`\nSpeed: ${((Date.now() - t0) / 1000).toFixed(3)} ms per prediction`);
