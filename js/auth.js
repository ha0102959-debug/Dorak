// نظام تسجيل الدخول وإنشاء الحسابات حسب الصلاحية (Role-based Auth) لمنصة Dorak (دورك)
// يدعم نوعين من الحسابات: مريض (patient) وعيادة / مركز طبي (clinic) عبر localStorage

window.Dorak = window.Dorak || {};

window.Dorak.Auth = (function () {
  const USERS_KEY = 'dorak_users_v1';
  const SESSION_KEY = 'dorak_session_v1';
  const listeners = [];

  // حسابات تجريبية جاهزة للاستخدام الفوري
  const SEED_USERS = [
    {
      id: 'user-admin-1',
      role: 'admin',
      name: 'المدير العام — Dorak',
      email: 'admin@dorak.com',
      password: 'dorak@2026'
    },
    {
      id: 'user-patient-demo',
      role: 'patient',
      name: 'أحمد سامي',
      email: 'patient@dorak.com',
      phone: '01012345678',
      password: '123456'
    },
    {
      id: 'user-clinic-1',
      role: 'clinic',
      name: 'عيادة النور للباطنة والقلب',
      doctor: 'د. أحمد المنصور',
      email: 'noor@dorak.com',
      password: '123456',
      clinicId: 'clinic-1'
    },
    {
      id: 'user-clinic-2',
      role: 'clinic',
      name: 'مركز الشفاء لطب الأطفال',
      doctor: 'د. سارة عبد الرحمن',
      email: 'shifa@dorak.com',
      password: '123456',
      clinicId: 'clinic-2'
    },
    {
      id: 'user-clinic-3',
      role: 'clinic',
      name: 'عيادة بسمة لطب وجراحة الأسنان',
      doctor: 'د. عمر الشريف',
      email: 'basma@dorak.com',
      password: '123456',
      clinicId: 'clinic-3'
    },
    {
      id: 'user-clinic-4',
      role: 'clinic',
      name: 'مركز الرؤية لطب وجراحة العيون',
      doctor: 'د. محمود التهامي',
      email: 'roya@dorak.com',
      password: '123456',
      clinicId: 'clinic-4'
    }
  ];

  function getUsers() {
    try {
      const raw = localStorage.getItem(USERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // ضمان وجود حساب المدير العام وتحديث كلمة مروره المعتمدة
          const adminUser = parsed.find((u) => u.role === 'admin');
          if (!adminUser) {
            parsed.unshift(SEED_USERS[0]);
            saveUsers(parsed);
          } else if (adminUser.password !== SEED_USERS[0].password) {
            adminUser.password = SEED_USERS[0].password;
            saveUsers(parsed);
          }
          return parsed;
        }
      }
    } catch (e) {
      // تجاهل
    }
    saveUsers(SEED_USERS);
    return [...SEED_USERS];
  }

  function saveUsers(users) {
    try {
      localStorage.setItem(USERS_KEY, JSON.stringify(users));
    } catch (e) {
      // تجاهل
    }
  }

  function getCurrentUser() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveSession(user) {
    try {
      if (user) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(user));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch (e) {
      // تجاهل
    }
    notifyListeners(user);
  }

  function subscribe(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  function notifyListeners(user) {
    listeners.forEach((fn) => {
      try {
        fn(user);
      } catch (e) {
        console.error('Auth listener error:', e);
      }
    });
    renderNavbarAuth();
  }

  function normalizeIdentifier(val) {
    return (val || '').trim().toLowerCase();
  }

  // تسجيل الدخول (يكتشف تلقائياً هل الحساب مريض أم عيادة)
  function login(identifier, password) {
    const idNorm = normalizeIdentifier(identifier);
    const pass = (password || '').trim();
    if (!idNorm || !pass) {
      return { ok: false, error: 'من فضلك أدخل البريد الإلكتروني أو الموبايل وكلمة المرور.' };
    }

    const users = getUsers();
    const matched = users.find(
      (u) =>
        (normalizeIdentifier(u.email) === idNorm || normalizeIdentifier(u.phone) === idNorm) &&
        u.password === pass
    );

    if (!matched) {
      return { ok: false, error: 'بيانات الدخول غير صحيحة. تأكد من الإيميل/الموبايل وكلمة المرور.' };
    }

    // التأكد أن العيادة المرتبطة ما زالت موجودة في المخزن المشترك
    if (matched.role === 'clinic' && window.Dorak.Store) {
      const clinics = window.Dorak.Store.getState().clinics || [];
      const exists = clinics.some((c) => c.id === matched.clinicId);
      if (!exists) {
        return { ok: false, error: 'تمت إعادة ضبط بيانات هذه العيادة. يمكنك إنشاء حساب عيادة جديد أو الدخول بحساب تجريبي.' };
      }
    }

    const sessionUser = {
      id: matched.id,
      role: matched.role,
      name: matched.name,
      email: matched.email || '',
      phone: matched.phone || '',
      clinicId: matched.clinicId || null
    };
    saveSession(sessionUser);
    return { ok: true, user: sessionUser };
  }

  // إنشاء حساب مريض جديد
  function registerPatient({ name, contact, password }) {
    const cleanName = (name || '').trim();
    const cleanContact = (contact || '').trim();
    const cleanPass = (password || '').trim();

    if (!cleanName || !cleanContact || cleanPass.length < 4) {
      return { ok: false, error: 'يرجى إدخال الاسم ورقم الموبايل أو الإيميل وكلمة مرور (4 أحرف على الأقل).' };
    }

    const isEmail = cleanContact.includes('@');
    const idNorm = normalizeIdentifier(cleanContact);
    const users = getUsers();

    const exists = users.some(
      (u) => normalizeIdentifier(u.email) === idNorm || normalizeIdentifier(u.phone) === idNorm
    );
    if (exists) {
      return { ok: false, error: 'هذا البريد الإلكتروني أو رقم الموبايل مسجل بالفعل. جرّب تسجيل الدخول.' };
    }

    const newUser = {
      id: `user-p-${Date.now()}`,
      role: 'patient',
      name: cleanName,
      email: isEmail ? cleanContact : '',
      phone: isEmail ? '' : cleanContact,
      password: cleanPass
    };

    users.push(newUser);
    saveUsers(users);

    const sessionUser = {
      id: newUser.id,
      role: 'patient',
      name: newUser.name,
      email: newUser.email,
      phone: newUser.phone,
      clinicId: null
    };
    saveSession(sessionUser);
    return { ok: true, user: sessionUser };
  }

  // إنشاء حساب عيادة / مركز طبي جديد + إضافتها فعلياً في بوابة المريض
  function registerClinic({ clinicName, doctorName, specialty, price, area, address, mapsUrl, email, password }) {
    const cleanClinic = (clinicName || '').trim();
    const cleanDoctor = (doctorName || '').trim();
    const cleanSpec = (specialty || '').trim();
    const cleanPrice = Number(price) || 250;
    const cleanArea = (area || '').trim();
    const cleanAddress = (address || '').trim();
    const cleanMapsUrl = (mapsUrl || '').trim();
    const cleanEmail = (email || '').trim();
    const cleanPass = (password || '').trim();

    if (!cleanClinic || !cleanDoctor || !cleanSpec || !cleanArea || !cleanAddress || !cleanEmail || cleanPass.length < 4) {
      return { ok: false, error: 'يرجى ملء جميع بيانات العيادة (بما فيها المنطقة والعنوان) وإدخال كلمة مرور (4 أحرف على الأقل).' };
    }

    const users = getUsers();
    const emailNorm = normalizeIdentifier(cleanEmail);
    if (users.some((u) => normalizeIdentifier(u.email) === emailNorm)) {
      return { ok: false, error: 'هذا البريد الإلكتروني مسجل بالفعل. جرّب تسجيل الدخول.' };
    }

    // إضافة العيادة فعلياً للمخزن المشترك لتظهر فوراً في بوابة المريض
    const createdClinic = window.Dorak.Store.addClinic({
      name: cleanClinic,
      doctor: cleanDoctor,
      specialty: cleanSpec,
      price: cleanPrice,
      area: cleanArea,
      address: cleanAddress,
      mapsUrl: cleanMapsUrl
    });

    const newUser = {
      id: `user-c-${Date.now()}`,
      role: 'clinic',
      name: createdClinic.name,
      doctor: createdClinic.doctor,
      email: cleanEmail,
      password: cleanPass,
      clinicId: createdClinic.id
    };

    users.push(newUser);
    saveUsers(users);

    const sessionUser = {
      id: newUser.id,
      role: 'clinic',
      name: newUser.name,
      email: newUser.email,
      phone: '',
      clinicId: createdClinic.id
    };
    saveSession(sessionUser);
    return { ok: true, user: sessionUser, clinic: createdClinic };
  }

  function logout() {
    try {
      sessionStorage.removeItem('dorak_selected_clinic_id');
    } catch (e) {
      // تجاهل
    }
    saveSession(null);
  }

  // =========================================================================
  // واجهة نافذة تسجيل الدخول / إنشاء الحساب (Glassmorphism Modal)
  // =========================================================================
  let modalMode = 'login'; // login | register
  let registerRole = 'patient'; // patient | clinic

  function ensureAuthModalDom() {
    if (document.getElementById('dorak-auth-modal')) return;

    const modalHtml = `
      <div id="dorak-auth-modal" class="hidden fixed inset-0 z-50 flex items-center justify-center p-4">
        <div id="dorak-auth-backdrop" class="fixed inset-0 bg-slate-900/50 backdrop-blur-sm"></div>
        <div class="relative z-10 w-full max-w-md max-h-[92vh] overflow-y-auto glass-chat rounded-3xl p-6 animate-fade-up">
          <!-- الرأس -->
          <div class="flex items-start justify-between gap-3 mb-5">
            <div class="flex items-center gap-3">
              <div class="dorak-brand-badge w-11 h-11 rounded-2xl p-1.5 flex items-center justify-center shrink-0">
                <img src="assets/dorak-icon.svg" alt="Dorak" class="w-full h-full object-contain" />
              </div>
              <div>
                <h3 id="auth-modal-title" class="text-lg font-black text-[#0F172A]">تسجيل الدخول</h3>
                <p class="text-xs text-slate-500">منصة Dorak لإدارة طوابير العيادات</p>
              </div>
            </div>
            <button id="dorak-auth-close" type="button" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer" aria-label="إغلاق">
              ${window.Dorak.Icons.svg('x', 'w-4 h-4')}
            </button>
          </div>

          <!-- التبديل بين تسجيل الدخول وإنشاء حساب -->
          <div class="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100/90 mb-5">
            <button id="auth-tab-login" type="button" class="py-2 rounded-xl text-xs font-extrabold transition cursor-pointer">
              تسجيل الدخول
            </button>
            <button id="auth-tab-register" type="button" class="py-2 rounded-xl text-xs font-extrabold transition cursor-pointer">
              إنشاء حساب جديد
            </button>
          </div>

          <!-- رسالة الخطأ -->
          <div id="auth-error-box" class="hidden mb-4 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold"></div>

          <!-- نموذج تسجيل الدخول -->
          <form id="auth-login-form" class="space-y-3.5">
            <div>
              <label for="login-identifier" class="block text-xs font-bold text-slate-700 mb-1">البريد الإلكتروني أو رقم الموبايل</label>
              <input id="login-identifier" type="text" required placeholder="مثال: patient@dorak.com أو noor@dorak.com" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
            </div>
            <div>
              <label for="login-password" class="block text-xs font-bold text-slate-700 mb-1">كلمة المرور</label>
              <input id="login-password" type="password" required placeholder="••••••" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
            </div>
            <button type="submit" class="w-full py-3 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-extrabold text-sm shadow-sm transition cursor-pointer inline-flex items-center justify-center gap-2">
              ${window.Dorak.Icons.svg('log-in', 'w-4 h-4')}
              <span>دخول إلى حسابي</span>
            </button>

            <!-- حسابات تجريبية سريعة -->
            <div class="pt-3 border-t border-slate-200/70 space-y-2">
              <div class="text-[11px] font-bold text-slate-500 text-center">دخول سريع بحساب تجريبي جاهز (كلمة المرور: 123456)</div>
              <div class="grid grid-cols-3 gap-1.5">
                <button id="demo-login-patient" type="button" class="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#0D9488] border border-teal-200 text-[11px] font-bold transition cursor-pointer">
                  ${window.Dorak.Icons.svg('user', 'w-3.5 h-3.5')}
                  <span>مريض</span>
                </button>
                <button id="demo-login-clinic" type="button" class="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#0F172A] border border-slate-200 text-[11px] font-bold transition cursor-pointer">
                  ${window.Dorak.Icons.svg('building-2', 'w-3.5 h-3.5 text-[#0D9488]')}
                  <span>عيادة النور</span>
                </button>
                <button id="demo-login-admin" type="button" class="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-[11px] font-bold transition cursor-pointer">
                  ${window.Dorak.Icons.svg('shield', 'w-3.5 h-3.5 text-[#10B981]')}
                  <span>المدير (Admin)</span>
                </button>
              </div>
            </div>
          </form>

          <!-- نموذج إنشاء حساب جديد -->
          <div id="auth-register-wrapper" class="hidden space-y-4">
            <!-- اختيار نوع الحساب: مريض أو عيادة -->
            <div class="grid grid-cols-2 gap-2">
              <button id="role-tab-patient" type="button" class="flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border text-xs font-extrabold transition cursor-pointer">
                ${window.Dorak.Icons.svg('user', 'w-4 h-4')}
                <span>حساب مريض</span>
              </button>
              <button id="role-tab-clinic" type="button" class="flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border text-xs font-extrabold transition cursor-pointer">
                ${window.Dorak.Icons.svg('building-2', 'w-4 h-4')}
                <span>عيادة / مركز طبي</span>
              </button>
            </div>

            <!-- فورم مريض -->
            <form id="auth-register-patient-form" class="space-y-3">
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">الاسم بالكامل</label>
                <input name="name" type="text" required placeholder="مثال: سارة محمود" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">رقم الموبايل أو البريد الإلكتروني</label>
                <input name="contact" type="text" required placeholder="01xxxxxxxxx أو email@example.com" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">كلمة المرور</label>
                <input name="password" type="password" required minlength="4" placeholder="4 أحرف على الأقل" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
              </div>
              <button type="submit" class="w-full py-3 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white font-extrabold text-sm shadow-sm transition cursor-pointer inline-flex items-center justify-center gap-2">
                ${window.Dorak.Icons.svg('user-plus', 'w-4 h-4')}
                <span>إنشاء حساب مريض والدخول</span>
              </button>
            </form>

            <!-- فورم عيادة / مركز طبي -->
            <form id="auth-register-clinic-form" class="hidden space-y-3">
              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">اسم العيادة / المركز</label>
                  <input name="clinicName" type="text" required placeholder="عيادة الأمل" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">اسم الدكتور</label>
                  <input name="doctorName" type="text" required placeholder="د. حسام علي" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
                </div>
              </div>
              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">التخصص</label>
                  <input name="specialty" type="text" required placeholder="جلدية / عظام / باطنة..." class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">سعر الكشف (ج.م)</label>
                  <input name="price" type="number" min="50" step="10" required value="250" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
                </div>
              </div>
              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">المنطقة</label>
                  <input name="area" type="text" required placeholder="مثال: مدينة نصر" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-700 mb-1">العنوان بالتفصيل</label>
                  <input name="address" type="text" required placeholder="شارع، رقم العمارة، الدور" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
                </div>
              </div>
              <div class="space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <label for="clinic-maps-url" class="block text-xs font-bold text-slate-700">رابط الموقع على خرائط جوجل (اختياري)</label>
                  <a href="https://www.google.com/maps" target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-[11px] font-bold text-[#0D9488] hover:underline">
                    <span>فتح خرائط جوجل</span>
                    ${window.Dorak.Icons.svg('external-link', 'w-3 h-3')}
                  </a>
                </div>
                <div class="flex items-center gap-1.5">
                  <input id="clinic-maps-url" name="mapsUrl" type="url" dir="ltr" placeholder="https://maps.google.com/..." class="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#0D9488]" />
                  <button
                    id="clinic-locate-btn"
                    type="button"
                    class="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-[#0D9488] border border-teal-200 text-[11px] font-bold transition cursor-pointer shrink-0"
                    title="تحديد موقعك الحالي تلقائياً وإضافته كرابط خرائط جوجل"
                  >
                    ${window.Dorak.Icons.svg('navigation', 'w-3.5 h-3.5')}
                    <span>موقعي الحالي</span>
                  </button>
                </div>
                <p id="clinic-maps-hint" class="text-[10px] text-slate-500">الصق رابط موقع العيادة من Google Maps أو اضغط "موقعي الحالي" لتعبئته تلقائياً.</p>
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">البريد الإلكتروني للعيادة</label>
                <input name="email" type="email" required placeholder="clinic@example.com" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">كلمة المرور</label>
                <input name="password" type="password" required minlength="4" placeholder="4 أحرف على الأقل" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#0D9488]" />
              </div>
              <button type="submit" class="w-full py-3 rounded-xl bg-[#10B981] hover:bg-emerald-600 text-white font-extrabold text-sm shadow-sm transition cursor-pointer inline-flex items-center justify-center gap-2">
                ${window.Dorak.Icons.svg('building-2', 'w-4 h-4')}
                <span>تسجيل العيادة وفتح لوحة التحكم</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHtml);

    // ربط الأحداث
    document.getElementById('dorak-auth-close').addEventListener('click', closeAuthModal);
    document.getElementById('dorak-auth-backdrop').addEventListener('click', closeAuthModal);
    document.getElementById('auth-tab-login').addEventListener('click', () => setModalMode('login'));
    document.getElementById('auth-tab-register').addEventListener('click', () => setModalMode('register'));
    document.getElementById('role-tab-patient').addEventListener('click', () => setRegisterRole('patient'));
    document.getElementById('role-tab-clinic').addEventListener('click', () => setRegisterRole('clinic'));

    // أزرار الدخول التجريبي السريع
    document.getElementById('demo-login-patient').addEventListener('click', () => {
      const res = login('patient@dorak.com', '123456');
      if (res.ok) handlePostAuthRedirect(res.user);
    });
    document.getElementById('demo-login-clinic').addEventListener('click', () => {
      const res = login('noor@dorak.com', '123456');
      if (res.ok) handlePostAuthRedirect(res.user);
    });
    document.getElementById('demo-login-admin').addEventListener('click', () => {
      const res = login('admin@dorak.com', 'dorak@2026');
      if (res.ok) handlePostAuthRedirect(res.user);
    });

    // إرسال تسجيل الدخول
    document.getElementById('auth-login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const idVal = document.getElementById('login-identifier').value;
      const passVal = document.getElementById('login-password').value;
      const res = login(idVal, passVal);
      if (!res.ok) {
        showAuthError(res.error);
        return;
      }
      e.target.reset();
      handlePostAuthRedirect(res.user);
    });

    // إرسال تسجيل مريض
    document.getElementById('auth-register-patient-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const res = registerPatient({
        name: fd.get('name'),
        contact: fd.get('contact'),
        password: fd.get('password')
      });
      if (!res.ok) {
        showAuthError(res.error);
        return;
      }
      e.target.reset();
      handlePostAuthRedirect(res.user);
    });

    // زر تحديد الموقع الحالي تلقائياً كرابط Google Maps
    const locateBtn = document.getElementById('clinic-locate-btn');
    if (locateBtn) {
      locateBtn.addEventListener('click', () => {
        const mapsInput = document.getElementById('clinic-maps-url');
        const hintEl = document.getElementById('clinic-maps-hint');
        if (!navigator.geolocation) {
          if (hintEl) hintEl.textContent = 'المتصفح لا يدعم تحديد الموقع تلقائياً، يمكنك لصق الرابط من خرائط جوجل يدوياً.';
          return;
        }
        if (hintEl) hintEl.textContent = 'جاري تحديد موقعك الحالي...';
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const lat = pos.coords.latitude.toFixed(6);
            const lng = pos.coords.longitude.toFixed(6);
            if (mapsInput) mapsInput.value = `https://www.google.com/maps?q=${lat},${lng}`;
            if (hintEl) hintEl.textContent = 'تم تحديد موقعك وإضافة رابط خرائط جوجل بنجاح.';
          },
          () => {
            if (hintEl) hintEl.textContent = 'لم يتم السماح بتحديد الموقع، يمكنك فتح خرائط جوجل ونسخ الرابط ولصقه هنا.';
          },
          { enableHighAccuracy: true, timeout: 8000 }
        );
      });
    }

    // إرسال تسجيل عيادة جديدة
    document.getElementById('auth-register-clinic-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const res = registerClinic({
        clinicName: fd.get('clinicName'),
        doctorName: fd.get('doctorName'),
        specialty: fd.get('specialty'),
        price: fd.get('price'),
        area: fd.get('area'),
        address: fd.get('address'),
        mapsUrl: fd.get('mapsUrl'),
        email: fd.get('email'),
        password: fd.get('password')
      });
      if (!res.ok) {
        showAuthError(res.error);
        return;
      }
      e.target.reset();
      handlePostAuthRedirect(res.user);
    });
  }

  function showAuthError(msg) {
    const box = document.getElementById('auth-error-box');
    if (!box) return;
    if (!msg) {
      box.classList.add('hidden');
      box.textContent = '';
    } else {
      box.textContent = msg;
      box.classList.remove('hidden');
    }
  }

  function setModalMode(mode) {
    modalMode = mode;
    showAuthError('');
    const titleEl = document.getElementById('auth-modal-title');
    const loginTab = document.getElementById('auth-tab-login');
    const regTab = document.getElementById('auth-tab-register');
    const loginForm = document.getElementById('auth-login-form');
    const regWrap = document.getElementById('auth-register-wrapper');

    if (mode === 'login') {
      titleEl.textContent = 'تسجيل الدخول';
      loginTab.className = 'py-2 rounded-xl text-xs font-extrabold bg-white text-[#0F172A] shadow-xs transition cursor-pointer';
      regTab.className = 'py-2 rounded-xl text-xs font-extrabold text-slate-500 hover:text-slate-700 transition cursor-pointer';
      loginForm.classList.remove('hidden');
      regWrap.classList.add('hidden');
    } else {
      titleEl.textContent = 'إنشاء حساب جديد';
      regTab.className = 'py-2 rounded-xl text-xs font-extrabold bg-white text-[#0F172A] shadow-xs transition cursor-pointer';
      loginTab.className = 'py-2 rounded-xl text-xs font-extrabold text-slate-500 hover:text-slate-700 transition cursor-pointer';
      loginForm.classList.add('hidden');
      regWrap.classList.remove('hidden');
      setRegisterRole(registerRole);
    }
  }

  function setRegisterRole(role) {
    registerRole = role;
    showAuthError('');
    const pTab = document.getElementById('role-tab-patient');
    const cTab = document.getElementById('role-tab-clinic');
    const pForm = document.getElementById('auth-register-patient-form');
    const cForm = document.getElementById('auth-register-clinic-form');

    const activeCls = 'flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border-2 border-[#0D9488] bg-teal-50/70 text-[#0D9488] text-xs font-extrabold transition cursor-pointer';
    const idleCls = 'flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border border-slate-200 bg-white/75 text-slate-600 text-xs font-bold transition cursor-pointer';

    if (role === 'patient') {
      pTab.className = activeCls;
      cTab.className = idleCls;
      pForm.classList.remove('hidden');
      cForm.classList.add('hidden');
    } else {
      cTab.className = activeCls;
      pTab.className = idleCls;
      cForm.classList.remove('hidden');
      pForm.classList.add('hidden');
    }
  }

  function handlePostAuthRedirect(user) {
    closeAuthModal();
    const path = (window.location.pathname || '').toLowerCase();
    const isOnDashboard = path.endsWith('dashboard.html');
    const isOnAdmin = path.endsWith('admin.html');

    if (user.role === 'admin') {
      if (!isOnAdmin) {
        window.location.href = 'admin.html';
      }
    } else if (user.role === 'clinic') {
      if (!isOnDashboard) {
        window.location.href = 'dashboard.html';
      }
    } else {
      if (isOnDashboard || isOnAdmin) {
        window.location.href = 'index.html';
      }
    }
  }

  function openAuthModal(mode = 'login', role = 'patient') {
    ensureAuthModalDom();
    registerRole = role;
    setModalMode(mode);
    document.getElementById('dorak-auth-modal').classList.remove('hidden');
  }

  function closeAuthModal() {
    const modal = document.getElementById('dorak-auth-modal');
    if (modal) modal.classList.add('hidden');
  }

  // تحديث منطقة الحساب في الشريط العلوي (Navbar) تلقائياً في كل الصفحات
  function renderNavbarAuth() {
    const container = document.getElementById('navbar-auth-slot');
    if (!container) return;

    const user = getCurrentUser();
    if (!user) {
      container.innerHTML = `
        <button
          id="open-auth-btn"
          type="button"
          class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/75 hover:bg-white border border-slate-200 text-[#0F172A] text-xs font-bold shadow-xs transition cursor-pointer"
        >
          ${window.Dorak.Icons.svg('log-in', 'w-4 h-4 text-[#0D9488]')}
          <span>تسجيل الدخول</span>
        </button>
      `;
      const btn = document.getElementById('open-auth-btn');
      if (btn) btn.addEventListener('click', () => openAuthModal('login'));
      return;
    }

    const roleIcon = user.role === 'admin' ? 'shield' : user.role === 'clinic' ? 'building-2' : 'user';
    const roleLabel = user.role === 'admin' ? 'المدير العام' : user.role === 'clinic' ? 'حساب عيادة' : 'مريض';
    const badgeHref = user.role === 'admin' ? 'admin.html' : user.role === 'clinic' ? 'dashboard.html' : '#';

    container.innerHTML = `
      <div class="inline-flex items-center gap-2">
        <a href="${badgeHref}" class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-xs hover:bg-teal-100/70 transition">
          <span class="text-[#0D9488]">${window.Dorak.Icons.svg(roleIcon, 'w-3.5 h-3.5')}</span>
          <div class="leading-tight">
            <div class="font-extrabold text-[#0F172A] max-w-[120px] truncate">${user.name}</div>
            <div class="text-[10px] font-semibold text-[#0D9488] hidden sm:block">${roleLabel}</div>
          </div>
        </a>
        <button
          id="navbar-logout-btn"
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition cursor-pointer"
          title="تسجيل الخروج"
        >
          ${window.Dorak.Icons.svg('log-out', 'w-3.5 h-3.5')}
          <span class="hidden sm:inline">خروج</span>
        </button>
      </div>
    `;

    const logoutBtn = document.getElementById('navbar-logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        logout();
      });
    }
  }

  // مزامنة تسجيل الدخول/الخروج بين التبويبات
  window.addEventListener('storage', (e) => {
    if (e.key === SESSION_KEY) {
      notifyListeners(getCurrentUser());
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    getUsers(); // تهيئة الحسابات التجريبية
    renderNavbarAuth();
  });

  return {
    getCurrentUser,
    login,
    registerPatient,
    registerClinic,
    logout,
    subscribe,
    openAuthModal,
    closeAuthModal,
    renderNavbarAuth
  };
})();
