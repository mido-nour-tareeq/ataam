(function () {
  const $ = id => document.getElementById(id);
  const C = window.CFG || {};
  const KEY = 'ataam_session', MY = 'ataam_my';
  const BASE = 'https://mido-nour-tareeq.github.io/ataam/';
  const NATIVE = !!window.AtaamNative;
  let S = null, ADMIN = false, WAL = [], tab = 'pending', poll = null, lastPending = -1;

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (k === 'on') Object.entries(v).forEach(([n, f]) => e.addEventListener(n, f));
      else if (k === 'text') e.textContent = v;
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach(k => k != null && e.append(k));
    return e;
  }
  const money = n => Number(n).toLocaleString('ar-EG-u-nu-latn', { maximumFractionDigits: 2 });
  const when = t => new Date(t).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
  const pubImg = p => C.url + '/storage/v1/object/public/ataam-gallery/' + p;
  function toast(t) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 2600); }
  function zoom(src) { const l = $('lightbox'); l.replaceChildren(h('img', { src })); l.hidden = false; l.onclick = () => l.hidden = true; }

  // ---------- session / api ----------
  const save = s => { S = s; s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); };
  async function ensure() {
    if (!S) return false;
    if (S.expires_at && S.expires_at * 1000 > Date.now() + 60000) return true;
    const r = await fetch(C.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST',
      headers: { apikey: C.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: S.refresh_token }) });
    if (!r.ok) { save(null); return false; }
    save(Object.assign({}, S, await r.json())); return true;
  }
  async function api(path, opt = {}) {
    if (S) await ensure();
    return fetch(C.url + path, Object.assign({}, opt, { headers: Object.assign({ apikey: C.key, 'Content-Type': 'application/json' },
      S ? { Authorization: 'Bearer ' + S.access_token } : {}, opt.headers || {}) }));
  }
  const rpc = async (fn, body) => { const r = await api('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(body || {}) }); return r.ok ? r.json() : null; };

  // ---------- images ----------
  async function shrink(file, max = 1400) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('img')), 'image/jpeg', 0.82));
  }
  async function upload(bucket, path, blob) {
    const r = await api('/storage/v1/object/' + bucket + '/' + path, { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg' } });
    return r.ok;
  }

  // ---------- public page ----------
  async function loadPublic() {
    const [w, st, g] = await Promise.all([
      api('/rest/v1/at_wallets?select=*&order=sort,id').then(r => r.ok ? r.json() : []),
      rpc('at_stats'),
      api('/rest/v1/at_gallery?select=*&order=created_at.desc&limit=60').then(r => r.ok ? r.json() : [])
    ]);
    WAL = w.filter(x => x.number); return { st: st || { total: 0, count: 0 }, g };
  }

  async function copy(text, btn) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const t = h('textarea', { text }); document.body.append(t); t.select(); try { document.execCommand('copy'); } catch (_) {} t.remove(); }
    const o = btn.textContent; btn.textContent = 'تم النسخ ✓'; setTimeout(() => btn.textContent = o, 1500);
  }

  function walletCard(w) {
    return h('div', { class: 'card wal' },
      h('div', {}, h('b', { text: w.name }), h('div', { class: 'num', text: w.number }), w.holder ? h('small', { text: w.holder }) : null),
      h('button', { class: 'btn s', type: 'button', text: 'انسخ', on: { click: e => copy(w.number, e.target) } }));
  }

  function donateForm() {
    if (!WAL.length) return h('div', { class: 'empty', text: 'أرقام التحويل هتتضاف قريبًا. التبرع هيتفتح أول ما تظهر.' });
    const name = h('input', { type: 'text', maxlength: 60, placeholder: 'اسمك (اختياري)', autocomplete: 'name' });
    const amount = h('input', { type: 'number', inputmode: 'decimal', min: 1, step: 'any', placeholder: 'المبلغ بالجنيه' });
    const wallet = h('select', {}, WAL.map(w => h('option', { value: w.name, text: w.name })));
    const file = h('input', { type: 'file', accept: 'image/*' });
    const msg = h('p', { class: 'msg' });
    const btn = h('button', { class: 'btn w', type: 'submit', text: 'ابعت التبرع للمراجعة' });
    const form = h('form', { class: 'card', on: { submit: async ev => {
      ev.preventDefault(); msg.textContent = '';
      const a = parseFloat(amount.value);
      if (!(a > 0)) { msg.textContent = 'اكتب المبلغ'; return; }
      if (!file.files[0]) { msg.textContent = 'ارفع صورة إيصال التحويل'; return; }
      btn.disabled = true; btn.textContent = 'جاري الرفع...';
      try {
        const id = crypto.randomUUID();
        const path = 'r/' + id + '.jpg';
        if (!await upload('ataam-receipts', path, await shrink(file.files[0]))) throw 0;
        const r = await api('/rest/v1/at_donations', { method: 'POST', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ id, donor_name: name.value.trim(), amount: a, wallet: wallet.value, receipt_path: path }) });
        if (!r.ok) throw 0;
        const my = JSON.parse(localStorage.getItem(MY) || '[]'); my.unshift(id); localStorage.setItem(MY, JSON.stringify(my.slice(0, 30)));
        form.replaceWith(h('div', { class: 'ok' }, h('h3', { text: 'وصلنا تبرعك 💚' }),
          h('p', { text: 'بنراجع الإيصال ونأكد التبرع. هتلاقي حالته تحت في "تبرعاتك".' })));
        showMine();
      } catch (e) { msg.textContent = 'حصلت مشكلة في الإرسال. جرّب تاني.'; btn.disabled = false; btn.textContent = 'ابعت التبرع للمراجعة'; }
    } } },
      h('label', { text: 'الاسم' }), name, h('label', { text: 'المبلغ' }), amount,
      h('label', { text: 'حولت على أنهي وسيلة؟' }), wallet,
      h('label', { text: 'صورة إيصال التحويل' }), file,
      h('p', { class: 'hint', text: 'سكرين شوت من رسالة التحويل أو من التطبيق. لازم يبان فيها المبلغ والرقم.' }), msg, btn);
    return form;
  }

  async function showMine() {
    const box = $('mine'); if (!box) return;
    const ids = JSON.parse(localStorage.getItem(MY) || '[]'); if (!ids.length) { box.replaceChildren(); return; }
    const rows = await rpc('at_status', { ids }); if (!rows || !rows.length) return;
    const lab = { pending: 'تحت المراجعة', approved: 'تم التأكيد', rejected: 'مرفوض' };
    box.replaceChildren(h('h2', { text: 'تبرعاتك' }), ...rows.sort((a, b) => b.created_at.localeCompare(a.created_at)).map(r =>
      h('div', { class: 'card wal' }, h('div', {}, h('b', { text: money(r.amount) + ' جنيه' }), h('small', { text: when(r.created_at) }),
        r.status === 'rejected' && r.reject_reason ? h('small', { text: ' - ' + r.reject_reason }) : null),
        h('span', { class: 'pill ' + r.status, text: lab[r.status] }))));
  }

  async function renderPublic() {
    clearInterval(poll); document.title = 'اطعام';
    $('topBtns').replaceChildren();
    const { st, g } = await loadPublic();
    $('view').replaceChildren(
      h('section', { class: 'hero' }, h('h1', { text: 'اطعام' }), h('p', { text: 'وجبة ممكن تفرق مع حد النهارده. ساهم معانا نوصّل الأكل لمن يحتاجه.' }),
        h('div', { class: 'stats' }, h('div', {}, h('b', { text: money(st.total) }), h('span', { text: 'جنيه تم تأكيدها' })),
          h('div', {}, h('b', { text: money(st.count) }), h('span', { text: 'تبرع مؤكد' })))),
      h('h2', { text: 'إزاي تساهم؟' }),
      h('ol', { class: 'card steps' },
        h('li', { text: 'حوّل أي مبلغ على واحدة من وسائل التحويل تحت.' }),
        h('li', { text: 'صوّر إيصال التحويل وارفعه في الفورم.' }),
        h('li', { text: 'بنراجع الإيصال بنفسنا ونأكد التبرع، وبعدها بننزل صور توزيع الأكل.' }),
        h('div', { class: 'note', text: 'مفيش تأكيد أوتوماتيك للتحويلات. التبرع بيتحسب بعد مراجعة الإيصال بشكل يدوي، فممكن ياخد شوية وقت.' })),
      h('h2', { text: 'حوّل على' }), ...(WAL.length ? WAL.map(walletCard) : [h('div', { class: 'empty', text: 'أرقام التحويل هتتضاف قريبًا.' })]),
      h('h2', { text: 'بعد التحويل' }), donateForm(), h('div', { id: 'mine' }),
      h('h2', { text: 'صور التوزيع' }),
      g.length ? h('div', { class: 'grid' }, g.map(x => h('figure', {}, h('img', { src: pubImg(x.image_path), loading: 'lazy', alt: x.caption || 'توزيع أكل', on: { click: e => zoom(e.target.src) } }),
        x.caption ? h('figcaption', { text: x.caption }) : null))) : h('div', { class: 'empty', text: 'صور توزيع الأكل هتتنزل هنا بعد أول توزيع.' }));
    showMine();
  }

  // ---------- admin ----------
  async function signedUrls(paths) {
    if (!paths.length) return {};
    const r = await api('/storage/v1/object/sign/ataam-receipts', { method: 'POST', body: JSON.stringify({ expiresIn: 3600, paths }) });
    const out = {}; if (r.ok) (await r.json()).forEach(x => { if (x.signedURL) out[x.path] = C.url + '/storage/v1' + x.signedURL; }); return out;
  }
  async function pendingCount() {
    const r = await api('/rest/v1/at_donations?status=eq.pending&select=id', { method: 'HEAD', headers: { Prefer: 'count=exact' } });
    const m = (r.headers.get('content-range') || '').match(/\/(\d+)/); return m ? +m[1] : 0;
  }
  function beep() { try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(); o.frequency.value = 880; o.connect(a.destination); o.start(); setTimeout(() => o.stop(), 220); } catch (e) {} }
  async function tick() {
    const n = await pendingCount();
    if (lastPending >= 0 && n > lastPending) {
      beep(); toast('تبرع جديد مستني المراجعة'); 
      try { if (window.Notification && Notification.permission === 'granted') new Notification('اطعام', { body: 'تبرع جديد مستني المراجعة' }); } catch (e) {}
      if (tab === 'pending') renderAdminBody();
    }
    lastPending = n; document.title = (n ? '(' + n + ') ' : '') + 'اطعام - الإدارة';
    const b = $('pbadge'); if (b) { b.textContent = n; b.hidden = !n; }
  }

  async function setStatus(id, status, reason) {
    const r = await api('/rest/v1/at_donations?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status, reject_reason: reason || '', decided_at: status === 'pending' ? null : new Date().toISOString() }) });
    toast(r.ok ? 'تم' : 'حصلت مشكلة'); renderAdmin();
  }

  async function renderAdmin() {
    $('topBtns').replaceChildren(h('button', { class: 'btn s o', text: 'خروج', on: { click: () => { save(null); ADMIN = false; location.hash = ''; renderPublic(); } } }));
    const rows = await api('/rest/v1/at_donations?select=amount,status').then(r => r.ok ? r.json() : []);
    const ap = rows.filter(x => x.status === 'approved'), pe = rows.filter(x => x.status === 'pending');
    const tabs = [['pending', 'الجديدة'], ['approved', 'المقبولة'], ['rejected', 'المرفوضة'], ['gallery', 'التوزيع'], ['wallets', 'أرقام التحويل']];
    $('view').replaceChildren(
      h('h2', { text: 'لوحة الإدارة' }),
      h('div', { class: 'sum' }, h('div', {}, h('b', { text: money(ap.reduce((s, x) => s + +x.amount, 0)) }), h('span', { text: 'إجمالي المقبول (جنيه)' })),
        h('div', {}, h('b', { text: money(ap.length) }), h('span', { text: 'تبرع مقبول' })), h('div', {}, h('b', { text: money(pe.length) }), h('span', { text: 'مستني المراجعة' }))),
      h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('button', { class: tab === k ? 'on' : '', on: { click: () => { tab = k; renderAdmin(); } } }, l,
        k === 'pending' ? h('span', { class: 'badge', id: 'pbadge', text: pe.length, hidden: !pe.length }) : null))),
      h('div', { id: 'abody' }));
    lastPending = pe.length; document.title = (pe.length ? '(' + pe.length + ') ' : '') + 'اطعام - الإدارة';
    renderAdminBody();
    clearInterval(poll); poll = setInterval(tick, 20000);
    try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch (e) {}
  }

  async function renderAdminBody() {
    const box = $('abody'); if (!box) return;
    if (tab === 'wallets') return renderWallets(box);
    if (tab === 'gallery') return renderGalleryAdmin(box);
    const r = await api('/rest/v1/at_donations?select=*&status=eq.' + tab + '&order=created_at.desc&limit=100');
    const list = r.ok ? await r.json() : [];
    if (!list.length) { box.replaceChildren(h('div', { class: 'empty', text: 'مفيش حاجة هنا.' })); return; }
    const urls = await signedUrls(list.map(x => x.receipt_path));
    box.replaceChildren(...list.map(d => h('div', { class: 'card don' },
      h('img', { src: urls[d.receipt_path] || '', alt: 'الإيصال', on: { click: e => e.target.src && zoom(e.target.src) } }),
      h('div', { class: 'info' }, h('div', { class: 'amt', text: money(d.amount) + ' جنيه' }),
        h('div', { text: (d.donor_name || 'فاعل خير') + ' · ' + d.wallet }), h('small', { class: 'hint', text: when(d.created_at) }),
        d.reject_reason ? h('div', { class: 'hint', text: 'سبب الرفض: ' + d.reject_reason }) : null,
        h('div', { class: 'acts' },
          d.status !== 'approved' ? h('button', { class: 'btn s', text: 'قبول', on: { click: () => setStatus(d.id, 'approved') } }) : null,
          d.status === 'pending' ? h('button', { class: 'btn s r', text: 'رفض', on: { click: () => { const why = prompt('سبب الرفض (اختياري)') ; if (why !== null) setStatus(d.id, 'rejected', why.slice(0, 200)); } } }) : null,
          d.status !== 'pending' ? h('button', { class: 'btn s o', text: 'رجّعها للمراجعة', on: { click: () => setStatus(d.id, 'pending') } }) : null)))));
  }

  async function renderWallets(box) {
    const r = await api('/rest/v1/at_wallets?select=*&order=sort,id'); const list = r.ok ? await r.json() : [];
    const empty = list.every(w => !w.number);
    box.replaceChildren(
      empty ? h('div', { class: 'note', text: 'لسه ما حطيتش أي رقم. الصفحة العامة بتقول "هتتضاف قريبًا" والتبرع مقفول لحد ما تكتب رقم واحد على الأقل.' }) : null,
      h('p', { class: 'hint', text: 'اكتب رقم المحفظة أو عنوان إنستاباي. الوسيلة اللي رقمها فاضي مش بتظهر للناس.' }),
      ...list.map(w => {
        const n = h('input', { value: w.name, maxlength: 40, placeholder: 'اسم الوسيلة' }), v = h('input', { value: w.number, maxlength: 60, dir: 'ltr', placeholder: 'الرقم أو عنوان إنستاباي' }), ho = h('input', { value: w.holder, maxlength: 60, placeholder: 'اسم صاحب الحساب (اختياري)' });
        return h('div', { class: 'card' }, n, h('div', { style: 'height:6px' }), v, h('div', { style: 'height:6px' }), ho,
          h('div', { class: 'acts' }, h('button', { class: 'btn s', text: 'حفظ', on: { click: async () => {
            const x = await api('/rest/v1/at_wallets?id=eq.' + w.id, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ name: n.value.trim() || w.name, number: v.value.trim(), holder: ho.value.trim() }) });
            toast(x.ok ? 'اتحفظ' : 'حصلت مشكلة'); } } }),
            h('button', { class: 'btn s r', text: 'مسح', on: { click: async () => { if (confirm('تمسح الوسيلة دي؟')) { await api('/rest/v1/at_wallets?id=eq.' + w.id, { method: 'DELETE' }); renderWallets(box); } } } })));
      }),
      h('button', { class: 'btn o w', text: '+ إضافة وسيلة تحويل', on: { click: async () => { await api('/rest/v1/at_wallets', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ name: 'وسيلة جديدة', sort: list.length + 1 }) }); renderWallets(box); } } }));
  }

  async function renderGalleryAdmin(box) {
    const r = await api('/rest/v1/at_gallery?select=*&order=created_at.desc&limit=60'); const list = r.ok ? await r.json() : [];
    const file = h('input', { type: 'file', accept: 'image/*' }), cap = h('input', { maxlength: 300, placeholder: 'تعليق قصير (مثلًا: 50 وجبة في ...)' });
    const btn = h('button', { class: 'btn w', type: 'button', text: 'نشر الصورة', on: { click: async () => {
      if (!file.files[0]) { toast('اختار صورة'); return; }
      btn.disabled = true; btn.textContent = 'جاري الرفع...';
      try {
        const p = crypto.randomUUID() + '.jpg';
        if (!await upload('ataam-gallery', p, await shrink(file.files[0], 1600))) throw 0;
        const x = await api('/rest/v1/at_gallery', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ image_path: p, caption: cap.value.trim() }) });
        if (!x.ok) throw 0; toast('اتنشرت'); renderGalleryAdmin(box);
      } catch (e) { toast('حصلت مشكلة في الرفع'); btn.disabled = false; btn.textContent = 'نشر الصورة'; } } } });
    box.replaceChildren(h('div', { class: 'card' }, h('label', { text: 'صورة توزيع الأكل' }), file, h('label', { text: 'التعليق' }), cap, h('div', { style: 'height:10px' }), btn),
      list.length ? h('div', { class: 'grid' }, list.map(x => h('figure', {}, h('img', { src: pubImg(x.image_path), loading: 'lazy', alt: '', on: { click: e => zoom(e.target.src) } }),
        h('figcaption', {}, x.caption || '', h('div', { class: 'acts' }, h('button', { class: 'btn s r', text: 'مسح', on: { click: async () => {
          if (!confirm('تمسح الصورة دي؟')) return; await api('/rest/v1/at_gallery?id=eq.' + x.id, { method: 'DELETE' });
          await api('/storage/v1/object/ataam-gallery/' + x.image_path, { method: 'DELETE' }); renderGalleryAdmin(box); } } })))))) : h('div', { class: 'empty', text: 'لسه مفيش صور.' }));
  }

  // ---------- admin sign-in ----------
  function loginView(text) {
    clearInterval(poll);
    $('topBtns').replaceChildren(h('button', { class: 'btn s o', text: 'رجوع', on: { click: () => { location.hash = ''; renderPublic(); } } }));
    $('view').replaceChildren(h('div', { class: 'card', style: 'text-align:center;margin-top:30px' }, h('h2', { text: 'دخول الإدارة' }),
      h('p', { class: 'hint', text: 'للمسؤول عن الحملة بس.' }), text ? h('p', { class: 'msg', text }) : null,
      h('button', { class: 'btn', text: 'الدخول بحساب جوجل', on: { click: () => {
        const back = BASE + (NATIVE ? '?native=1' : '');
        const url = C.url + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(back);
        if (NATIVE) window.AtaamNative.openGoogle(url); else location.href = url; } } })));
  }
  function hashSession() {
    const hs = location.hash.slice(1); if (hs.indexOf('access_token=') < 0) return null;
    const p = new URLSearchParams(hs);
    return { access_token: p.get('access_token'), refresh_token: p.get('refresh_token'),
      expires_at: +p.get('expires_at') || Math.floor(Date.now() / 1000) + (+p.get('expires_in') || 3600) };
  }
  function bridge(hash) {
    const link = 'com.mido.ataam://auth' + hash;
    document.body.append(h('div', { id: 'bridge' }, h('h2', { text: 'تم تسجيل الدخول' }), h('p', { text: 'اضغط الزر للرجوع للتطبيق' }), h('a', { class: 'btn', href: link, text: 'ارجع للتطبيق' })));
    setTimeout(() => { location.href = link; }, 400);
  }
  async function enterAdmin() {
    if (!S || !(await ensure())) return loginView();
    const ok = await rpc('at_is_admin');
    if (ok !== true) { save(null); return loginView('الحساب ده مش مسؤول عن الحملة.'); }
    ADMIN = true; renderAdmin();
  }
  async function route() {
    if (location.hash === '#admin') return enterAdmin();
    renderPublic();
  }
  $('adminLink').addEventListener('click', e => { e.preventDefault(); location.hash = '#admin'; });
  window.addEventListener('hashchange', () => { if (location.hash.indexOf('access_token=') < 0) route(); });

  window.addEventListener('load', async () => {
    const hs = hashSession();
    if (hs && /[?&]native=1/.test(location.search) && !NATIVE) { $('splash').hidden = true; bridge(location.hash); return; }
    const raw = localStorage.getItem(KEY); if (raw) { try { S = JSON.parse(raw); } catch (e) { S = null; } }
    if (hs) { S = hs; save(hs); history.replaceState(null, '', location.pathname + '#admin'); }
    $('app').hidden = false;
    await route();
    setTimeout(() => $('splash').classList.add('out'), 500);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  });
})();
