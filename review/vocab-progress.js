'use strict';
// The public page retains its original device storage. Paired cards run on the course
// origin so family progress works on phones that block cross-site cookies or requests.
const vocabProgress = (() => {
  const course = 'https://english-commute-day1-1109.workspace-294990.chatgpt.site';
  const hosted = document.body.hasAttribute('data-family-sync');
  const set = document.body.dataset.set;
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  const pairingKey = 'gsat-vocab-student-tab:v2:' + set;
  const fragment = new URLSearchParams(location.hash.slice(1));
  const valid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.[a-f0-9]{64}$/;
  const get = key => { try {return localStorage.getItem(key);} catch {return null;} };
  const put = (key,value) => { try {localStorage.setItem(key,value);return true;} catch {return false;} };
  const remove = key => { try {localStorage.removeItem(key);} catch {} };
  let tabToken = null;
  try {if (hosted) tabToken = sessionStorage.getItem(pairingKey);} catch {}
  const provided = fragment.get('vocab');
  const candidate = provided === null ? tabToken : provided;
  const token = !preview && valid.test(candidate || '') ? candidate : '';
  const scope = preview ? 'preview:' : hosted ? 'device2:' + (token ? token.split('.')[0] : 'guest') + ':' : '';
  const privateLink = hosted && !!token;
  const deviceKey = 'gsat-vocab-device:' + set + ':' + scope;
  const queueKey = 'gsat-vocab-outbox:' + set + ':' + scope;
  const seedKey = 'gsat-vocab-import:' + set + ':' + scope;
  const memory = new Map();
  let retryTimer, tasks, opened = false, busy = false, delay = 3000, stopped = false, confirmed = false;
  if (privateLink) document.body.setAttribute('data-awaiting-device','');

  function pending(id) {
    return memory.get(id) || get(queueKey + id);
  }
  function changed(id,value) {
    if (!confirmed) return;
    const change = JSON.stringify([value,crypto.randomUUID()]);
    if (put(queueKey + id,change)) memory.delete(id);
    else memory.set(id,change);
    if (!stopped) schedule(120);
  }
  function schedule(ms) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { if (tasks) void tasks(); },ms);
  }

  function setupCopy(words,statuses) {
    const box = document.querySelector('#report-text');
    const status = document.querySelector('#copy-status');
    document.querySelector('#copy-progress').onclick = async () => {
      const now = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'short',timeStyle:'short',hour12:false}).format(new Date());
      const lines = ['單字複習第 ' + Number(set) + ' 份｜' + document.querySelector('h1').textContent,
        now + '（臺北時間）｜共 ' + words.length + ' 個字詞'];
      for (const [value,label] of [['known','已背'],['review','不熟'],['','未處理']]) {
        const list = words.filter(w => (statuses.get(w.id) || '') === value);
        lines.push(label + '（' + list.length + '）：' + (list.map(w=>w.term).join('、') || '無'));
      }
      lines.push('未處理包含尚未標記的延伸詞。');
      const report = lines.join('\n');
      box.hidden = true;
      try {
        await navigator.clipboard.writeText(report);
      } catch {
        box.value = report;
        box.hidden = false;
        box.focus();
        box.select();
        box.setSelectionRange(0, report.length);
        let copied = false;
        try {copied = document.execCommand('copy');} catch {}
        if (!copied) {
          status.textContent = '請長按選取的文字，複製後貼到 LINE 傳給家長。';
          return;
        }
        box.hidden = true;
        document.querySelector('#copy-progress').focus({preventScroll:true});
      }
      status.textContent = '已複製學習現況，可貼到 LINE 傳給家長。';
    };
  }

  function start(words,statuses,apply) {
    setupCopy(words,statuses);
    const status = document.querySelector('#sync-status');
    if (preview) {
      status.textContent = '家長預覽 · 可以試滑，本頁標記只供預覽。';
      return;
    }
    window.addEventListener('hashchange',()=>{
      if (valid.test(new URLSearchParams(location.hash.slice(1)).get('vocab') || '')) location.reload();
    });
    if (!hosted && token && !new URLSearchParams(location.search).has('local')) {
      const destination = new URL('/vocab/vocab-' + set + '.html',course);
      destination.searchParams.set('openExternalBrowser','1');
      destination.searchParams.set('v','device2');
      const previous = get('gsat-vocab-family:' + set);
      const seed = words.map(w => previous && previous !== token ? '0' :
        ({known:'1',review:'2'}[statuses.get(w.id)] || '0')).join('');
      destination.hash = new URLSearchParams({vocab:token,seed}).toString();
      location.replace(destination.href);
      return;
    }
    if (!privateLink) {
      if (hosted) status.textContent = '請從家長提供的單字專用連結開啟，以同步進度。';
      return;
    }
    const retry = document.querySelector('#retry-sync');
    const claim = document.querySelector('#claim-device');
    const parentPreview = document.querySelector('#parent-preview');
    parentPreview.hidden = false;
    status.textContent = '正在確認學生裝置…';
    let device = get(deviceKey);
    if (!/^[a-f0-9]{64}$/.test(device || '')) {
      device = Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,'0')).join('');
      if (!put(deviceKey,device)) {
        status.textContent = '此瀏覽器無法保存裝置識別。請用學生平常使用的瀏覽器開啟專用連結。';
        return;
      }
    }
    let claiming = false;
    const seed = fragment.get('seed') || '';
    let firstSeed = seed;
    try {
      sessionStorage.setItem(pairingKey,token);
      if (seed.length === words.length && /^[012]+$/.test(seed)) sessionStorage.setItem(seedKey,seed);
      firstSeed = sessionStorage.getItem(seedKey) || '';
      if (location.hash) history.replaceState(null,'',location.pathname + location.search);
    } catch {}
    function queue() {
      return words.map(w=>[w.id,pending(w.id)]).filter(([,change])=>change);
    }
    function mergePending(marks) {
      for (const [id,raw] of queue()) marks[id] = JSON.parse(raw)[0];
      apply(marks);
    }
    const seedMarks = {};
    for (const [i,w] of words.entries()) {
      const value = firstSeed[i] === '1' ? 'known' : firstSeed[i] === '2' ? 'review' : null;
      if (value) seedMarks[w.id] = value;
    }
    function gate(mode) {
      confirmed = false; opened = false; claiming = false; stopped = true;
      remove(deviceKey + ':confirmed');
      for (const [id] of queue()) {remove(queueKey + id);memory.delete(id);}
      document.body.setAttribute('data-awaiting-device','');
      retry.hidden = true;
      claim.hidden = mode !== 'unclaimed';
      claim.disabled = false;
      const n = Object.values(seedMarks).length;
      status.textContent = mode === 'parent' ? '你目前登入的是家長帳號，請點「家長預覽字卡」。' :
        mode === 'other' ? '已綁定另一個學生瀏覽器。換裝置時，請先由家長頁解除綁定。' :
        '尚未記錄進度。請學生在自己的瀏覽器確認。' + (n ? '首次建立紀錄時會帶入這台瀏覽器的 ' + n + ' 個標記。' : '');
    }
    async function flush() {
      const action = claiming ? 'claim' : opened ? 'edit' : 'open';
      const batch = action === 'edit' ? queue() : [];
      if (action === 'edit' && !batch.length) return;
      const marks = action === 'claim' ? seedMarks : Object.fromEntries(batch.map(([id,raw])=>[id,JSON.parse(raw)[0]]));
      status.textContent = '正在同步給家長…';
      const controller = new AbortController();
      const timer = setTimeout(()=>controller.abort(),12000);
      try {
        const res = await fetch('/api/vocab/student?set=' + set,{method:'POST',cache:'no-store',credentials:'same-origin',
          headers:{'Content-Type':'application/json',Authorization:'Bearer ' + token},
          body:JSON.stringify({action,device,marks}),signal:controller.signal});
        if (res.status === 401) {
          gate('expired'); claim.hidden = true;
          status.textContent = '學生連結已失效，請向家長取得目前的單字專用連結。也可以複製現況回貼。';
          retry.hidden = true;
          return;
        }
        const data = await res.json();
        if (['parent','other','unclaimed'].includes(data.mode)) {gate(data.mode);return;}
        if (!res.ok || data.mode !== 'student' || !data.marks || !data.updatedAt) throw Error('sync');
        for (const [id,raw] of batch) {
          if (pending(id) === raw) {remove(queueKey + id);memory.delete(id);}
        }
        opened = true; confirmed = true; claiming = false;
        put(deviceKey + ':confirmed','1');
        try {sessionStorage.removeItem(seedKey);} catch {}
        claim.hidden = true; parentPreview.hidden = true;
        document.body.removeAttribute('data-awaiting-device');
        mergePending(data.marks);
        delay = 3000; retry.hidden = true;
        const time = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(data.updatedAt));
        status.textContent = '已同步給家長 · ' + time + '（臺北時間）';
        if (queue().length) schedule(0);
      } catch {
        if (get(deviceKey + ':confirmed') && !claiming) {
          confirmed = true;
          document.body.removeAttribute('data-awaiting-device');
        }
        retry.hidden = false;
        status.textContent = '尚未同步給家長，連線恢復後會再試。也可以複製現況回貼。';
        schedule(delay);
        delay = Math.min(60000,delay * 2);
      } finally {clearTimeout(timer);}
    }
    tasks = async () => {
      if (stopped) return;
      if (busy) {schedule(150);return;}
      busy = true;
      try {
        if (navigator.locks) await navigator.locks.request(queueKey,flush);
        else await flush();
      } finally {busy = false;}
    };
    claim.onclick = () => {
      if (claim.hidden || claim.disabled) return;
      claim.disabled = true; claiming = true; stopped = false; schedule(0);
    };
    retry.onclick = ()=>schedule(0);
    window.addEventListener('online',()=>schedule(0));
    window.addEventListener('storage',e=>{if (e.key?.startsWith(queueKey)) schedule(50);});
    document.addEventListener('visibilitychange',()=>{if (!document.hidden) schedule(0);});
    schedule(0);
  }
  return {scope,preview,get paired(){return confirmed;},start,changed};
})();
