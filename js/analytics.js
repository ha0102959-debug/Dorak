// وحدة التحليلات والرسوم البيانية التفاعلية (Chart.js) لمنصة Dorak (دورك)
// تتحدث لحظياً مع الحجوزات والإلغاءات وتتكيف تلقائياً مع الوضع الليلي والنهاري

window.Dorak = window.Dorak || {};

window.Dorak.Analytics = (function () {
  let flowChart = null;
  let paymentChart = null;
  let lastClinic = null;

  const HOUR_LABELS = ['9 ص', '11 ص', '1 م', '3 م', '5 م', '7 م', '9 م'];

  // توزيع تجريبي واقعي لسرعة تدفق المرضى لكل عيادة + إضافة الحجوزات الحية الفعلية
  const BASE_PROFILES = {
    'clinic-1': [2, 4, 3, 5, 7, 5, 2],
    'clinic-2': [3, 6, 5, 8, 9, 6, 3],
    'clinic-3': [1, 2, 3, 4, 5, 3, 2],
    'clinic-4': [4, 7, 6, 5, 4, 2, 1]
  };

  function isDarkMode() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function getThemePalette() {
    const dark = isDarkMode();
    return {
      text: dark ? '#CBD5E1' : '#475569',
      title: dark ? '#F8FAFC' : '#0F172A',
      grid: dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.07)',
      tooltipBg: dark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(15, 23, 42, 0.92)',
      tooltipBorder: dark ? 'rgba(45, 212, 191, 0.35)' : 'rgba(255, 255, 255, 0.15)',
      pointBorder: dark ? '#0F172A' : '#FFFFFF'
    };
  }

  function computeHourlyFlow(clinic) {
    const base = BASE_PROFILES[clinic.id]
      ? [...BASE_PROFILES[clinic.id]]
      : [1, 2, 2, 3, 4, 2, 1];

    // إضافة الحجوزات الحية الموجودة في الطابور حسب وقت الحجز أو الفترة الحالية
    const activeItems = (clinic.queue || []).filter((q) => q.status !== 'cancelled');
    activeItems.forEach((item, idx) => {
      // توزيع الحجوزات الجديدة على ساعات الذروة (3 م - 7 م) أو الساعة الفعلية
      const d = item.bookedAt ? new Date(item.bookedAt) : new Date();
      const h = d.getHours();
      let slot = 4; // 5 م افتراضياً
      if (h >= 9 && h < 11) slot = 0;
      else if (h >= 11 && h < 13) slot = 1;
      else if (h >= 13 && h < 15) slot = 2;
      else if (h >= 15 && h < 17) slot = 3;
      else if (h >= 17 && h < 19) slot = 4;
      else if (h >= 19 && h < 21) slot = 5;
      else slot = (idx % 3) + 3; // توزيع متوازن للبيانات المسائية التجريبية
      base[slot] += 1;
    });

    return base;
  }

  function computePaymentBreakdown(clinic) {
    const queue = clinic.queue || [];
    let online = 0;
    let cash = 0;
    let cancelled = 0;

    queue.forEach((item) => {
      if (item.status === 'cancelled') {
        cancelled += 1;
      } else if (item.paymentMethod === 'online') {
        online += 1;
      } else {
        cash += 1;
      }
    });

    return { online, cash, cancelled, total: online + cash + cancelled };
  }

  function renderFlowChart(clinic, palette) {
    const canvas = document.getElementById('analytics-flow-chart');
    if (!canvas || typeof Chart === 'undefined') return;

    const data = computeHourlyFlow(clinic);
    const maxVal = Math.max(...data);
    const peakIdx = data.indexOf(maxVal);
    const peakBadge = document.getElementById('analytics-peak-hour');
    if (peakBadge) {
      peakBadge.textContent = `أعلى ذروة: ${HOUR_LABELS[peakIdx]} (${maxVal} مرضى)`;
    }

    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 240);
    gradient.addColorStop(0, 'rgba(13, 148, 136, 0.34)');
    gradient.addColorStop(0.6, 'rgba(16, 185, 129, 0.12)');
    gradient.addColorStop(1, 'rgba(13, 148, 136, 0.0)');

    if (flowChart) {
      flowChart.data.datasets[0].data = data;
      flowChart.data.datasets[0].backgroundColor = gradient;
      flowChart.data.datasets[0].pointBorderColor = palette.pointBorder;
      flowChart.options.scales.x.ticks.color = palette.text;
      flowChart.options.scales.y.ticks.color = palette.text;
      flowChart.options.scales.y.grid.color = palette.grid;
      flowChart.options.plugins.tooltip.backgroundColor = palette.tooltipBg;
      flowChart.options.plugins.tooltip.borderColor = palette.tooltipBorder;
      flowChart.update('none');
      return;
    }

    flowChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: HOUR_LABELS,
        datasets: [
          {
            label: 'عدد المرضى',
            data,
            fill: true,
            backgroundColor: gradient,
            borderColor: '#0D9488',
            borderWidth: 2.5,
            tension: 0.42,
            pointBackgroundColor: '#10B981',
            pointBorderColor: palette.pointBorder,
            pointBorderWidth: 2,
            pointRadius: 4,
            pointHoverRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            rtl: true,
            backgroundColor: palette.tooltipBg,
            borderColor: palette.tooltipBorder,
            borderWidth: 1,
            titleColor: '#F8FAFC',
            bodyColor: '#E2E8F0',
            padding: 10,
            cornerRadius: 12,
            titleFont: { family: 'Cairo', weight: '700', size: 12 },
            bodyFont: { family: 'Cairo', weight: '600', size: 12 },
            callbacks: {
              label: (context) => ` تدفق المرضى: ${context.parsed.y} مرضى`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: palette.text,
              font: { family: 'Cairo', weight: '700', size: 11 }
            }
          },
          y: {
            beginAtZero: true,
            grid: {
              color: palette.grid,
              drawBorder: false
            },
            ticks: {
              stepSize: 2,
              color: palette.text,
              font: { family: 'Cairo', weight: '600', size: 11 }
            }
          }
        }
      }
    });
  }

  function renderPaymentChart(clinic, palette) {
    const canvas = document.getElementById('analytics-payment-chart');
    if (!canvas || typeof Chart === 'undefined') return;

    const stats = computePaymentBreakdown(clinic);
    const hasData = stats.total > 0;
    const chartValues = hasData ? [stats.online, stats.cash, stats.cancelled] : [1];
    const chartLabels = hasData
      ? ['مدفوع أونلاين', 'كاش في الاستقبال', 'حجوزات ملغاة']
      : ['لا توجد حجوزات بعد'];
    const chartColors = hasData
      ? ['#10B981', '#0D9488', '#F43F5E']
      : ['rgba(148, 163, 184, 0.35)'];

    // تحديث الرقم المركزي وبطاقات التوضيح
    const centerEl = document.getElementById('analytics-doughnut-total');
    if (centerEl) centerEl.textContent = stats.total;

    const pct = (val) => (stats.total > 0 ? Math.round((val / stats.total) * 100) : 0);
    const elOnline = document.getElementById('legend-online-val');
    const elCash = document.getElementById('legend-cash-val');
    const elCancelled = document.getElementById('legend-cancelled-val');
    if (elOnline) elOnline.textContent = `${stats.online} (${pct(stats.online)}%)`;
    if (elCash) elCash.textContent = `${stats.cash} (${pct(stats.cash)}%)`;
    if (elCancelled) elCancelled.textContent = `${stats.cancelled} (${pct(stats.cancelled)}%)`;

    const ctx = canvas.getContext('2d');

    if (paymentChart) {
      paymentChart.data.labels = chartLabels;
      paymentChart.data.datasets[0].data = chartValues;
      paymentChart.data.datasets[0].backgroundColor = chartColors;
      paymentChart.data.datasets[0].borderColor = palette.pointBorder;
      paymentChart.options.plugins.tooltip.backgroundColor = palette.tooltipBg;
      paymentChart.options.plugins.tooltip.borderColor = palette.tooltipBorder;
      paymentChart.update('none');
      return;
    }

    paymentChart = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: chartLabels,
        datasets: [
          {
            data: chartValues,
            backgroundColor: chartColors,
            borderColor: palette.pointBorder,
            borderWidth: 3,
            hoverOffset: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '70%',
        plugins: {
          legend: { display: false },
          tooltip: {
            rtl: true,
            backgroundColor: palette.tooltipBg,
            borderColor: palette.tooltipBorder,
            borderWidth: 1,
            titleColor: '#F8FAFC',
            bodyColor: '#E2E8F0',
            padding: 10,
            cornerRadius: 12,
            titleFont: { family: 'Cairo', weight: '700', size: 12 },
            bodyFont: { family: 'Cairo', weight: '600', size: 12 },
            callbacks: {
              label: (context) => {
                if (!hasData) return ' لا توجد عمليات بعد';
                return ` ${context.label}: ${context.parsed} (${pct(context.parsed)}%)`;
              }
            }
          }
        }
      }
    });
  }

  function render(clinic) {
    if (!clinic) return;
    lastClinic = clinic;
    const palette = getThemePalette();
    renderFlowChart(clinic, palette);
    renderPaymentChart(clinic, palette);
  }

  // مراقبة تغير الوضع الليلي/النهاري وتحديث ألوان الرسوم فوراً
  const themeObserver = new MutationObserver(() => {
    if (lastClinic) render(lastClinic);
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme']
  });

  return { render };
})();
