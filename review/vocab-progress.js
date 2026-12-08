'use strict';
// The public page retains its original device storage. Paired cards run on the course
// origin so family progress works on phones that block cross-site cookies or requests.
const vocabProgress = (() => {
  const course = 'https://english-commute-day1-1109.workspace-294990.chatgpt.site';
  const hosted = document.body.hasAttribute('data-family-sync');
  const set = document.body.dataset.set;
  const pairingKey = 'gsat-vocab-family:' + set;
  const fragment = new URLSearchParams(location.hash.slice(1));
  const valid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.[a-f0-9]{64}$/;
  const get = key => { try {return localStorage.getItem(key);} catch {return null;} };
  const put = (key,value) => { try {localStorage.setItem(key,value);return true;} catch {return false;} };
  const remove = key => { try {localStorage.removeItem(key);} catch {} };
  const previous = get(pairingKey);
  const provided = fragment.get('vocab');
  const token = valid.test(provided || '') ? provided : valid.test(previous || '') ? previous : '';
  const scope = hosted ? (token ? token.split('.')[0] : 'guest') + ':' : '';
  const paired = hosted && !!token;
  const queueKey = 'gsat-vocab-outbox:' + set + ':' + scope;
  const seedKey = 'gsat-vocab-import:' + set + ':' + scope;
  const memory = new Map();
  let retryTimer, tasks, opened = false, busy = false, delay = 3000, stopped = false;

  function pending(id) {
    return memory.get(id) || get(queueKey + id);
  }
  function changed(id,value) {
    if (!paired) return;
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
    window.addEventListener('hashchange',()=>{
      if (valid.test(new URLSearchParams(location.hash.slice(1)).get('vocab') || '')) location.reload();
    });
    if (provided && valid.test(provided)) put(pairingKey,provided);
    if (!hosted && token && !new URLSearchParams(location.search).has('local')) {
      const destination = new URL('/vocab/vocab-01.html',course);
      destination.searchParams.set('openExternalBrowser','1');
      const seed = words.map(w => previous && previous !== token ? '0' :
        ({known:'1',review:'2'}[statuses.get(w.id)] || '0')).join('');
      destination.hash = new URLSearchParams({vocab:token,seed}).toString();
      location.replace(destination.href);
      return;
    }
    const status = document.querySelector('#sync-status');
    if (!paired) {
      if (hosted) status.textContent = '請從家長提供的單字專用連結開啟，以同步進度。';
      return;
    }
    const retry = document.querySelector('#retry-sync');
    const seed = fragment.get('seed') || '';
    if (seed.length === words.length && /^[012]+$/.test(seed)) put(seedKey,seed);
    const firstSeed = get(seedKey) || seed;
    if (location.hash) history.replaceState(null,'',location.pathname + location.search);
    function queue() {
      return words.map(w=>[w.id,pending(w.id)]).filter(([,change])=>change);
    }
    function mergePending(marks) {
      for (const [id,raw] of queue()) marks[id] = JSON.parse(raw)[0];
      apply(marks);
    }
    const seedMarks = {};
    for (const [i,w] of words.entries()) {
      const value = firstSeed[i] === '1' ? 'known' : firstSeed[i] === '2' ? 'review' : statuses.get(w.id);
      if (value) seedMarks[w.id] = value;
    }
    if (firstSeed && !get(pairingKey + ':ready:' + scope)) mergePending({...seedMarks});
    async function flush() {
      const action = opened ? 'edit' : 'open';
      const batch = action === 'edit' ? queue() : [];
      if (action === 'edit' && !batch.length) return;
      const marks = action === 'open' ? seedMarks : Object.fromEntries(batch.map(([id,raw])=>[id,JSON.parse(raw)[0]]));
      status.textContent = '正在同步給家長…';
      const controller = new AbortController();
      const timer = setTimeout(()=>controller.abort(),12000);
      try {
        const res = await fetch('/api/vocab01/student',{method:'POST',cache:'no-store',credentials:'same-origin',
          headers:{'Content-Type':'application/json',Authorization:'Bearer ' + token},
          body:JSON.stringify({action,marks}),signal:controller.signal});
        if (res.status === 401) {
          stopped = true;
          status.textContent = '學生連結已失效，請向家長取得目前的單字專用連結。也可以複製現況回貼。';
          retry.hidden = true;
          return;
        }
        if (!res.ok) throw Error('sync');
        const data = await res.json();
        if (!data.marks || !data.updatedAt) throw Error('response');
        for (const [id,raw] of batch) {
          if (pending(id) === raw) {remove(queueKey + id);memory.delete(id);}
        }
        opened = true;
        put(pairingKey + ':ready:' + scope,'1');
        remove(seedKey);
        mergePending(data.marks);
        delay = 3000; retry.hidden = true;
        const time = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(data.updatedAt));
        status.textContent = '已同步給家長 · ' + time + '（臺北時間）';
        if (queue().length) schedule(0);
      } catch {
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
    retry.onclick = ()=>schedule(0);
    window.addEventListener('online',()=>schedule(0));
    window.addEventListener('storage',e=>{if (e.key?.startsWith(queueKey)) schedule(50);});
    document.addEventListener('visibilitychange',()=>{if (!document.hidden) schedule(0);});
    schedule(0);
  }
  return {scope,paired,start,changed};
})();
