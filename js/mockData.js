// بيانات تجريبية مبدئية (Initial Seed Data) لـ 4 عيادات في منصة Dorak (دورك)
// تُستخدم لتهيئة الحالة المشتركة (Shared State) أول مرة أو عند إعادة الضبط

window.Dorak = window.Dorak || {};

window.Dorak.STATUS_META = {
  available: {
    key: 'available',
    label: 'متاح وهادي',
    dotColor: '#10B981',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    badgeBorder: 'border-emerald-200',
    canBook: true
  },
  moderate: {
    key: 'moderate',
    label: 'زحمة متوسطة',
    dotColor: '#F59E0B',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-700',
    badgeBorder: 'border-amber-200',
    canBook: true
  },
  closed: {
    key: 'closed',
    label: 'مغلق أو مكتمل',
    dotColor: '#EF4444',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    badgeBorder: 'border-rose-200',
    canBook: false
  },
  pending: {
    key: 'pending',
    label: 'قيد المراجعة',
    dotColor: '#F59E0B',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-700',
    badgeBorder: 'border-amber-200',
    canBook: false
  },
  suspended: {
    key: 'suspended',
    label: 'موقوفة مؤقتاً',
    dotColor: '#EF4444',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    badgeBorder: 'border-rose-200',
    canBook: false
  }
};

window.Dorak.INITIAL_CLINICS = [
  {
    id: 'clinic-1',
    name: 'عيادة النور للباطنة والقلب',
    specialty: 'باطنة وقلب',
    doctor: 'د. أحمد المنصور',
    doctorTitle: 'استشاري أمراض الباطنة والقلب',
    location: 'مدينة نصر - شارع عباس العقاد',
    distanceKm: 1.2,
    isOpen: true,
    currentTicket: 12,
    currentPatient: 'أ. كريم محمود',
    lastTicket: 14,
    recentDurations: [7, 8, 9, 8],
    price: 350,
    workingHours: '10:00 ص - 10:00 م',
    rating: 4.9,
    icon: 'heart',
    stats: {
      todayBookings: 14,
      monthBookings: 318,
      cancelledToday: 1
    },
    queue: [
      { id: 'c1-12', ticketNumber: 12, patientName: 'أ. كريم محمود', phone: '01011223344', status: 'in_progress', paymentMethod: 'online', onlineChannel: 'بطاقة بنكية', amount: 350, bookedAt: '2026-12-18T00:15:00Z' },
      { id: 'c1-13', ticketNumber: 13, patientName: 'أ. طارق إبراهيم', phone: '01122334455', status: 'waiting', paymentMethod: 'cash', amount: 350, bookedAt: '2026-12-18T00:25:00Z' },
      { id: 'c1-14', ticketNumber: 14, patientName: 'أ. مريم خالد', phone: '01233445566', status: 'waiting', paymentMethod: 'online', onlineChannel: 'محفظة إلكترونية', amount: 350, bookedAt: '2026-12-18T00:35:00Z' }
    ]
  },
  {
    id: 'clinic-2',
    name: 'مركز الشفاء لطب الأطفال',
    specialty: 'أطفال وحديثي الولادة',
    doctor: 'د. سارة عبد الرحمن',
    doctorTitle: 'استشاري طب الأطفال وحديثي الولادة',
    location: 'المعادي - شارع 9',
    distanceKm: 2.8,
    isOpen: true,
    currentTicket: 24,
    currentPatient: 'الطفل ياسين محمد',
    lastTicket: 30,
    recentDurations: [9, 11, 10, 12],
    price: 300,
    workingHours: '11:00 ص - 9:00 م',
    rating: 4.8,
    icon: 'baby',
    stats: {
      todayBookings: 30,
      monthBookings: 542,
      cancelledToday: 3
    },
    queue: [
      { id: 'c2-24', ticketNumber: 24, patientName: 'الطفل ياسين محمد', phone: '01099887766', status: 'in_progress', paymentMethod: 'online', onlineChannel: 'ميزة', amount: 300, bookedAt: '2026-12-18T00:10:00Z' },
      { id: 'c2-25', ticketNumber: 25, patientName: 'الطفلة ليلى أحمد', phone: '01055443322', status: 'waiting', paymentMethod: 'cash', amount: 300, bookedAt: '2026-12-18T00:18:00Z' },
      { id: 'c2-26', ticketNumber: 26, patientName: 'الطفل آدم سامح', phone: '01144556677', status: 'waiting', paymentMethod: 'online', onlineChannel: 'بطاقة بنكية', amount: 300, bookedAt: '2026-12-18T00:22:00Z' },
      { id: 'c2-27', ticketNumber: 27, patientName: 'الطفلة فريدة علي', phone: '01266778899', status: 'waiting', paymentMethod: 'cash', amount: 300, bookedAt: '2026-12-18T00:28:00Z' },
      { id: 'c2-28', ticketNumber: 28, patientName: 'الطفل عمر حسام', phone: '01511223344', status: 'waiting', paymentMethod: 'online', onlineChannel: 'محفظة إلكترونية', amount: 300, bookedAt: '2026-12-18T00:34:00Z' },
      { id: 'c2-29', ticketNumber: 29, patientName: 'الطفلة ملك شريف', phone: '01077889900', status: 'waiting', paymentMethod: 'cash', amount: 300, bookedAt: '2026-12-18T00:40:00Z' },
      { id: 'c2-30', ticketNumber: 30, patientName: 'الطفل حمزة وائل', phone: '01188990011', status: 'waiting', paymentMethod: 'online', onlineChannel: 'بطاقة بنكية', amount: 300, bookedAt: '2026-12-18T00:45:00Z' }
    ]
  },
  {
    id: 'clinic-3',
    name: 'عيادة بسمة لطب وجراحة الأسنان',
    specialty: 'أسنان',
    doctor: 'د. عمر الشريف',
    doctorTitle: 'أخصائي تجميل وزراعة الأسنان',
    location: 'مصر الجديدة - الكوربة',
    distanceKm: 0.9,
    isOpen: true,
    currentTicket: 5,
    currentPatient: 'أ. ندى حسن',
    lastTicket: 6,
    recentDurations: [14, 16, 15],
    price: 250,
    workingHours: '12:00 م - 10:00 م',
    rating: 4.9,
    icon: 'sparkles',
    stats: {
      todayBookings: 6,
      monthBookings: 184,
      cancelledToday: 0
    },
    queue: [
      { id: 'c3-5', ticketNumber: 5, patientName: 'أ. ندى حسن', phone: '01033445566', status: 'in_progress', paymentMethod: 'online', onlineChannel: 'بطاقة بنكية', amount: 250, bookedAt: '2026-12-18T00:20:00Z' },
      { id: 'c3-6', ticketNumber: 6, patientName: 'أ. مصطفى كامل', phone: '01155667788', status: 'waiting', paymentMethod: 'cash', amount: 250, bookedAt: '2026-12-18T00:32:00Z' }
    ]
  },
  {
    id: 'clinic-4',
    name: 'مركز الرؤية لطب وجراحة العيون',
    specialty: 'عيون',
    doctor: 'د. محمود التهامي',
    doctorTitle: 'أستاذ طب وجراحة العيون والليزك',
    location: 'المهندسين - شارع جامعة الدول',
    distanceKm: 4.5,
    isOpen: false,
    currentTicket: 40,
    currentPatient: 'اكتمل العدد لليوم',
    lastTicket: 40,
    recentDurations: [12, 11, 13],
    price: 400,
    workingHours: 'يفتح غداً 9:00 ص',
    rating: 4.7,
    icon: 'eye',
    stats: {
      todayBookings: 40,
      monthBookings: 615,
      cancelledToday: 4
    },
    queue: []
  }
];
