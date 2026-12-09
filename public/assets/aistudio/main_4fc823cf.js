/* ---------------- DATA ---------------- */
const CHECKS = {
  desktop: {
    label: 'Рабочий стол',
    items: [
      { name: 'Minecraft Launcher', desc: 'Ярлык официального лаунчера, версия 1.21.11', file: '1 ярлык', state: 'чисто' },
      { name: 'AnyDesk', desc: 'Установлен для проверки, история подключений пустая', file: '1 приложение', state: 'чисто' },
      { name: 'Загрузки', desc: 'Ни одного установочного файла', file: '0 файлов', state: 'пусто' },
      { name: 'Корзина', desc: 'Пустая, удалённых файлов нет', file: '0 объектов', state: 'пусто' }
    ]
  },
  processes: {
    label: 'Процессы',
    items: [
      { name: 'javaw.exe', desc: 'Minecraft 1.21.11, официальный лаунчер', file: '1 процесс', state: 'чисто' },
      { name: 'anydesk.exe', desc: 'Подключение проверяющего', file: '1 процесс', state: 'чисто' },
      { name: 'explorer.exe', desc: 'Проводник Windows', file: 'системный', state: 'чисто' },
      { name: 'MsMpEng.exe', desc: 'Защитник Windows, работает штатно', file: 'системный', state: 'чисто' }
    ]
  },
  mods: {
    label: 'Папка mods',
    items: [
      { name: 'mods', desc: 'Папка пустая, ни одного .jar', file: '0 файлов', state: 'пусто' },
      { name: 'versions', desc: 'Vanilla 1.21.11 без модификаций', file: '1 папка', state: 'чисто' },
      { name: 'resourcepacks', desc: 'Стандартные ресурсы Mojang', file: '2 файла', state: 'чисто' },
      { name: 'shaderpacks', desc: 'Папка отсутствует', file: '—', state: 'пусто' }
    ]
  },
  history: {
    label: 'История',
    items: [
      { name: 'История браузера', desc: 'Только официальные сайты и поиск', file: '14 записей', state: 'чисто' },
      { name: 'Журнал запусков', desc: 'Один запуск — сама проверка', file: '1 запись', state: 'чисто' },
      { name: 'Недавние файлы', desc: 'Список пуст', file: '0', state: 'пусто' },
      { name: 'USB-устройства', desc: 'Ничего не подключалось', file: '0', state: 'чисто' }
    ]
  }
};

/* ---------------- SCROLL PROGRESS ---------------- */
(() => {
  const bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);
  let queued = false;
  const paint = () => {
    queued = false;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    bar.style.transform = 'scaleX(' + p.toFixed(4) + ')';
  };
  window.addEventListener('scroll', () => {
    if (!queued) { queued = true; requestAnimationFrame(paint); }
  }, { passive: true });
  window.addEventListener('resize', paint, { passive: true });
  paint();
})();

/* ---------------- NAV ---------------- */
const nav = document.getElementById('nav');
const burger = document.getElementById('burger');
let lastY = window.scrollY;

burger.addEventListener('click', () => {
  const open = nav.classList.toggle('menu-open');
  burger.setAttribute('aria-expanded', String(open));
});

document.querySelectorAll('#navLinks a').forEach(a => {
  a.addEventListener('click', () => {
    nav.classList.remove('menu-open');
    burger.setAttribute('aria-expanded', 'false');
  });
});

window.addEventListener('scroll', () => {
  const y = window.scrollY;
  nav.classList.toggle('is-scrolled', y > 12);
  if (!nav.classList.contains('menu-open')) {
    nav.classList.toggle('is-hidden', y > 480 && y > lastY + 4);
  }
  if (y < 160) nav.classList.remove('is-hidden');
  lastY = y;
}, { passive: true });

/* ---------------- REVEAL ---------------- */
const io = new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if (e.isIntersecting) {
      e.target.classList.add('in');
      io.unobserve(e.target);
    }
  });
}, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });

document.querySelectorAll('.reveal').forEach(el => io.observe(el));

/* ---------------- COUNTERS ---------------- */
const fmt = (n, dec) => {
  const s = dec ? n.toFixed(dec).replace('.', ',') : Math.round(n).toString();
  return dec ? s : s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
};

const statObserver = new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.querySelectorAll('[data-count]').forEach(el => {
      const target = parseFloat(el.dataset.count);
      const dec = parseInt(el.dataset.decimals || '0', 10);
      const suffix = el.dataset.suffix || '';
      const dur = 1600;
      const start = performance.now();
      const step = (now) => {
        const p = Math.min((now - start) / dur, 1);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = fmt(target * eased, dec) + suffix;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    statObserver.unobserve(e.target);
  });
}, { threshold: 0.5 });
const heroStats = document.querySelector('.hero-stats');
if (heroStats) statObserver.observe(heroStats);

/* ---------------- CHECK PANEL ---------------- */
const checkList = document.getElementById('checkList');
const panelCat = document.getElementById('panelCat');

function renderChecks(key) {
  const data = CHECKS[key];
  if (!data || !checkList) return;
  panelCat.textContent = data.label;
  checkList.innerHTML = '';

  data.items.forEach((item, i) => {
    const row = document.createElement('div');
    row.className = 'pmod';
    row.style.opacity = '0';
    row.style.transform = 'translateY(8px)';
    row.style.transition = `opacity .4s ${i * 35}ms ease, transform .4s ${i * 35}ms cubic-bezier(.16,1,.3,1)`;
    row.innerHTML = `
      <div class="pmod-info">
        <div class="pmod-name">${item.name}</div>
        <div class="pmod-desc">${item.desc}</div>
      </div>
      <span class="pmod-file">${item.file}</span>
      <span class="pmod-state">${item.state}</span>
    `;
    checkList.appendChild(row);
    requestAnimationFrame(() => {
      row.style.opacity = '1';
      row.style.transform = 'none';
    });
  });
}

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    if (tab.classList.contains('is-active')) return;
    document.querySelectorAll('.tab').forEach(t => {
      t.classList.remove('is-active');
      t.setAttribute('aria-selected', 'false');
    });
    tab.classList.add('is-active');
    tab.setAttribute('aria-selected', 'true');
    renderChecks(tab.dataset.cat);
  });
});

renderChecks('desktop');

/* ---------------- HANDOFF DEMO ---------------- */
const devA = document.getElementById('devA');
const devB = document.getElementById('devB');
const roleA = document.getElementById('roleA');
const roleB = document.getElementById('roleB');
const handoff = document.getElementById('handoff');
const syncState = document.getElementById('syncState');

if (handoff && devA && devB) {
  let onB = false;
  handoff.addEventListener('click', () => {
    onB = !onB;
    handoff.setAttribute('aria-pressed', String(onB));

    devA.classList.toggle('is-master', !onB);
    devB.classList.toggle('is-master', onB);

    roleA.classList.toggle('is-master', !onB);
    roleB.classList.toggle('is-master', onB);

    roleA.textContent = onB ? 'трансляция' : 'управляющий';
    roleB.textContent = onB ? 'управляющий' : 'трансляция';
    syncState.textContent = onB ? 'управление: ноутбук' : 'управление: рабочий ПК';

    const master = onB ? devB : devA;
    master.classList.remove('is-flash');
    void master.offsetWidth;
    master.classList.add('is-flash');
    setTimeout(() => master.classList.remove('is-flash'), 800);
  });
}

/* ---------------- SPOTLIGHT CARDS ---------------- */
document.querySelectorAll('.spotlight').forEach(card => {
  card.addEventListener('pointermove', e => {
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  });
});

/* ---------------- CURSOR GLOW ---------------- */
const glow = document.getElementById('cursorGlow');
if (window.matchMedia('(hover:hover) and (pointer:fine)').matches && glow) {
  let tx = window.innerWidth / 2, ty = window.innerHeight / 2, cx = tx, cy = ty;
  window.addEventListener('pointermove', e => {
    tx = e.clientX; ty = e.clientY;
    glow.classList.add('is-live');
  }, { passive: true });
  const loop = () => {
    cx += (tx - cx) * 0.12;
    cy += (ty - cy) * 0.12;
    glow.style.transform = `translate3d(${cx}px,${cy}px,0)`;
    requestAnimationFrame(loop);
  };
  loop();
}
