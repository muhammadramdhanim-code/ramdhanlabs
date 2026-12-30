'use strict';
// Versi situs memuat satu halaman HTML. Ekspor portabel memakai fungsi
// yang sama setiap kali pembaca berganti halaman di dalam satu berkas.
function mountPage(portable = null) {
  const events = new AbortController();
  const listen = (root, event, fn, options={}) =>
    root.addEventListener(event, fn, { ...options, signal:events.signal });
  let watcher;
  const players = [];
  function dispose() {
    events.abort();
    watcher?.disconnect();
    players.forEach(a => a.pause());
  }
  const $ = (query, root = document) => root.querySelector(query);
  const all = (query, root = document) => [...root.querySelectorAll(query)];

  // Navigasi layar kecil.
  const toggle = $('.nav-toggle'), menu = $('#menu');
  function showMenu(open) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Tutup menu' : 'Buka menu');
    menu.classList.toggle('open', open);
  }
  toggle.addEventListener('click', () => showMenu(!menu.classList.contains('open')));
  listen(document, 'click', event => {
    if (!toggle.contains(event.target)) showMenu(false);
  });
  listen(document, 'keydown', event => {
    if (event.key === 'Escape' && menu.classList.contains('open')) {
      showMenu(false);
      toggle.focus();
    }
  });
  listen(document, 'focusin', event => {
    if (!$('#mast').contains(event.target)) showMenu(false);
  });

  // Pencarian teks, termasuk variasi apostrof dan tanda baca.
  const clean = text => text.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f'’‘]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const corpus = TULISAN.map(a => clean([a.title, a.desc, a.kind, a.words].join(' ')));
  function matching(query, kind = 'Semua') {
    const terms = clean(query).split(' ');
    return TULISAN.filter((a,i) =>
      (kind === 'Semua' || a.kind === kind) && terms.every(term => corpus[i].includes(term)));
  }

  const dialog = $('#pencarian'), quick = $('#cari-cepat'), results = $('#hasil');
  function fillSearch() {
    const query = quick.value.trim();
    const found = query ? matching(query) : TULISAN.slice(0,3);
    $('.finder-count').textContent = !query ? 'Tulisan pilihan' : found.length ?
      found.length + ' tulisan ditemukan' : 'Belum ada yang cocok. Coba kata kunci lain.';
    results.replaceChildren();
    for (const a of found) {
      const link = document.createElement('a');
      const category = document.createElement('small');
      category.textContent = a.kind;
      link.href = a.href;
      link.append(a.title, category);
      results.append(link);
    }
    results.scrollTop = 0;
  }
  function openSearch() {
    showMenu(false);
    quick.value = '';
    fillSearch();
    dialog.showModal();
    quick.focus();
  }
  $('.search-open').addEventListener('click', openSearch);
  $('.close',dialog).addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  quick.addEventListener('input', fillSearch);
  quick.addEventListener('keydown', e => {
    if (e.key === 'Enter' && quick.value.trim()) $('a', results)?.click();
  });
  listen(document, 'keydown', e => {
    if (e.key === '/' && !dialog.open && !e.target.closest('input,textarea,select,[contenteditable]')) {
      e.preventDefault();
      openSearch();
    }
  });

  // Arsip tetap dapat digunakan dengan membuka file lokal.
  if ($('#daftar')) {
    const input = $('#cari'), choices = all('.filters button'), rows = all('#daftar .entry');
    let active = 'Semua';
    function update(remember = true) {
      const query = input.value.trim();
      const selected = new Set(matching(query,active).map(a => a.href));
      for (const row of rows) row.hidden = !selected.has(row.getAttribute('href'));
      for (const button of choices) button.setAttribute('aria-pressed', String(button.textContent === active));
      $('#jumlah').textContent = selected.size + ' tulisan';
      $('#kosong').hidden = selected.size !== 0;
      if (remember && !portable && location.protocol !== 'file:') {
        const url = new URL(location.href);
        if (query) url.searchParams.set('q',query); else url.searchParams.delete('q');
        if (active !== 'Semua') url.searchParams.set('topik',active); else url.searchParams.delete('topik');
        history.replaceState(null,'',url);
      }
    }
    function restore() {
      const params = new URLSearchParams(portable?.search ?? location.search);
      input.value = params.get('q') || '';
      active = choices.find(c => c.textContent === params.get('topik'))?.textContent || 'Semua';
      update(false);
    }
    choices.forEach(b => b.addEventListener('click', () => { active = b.textContent; update(); }));
    input.addEventListener('input', () => update());
    $('#kosong button').addEventListener('click', () => {
      input.value = ''; active = 'Semua'; update(); input.focus();
    });
    listen(window, 'popstate', restore);
    restore();
  }

  // Preferensi pembaca disimpan hanya di perangkat pembaca.
  if ($('article')) {
    const progress = $('.reading-progress'), end = $('#sumber');
    function measure() {
      const distance = end.getBoundingClientRect().top + scrollY - innerHeight;
      const ratio = Math.min(1, Math.max(0, scrollY / Math.max(1,distance)));
      progress.style.transform = 'scaleX(' + ratio + ')';
    }
    for (const [key, selector] of [['large','.textsize'],['dim','.night']]) {
      const control = $(selector);
      function apply(value) {
        document.body.classList.toggle(key, value);
        control.setAttribute('aria-pressed', String(value));
        measure();
      }
      try { apply(localStorage.getItem('ramdhanlabs-'+key) === 'true'); } catch {}
      control.addEventListener('click', () => {
        const value = !document.body.classList.contains(key);
        apply(value);
        try { localStorage.setItem('ramdhanlabs-'+key, String(value)); } catch {}
      });
    }
    listen(window, 'scroll',measure,{passive:true});
    listen(window, 'resize',measure);
    listen(window, 'load',measure);
    measure();
  }

  // Pemutar karya. Berkas baru dimuat ketika tombol putar ditekan.
  const clock = s => Math.floor(s/60) + '.' + String(Math.floor(s%60)).padStart(2,'0');
  for (const box of all('.track')) {
    const audio = new Audio(), button = $('.play-audio',box), bar = $('input',box);
    audio.preload = 'none';
    audio.src = box.dataset.audio;
    players.push(audio);
    function show() {
      const at = Number(bar.value);
      $('.played',box).style.clipPath = 'inset(0 ' + (100 - 100*at/bar.max) + '% 0 0)';
      $('.now',box).textContent = clock(at);
      bar.setAttribute('aria-valuetext', clock(at));
    }
    function state() {
      box.classList.toggle('playing', !audio.paused);
      button.setAttribute('aria-label', (audio.paused ? 'Putar ' : 'Jeda ') + box.dataset.name);
    }
    button.addEventListener('click', () => {
      if (!audio.paused) return audio.pause();
      players.forEach(a => { if (a !== audio) a.pause(); });
      audio.play().then(() => { $('.audio-error',box).hidden = true; }).catch(e => {
        if (e.name !== 'AbortError') $('.audio-error',box).hidden = false;
      });
    });
    bar.addEventListener('input', () => { audio.currentTime = Number(bar.value); show(); });
    audio.addEventListener('loadedmetadata', () => {
      if (Math.abs(audio.currentTime - bar.value) > 1) audio.currentTime = Number(bar.value);
    });
    audio.addEventListener('timeupdate', () => { bar.value = audio.currentTime; show(); });
    audio.addEventListener('ended', () => { audio.currentTime = 0; bar.value = 0; show(); state(); });
    audio.addEventListener('play', state);
    audio.addEventListener('pause', state);
    show();
  }

  // Garis gelombang dekoratif, tanpa mengakses atau memutar audio.
  const canvas = $('.threads');
  if (!canvas) return dispose;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dispose;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let width, height, ink, dx=0, dy=0, frame;
  function paint() {
    frame = null;
    ctx.clearRect(0,0,width,height);
    const n = width < 700 ? 20 : 36;
    for (let i=0; i<n; i++) {
      const t = i/(n-1), u = t-.5;
      ctx.beginPath();
      for (let px=0; px<=width+3; px+=3) {
        const x = px / width;
        const phase = .27 * Math.sin(x * Math.PI) * dx;
        const y = .57 + .125*Math.sin(10*x - 1.15 + t*2.3 + phase)
          + .14*Math.sin(18*x - 1.7 - t*2.6 + dy*.25)
          + u*(.26+.22*Math.cos(11*x + 2.2))
          + .053*Math.sin(24*x+3.7*t+phase);
        ctx.lineTo(px, y*height);
      }
      ctx.strokeStyle = ink;
      ctx.globalAlpha = i%9===0 ? .64 : .17 + .19 * Math.abs(2*u);
      ctx.lineWidth = i%9===0 ? .8 : .58;
      ctx.stroke();
    }
  }
  function resize() {
    const scale=Math.min(2,window.devicePixelRatio || 1);
    width=canvas.clientWidth; height=canvas.clientHeight;
    canvas.width=width*scale; canvas.height=height*scale;
    ctx.setTransform(scale,0,0,scale,0,0);
    ink=ctx.createLinearGradient(0,0,width,0);
    ink.addColorStop(0,'#cf9e5e');
    ink.addColorStop(.23,'#b08b56a8');
    ink.addColorStop(.48,'#d9ab6e');
    ink.addColorStop(.7,'#b99560cf');
    ink.addColorStop(1,'#be9155');
    paint();
  }
  $('.hero').addEventListener('pointermove', e => {
    if (reduced.matches || e.pointerType !== 'mouse') return;
    dx = e.clientX/width - .5;
    dy = e.clientY/innerHeight - .5;
    if (!frame) frame=requestAnimationFrame(paint);
  });
  watcher = new ResizeObserver(resize);
  watcher.observe(canvas);
  resize();
  return dispose;
}

if (!document.querySelector('#portable')) mountPage();
