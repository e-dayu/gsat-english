'use strict';
const words = JSON.parse(document.querySelector('#word-data').textContent);
// Each page names its set in <body data-set="NN">, which keeps every set's records apart.
const prefix = 'gsat-vocab:set' + document.body.dataset.set + ':' + vocabProgress.scope;
const labels = { known: '已背', review: '不熟' };
const statuses = new Map();
const groups = new Map();
const entries = new Map();
const filters = [...document.querySelectorAll('[data-filter]')];
let filter = 'all';
let lastChange = null;

function read(id) {
  if (vocabProgress.preview) return null;
  try { return localStorage.getItem(prefix + id); }
  catch { document.querySelector('#warning').hidden = false; return null; }
}
function write(id, value, share = true) {
  statuses.set(id, value);
  if (vocabProgress.preview) return;
  try {
    if (value) localStorage.setItem(prefix + id, value);
    else localStorage.removeItem(prefix + id);
  } catch { document.querySelector('#warning').hidden = false; }
  if (share) vocabProgress.changed(id, value);
}
// Extension words stay on the page for good once their headword has been learned.
const revealed = new Set();
function reveal(id, shown) {
  if (shown) revealed.add(id); else revealed.delete(id);
  if (vocabProgress.preview) return;
  try {
    if (shown) localStorage.setItem(prefix + '~shown:' + id, '1');
    else localStorage.removeItem(prefix + '~shown:' + id);
  } catch {}
}
function syncRevealed(word) {
  if (word.id !== word.group) return;
  if (statuses.get(word.id) === 'known' && !revealed.has(word.id)) reveal(word.id, true);
  else if (read('~shown:' + word.id)) revealed.add(word.id);
}
function matches(word) { return filter === 'all' || statuses.get(word.id) === filter; }

function refresh() {
  for (const button of filters) {
    const key = button.dataset.filter;
    button.setAttribute('aria-pressed', String(key === filter));
    button.querySelector('span').textContent = key === 'all' ? words.length : words.filter(w => statuses.get(w.id) === key).length;
  }
  let anyVisible = false;
  for (const group of groups.values()) {
    const {root, children, members} = group;
    const expanded = revealed.has(members[0].id) || filter !== 'all';
    const childCount = members.slice(1).filter(matches).length;
    root.hidden = !members.some(matches);
    children.hidden = !expanded || !childCount;
    if (!root.hidden) anyVisible = true;
    for (const word of members) {
      const entry = entries.get(word.id);
      const mark = statuses.get(word.id);
      entry.hidden = !matches(word);
      entry.dataset.mark = mark || '';
      entry.classList.toggle('compact', mark === 'known' && !entry.classList.contains('unfolded'));
      entry.querySelector('.status').textContent = labels[mark] || '未標記';
    }
  }
  const empty = document.querySelector('#empty');
  empty.hidden = anyVisible;
  if (!anyVisible) empty.textContent = '目前沒有標為「' + labels[filter] + '」的字詞。';
}

// Keep the word at the same reading position when leaving a filtered list to show its family.
function keepPosition(entry, update) {
  const before = entry.getBoundingClientRect().top;
  update();
  if (entry.getClientRects().length) window.scrollBy(0, entry.getBoundingClientRect().top - before);
}
function fold(entry) {
  entry.classList.remove('unfolded');
  entry.querySelector('.face').setAttribute('aria-expanded', 'false');
}
function markWord(word, value) {
  const old = statuses.get(word.id);
  // A right swipe also closes a learned card that was reopened for review.
  if (value === 'known') fold(entries.get(word.id));
  if (old === value) {
    refresh();
    return;
  }
  const expand = word.id === word.group && value === 'known';
  lastChange = {word, old, filter, reveals:expand && !revealed.has(word.id)};
  write(word.id, value);
  if (expand) reveal(word.id, true);
  if (expand && filter !== 'all') {
    filter = 'all';
    keepPosition(entries.get(word.id), refresh);
  } else refresh();
  document.querySelector('#message').textContent = word.term + ' · ' + (labels[value] || '已清除標記') + (expand ? '，延伸詞已展開' : '');
  document.querySelector('#notice').hidden = false;
}
document.querySelector('#undo').onclick = () => {
  if (!lastChange) return;
  const {word, old, filter:previousFilter, reveals} = lastChange;
  write(word.id, old);
  if (reveals) reveal(word.id, false);
  filter = previousFilter;
  lastChange = null;
  refresh();
  document.querySelector('#notice').hidden = true;
  const face = entries.get(word.id).querySelector('.face');
  if (face.getClientRects().length) face.focus({preventScroll:true});
};

function attachSwipe(face, word) {
  if (!window.VocabGesture) return; // The arrow keys still mark the card.
  const entry = face.closest('.entry');
  const verdict = face.nextElementSibling;
  const calm = matchMedia('(prefers-reduced-motion:reduce)');
  const limit = () => Math.min(54, face.offsetWidth * 0.13);
  let armed = 0;
  let pending = false;
  function buzz(ms) { try { navigator.vibrate?.(ms); } catch {} }
  function arm(value) {
    if (value === armed) return;
    armed = value;
    if (value) buzz(10);
  }
  // The whole card follows the finger and leans around a pivot below it, like a held playing card.
  const lean = () => entry.offsetHeight < 120 ? 4 : 13; // A folded card is a wide strip: tilt it far less.
  function pose(dx) {
    const most = lean();
    const tilt = calm.matches ? 0 : Math.max(-most, Math.min(most, dx / face.offsetWidth * most * 1.5));
    return 'translateX(' + dx + 'px) rotate(' + tilt + 'deg)';
  }
  function show(dx) {
    entry.style.transform = pose(dx);
    entry.style.setProperty('--pull', Math.min(1, Math.abs(dx) / limit()));
    verdict.className = 'verdict ' + (dx < 0 ? 'review' : 'known') + (armed ? ' armed' : '');
    verdict.firstChild.textContent = dx < 0 ? '不熟' : '已背';
  }
  function clear() {
    armed = 0;
    entry.classList.remove('dragging');
    entry.style.transform = '';
    entry.style.removeProperty('--pull');
  }
  // Not far enough: the card swings back upright with a little overshoot.
  function settle() {
    const from = entry.style.transform;
    const pull = entry.style.getPropertyValue('--pull') || 0;
    clear();
    if (!from || calm.matches) return;
    entry.classList.add('lifted');
    verdict.animate([{opacity:pull}, {opacity:0}], {duration:180});
    const back = entry.animate([{transform:from}, {transform:pose(0)}], {duration:420, easing:'cubic-bezier(.2,1.5,.35,1)'});
    back.onfinish = back.oncancel = () => entry.classList.remove('lifted');
  }
  // Far enough or flicked: the card is thrown off-screen, marked, then dealt back into its place.
  function commit(direction) {
    const value = direction < 0 ? 'review' : 'known';
    buzz(18);
    if (calm.matches) { clear(); markWord(word, value); return; }
    pending = true;
    armed = direction;
    const from = entry.style.transform || pose(0);
    show(direction * limit());
    entry.style.transform = from;
    entry.classList.remove('dragging');
    entry.classList.add('lifted');
    const out = 'translate(' + direction * (innerWidth + face.offsetWidth * 0.4) + 'px,36px) rotate(' + direction * lean() * 2 + 'deg)';
    const fly = entry.animate([{transform:from}, {transform:out}], {duration:260, easing:'cubic-bezier(.4,0,.9,.6)', fill:'forwards'});
    fly.onfinish = () => {
      clear();
      markWord(word, value);
      fly.cancel();
      pending = false;
      if (!entry.getClientRects().length) { entry.classList.remove('lifted'); return; }
      const deal = entry.animate([{opacity:0, transform:'scale(.93)'}, {opacity:1, transform:'scale(1)'}], {duration:280, easing:'cubic-bezier(.2,.9,.3,1.25)'});
      deal.onfinish = deal.oncancel = () => entry.classList.remove('lifted');
    };
  }
  // Touch events allow horizontal intent to keep ownership when a thumb arcs vertically.
  // Vertical drags stay with the browser. DragGesture locks its axis once per contact.
  new VocabGesture.DragGesture(face, state => {
    const {event, active, last, movement:[dx], swipe:[flick], canceled, tap} = state;
    if (pending) return;
    if (tap) { if (last) settle(); return; }
    if (canceled || event.type.includes('cancel') || event.touches?.length > 1) {
      settle();
      if (active && !canceled) state.cancel();
      return;
    }
    if (active) {
      if (event.type === 'touchmove' && event.cancelable) event.preventDefault();
      if (!entry.classList.contains('dragging')) {
        for (const running of [...entry.getAnimations(), ...verdict.getAnimations()]) running.cancel();
        entry.classList.add('dragging');
      }
      if (Math.abs(dx) >= limit()) arm(Math.sign(dx));
      else if (dx * armed < limit() * 0.5) arm(0);
      show(dx);
    }
    if (last) {
      const direction = armed || (Math.sign(dx) === flick ? flick : 0);
      if (direction) commit(direction);
      else settle();
    }
  }, {
    axis:'x', axisThreshold:{touch:3, mouse:3, pen:3}, threshold:4,
    pointer:{touch:matchMedia('(pointer:coarse)').matches, keys:false},
    eventOptions:{passive:false}, filterTaps:true, tapsThreshold:7,
    swipe:{distance:28, velocity:0.38, duration:320}
  });
}
function makeGroup(word) {
  const root = document.createElement('section');
  root.className = 'group';
  root.setAttribute('aria-label', word.term);
  const children = document.createElement('div');
  children.className = 'children';
  children.id = word.id + '-children';
  const group = {root, children, members:[]};
  root.append(children);
  document.querySelector('#groups').append(root);
  groups.set(word.id, group);
  return group;
}
function makeEntry(word, group) {
  const entry = document.querySelector('#entry-template').content.firstElementChild.cloneNode(true);
  entry.dataset.word = word.id;
  const face = entry.querySelector('.face');
  const primary = word.id === word.group;
  entry.querySelector('.kind').textContent = primary ? '主詞條' : group.members[0].term + ' 的延伸詞';
  for (const [selector, value] of [['.term',word.term],['.meaning',word.meaning],['.sentence',word.example],['.translation',word.translation]]) {
    entry.querySelector(selector).textContent = value;
  }
  entry.querySelector('.meaning').id = word.id + '-meaning';
  entry.querySelector('.translation').id = word.id + '-translation';
  face.setAttribute('aria-controls', word.id + '-meaning ' + word.id + '-translation');
  face.onclick = () => {
    // A learned card steps through: headword only, whole card, Chinese shown, headword only.
    const known = statuses.get(word.id) === 'known';
    if (known && !entry.classList.contains('unfolded')) entry.classList.add('unfolded');
    else if (face.getAttribute('aria-expanded') !== 'true') face.setAttribute('aria-expanded', 'true');
    else fold(entry);
    entry.classList.toggle('compact', known && !entry.classList.contains('unfolded'));
  };
  // Keyboard equivalent of the swipe.
  face.onkeydown = event => {
    const value = {ArrowLeft:'review', ArrowRight:'known'}[event.key];
    if (!value || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    markWord(word, value);
  };
  if (primary) group.root.prepend(entry);
  else group.children.append(entry);
  attachSwipe(face, word);
  entries.set(word.id,entry);
  group.members.push(word);
}
for (const word of words) {
  statuses.set(word.id, read(word.id));
  syncRevealed(word);
  const group = groups.get(word.group) || makeGroup(word);
  makeEntry(word, group);
}
// Forget everything stored for this set only; other sets use a different key prefix.
document.querySelector('#reset').onclick = () => {
  if (!confirm(vocabProgress.preview ? '要清除這次預覽的標記嗎？' : '要清除這一篇的「不熟／已背」記錄嗎？\n' + (vocabProgress.paired ? '家長頁也會同步清除這一份的標記。' : '只清除這台裝置上的這一篇，其他篇不受影響。'))) return;
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
    for (const key of keys) if (!vocabProgress.preview && key.startsWith(prefix)) localStorage.removeItem(key);
  } catch { document.querySelector('#warning').hidden = false; }
  statuses.clear();
  if (vocabProgress.paired) for (const word of words) vocabProgress.changed(word.id, null);
  revealed.clear();
  filter = 'all';
  lastChange = null;
  document.querySelector('#notice').hidden = true;
  for (const entry of entries.values()) fold(entry);
  refresh();
};
for (const button of filters) button.onclick = () => { filter = button.dataset.filter; refresh(); };
window.addEventListener('storage', event => {
  if (vocabProgress.preview) return;
  if (event.key !== null && !event.key.startsWith(prefix)) return;
  for (const word of words) {
    const value = read(word.id);
    statuses.set(word.id,value);
    syncRevealed(word);
  }
  lastChange = null;
  document.querySelector('#notice').hidden = true;
  refresh();
});
refresh();
vocabProgress.start(words, statuses, marks => {
  for (const word of words) {
    const next = marks[word.id] || null;
    if ((statuses.get(word.id) || null) === next) continue;
    write(word.id, next, false);
    fold(entries.get(word.id));
    syncRevealed(word);
  }
  refresh();
});
