'use strict';
const words = JSON.parse(document.querySelector('#word-data').textContent);
const prefix = 'gsat-vocab:set01:';
const labels = { known: '已背', review: '不熟' };
const statuses = new Map();
const groups = new Map();
const entries = new Map();
const filters = [...document.querySelectorAll('[data-filter]')];
let filter = 'all';
let lastChange = null;

function read(id) {
  try { return localStorage.getItem(prefix + id); }
  catch { document.querySelector('#warning').hidden = false; return null; }
}
function write(id, value) {
  statuses.set(id, value);
  try {
    if (value) localStorage.setItem(prefix + id, value);
    else localStorage.removeItem(prefix + id);
  } catch { document.querySelector('#warning').hidden = false; }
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
    const {root, children, members, fold} = group;
    const expanded = group.open || filter !== 'all';
    const childCount = members.slice(1).filter(matches).length;
    root.hidden = !members.some(matches);
    children.hidden = !expanded || !childCount;
    fold.hidden = filter !== 'all';
    fold.setAttribute('aria-expanded', String(expanded));
    fold.firstChild.textContent = (expanded ? '收起' : '展開') + ' ' + (members.length - 1) + ' 個延伸字詞';
    fold.lastChild.textContent = expanded ? '▴' : '▾';
    if (!root.hidden) anyVisible = true;
    for (const word of members) {
      const entry = entries.get(word.id);
      const mark = statuses.get(word.id);
      entry.hidden = !matches(word);
      entry.dataset.mark = mark || '';
      entry.querySelector('.status').textContent = labels[mark] || '未標記';
      for (const button of entry.querySelectorAll('[data-mark]')) {
        button.setAttribute('aria-pressed', String(mark === button.dataset.mark));
      }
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
function markWord(word, value) {
  const group = groups.get(word.group);
  const old = statuses.get(word.id);
  if (old === value) return;
  lastChange = {word, old, open:group.open, filter};
  write(word.id, value);
  const expand = word.id === word.group && value === 'known';
  if (expand) group.open = true;
  if (expand && filter !== 'all') {
    filter = 'all';
    keepPosition(entries.get(word.id), refresh);
  } else refresh();
  document.querySelector('#message').textContent = word.term + ' · ' + (labels[value] || '已清除標記') + (expand ? '，延伸詞已展開' : '');
  document.querySelector('#notice').hidden = false;
}
document.querySelector('#undo').onclick = () => {
  if (!lastChange) return;
  const {word, old, open, filter:previousFilter} = lastChange;
  write(word.id, old);
  groups.get(word.group).open = open;
  filter = previousFilter;
  lastChange = null;
  refresh();
  document.querySelector('#notice').hidden = true;
  const face = entries.get(word.id).querySelector('.face');
  if (face.getClientRects().length) face.focus({preventScroll:true});
};

function attachSwipe(face, word) {
  if (!window.VocabGesture) return; // The two marking buttons also work independently.
  const cue = face.previousElementSibling;
  const status = face.querySelector('.status');
  const limit = () => Math.min(54, face.offsetWidth * 0.13);
  const stamp = face.nextElementSibling;
  let armed = 0;
  let pending = false;
  stamp.onanimationend = event => { if (event.target === stamp) stamp.classList.remove('show'); };
  function buzz(ms) { try { navigator.vibrate?.(ms); } catch {} }
  function arm(value) {
    if (value === armed) return;
    armed = value;
    cue.classList.toggle('armed', value !== 0);
    if (value) buzz(10);
  }
  // Releasing covers the card with a full-colour stamp, so the mark is felt at the moment of letting go.
  function commit(value) {
    stamp.className = 'stamp ' + value;
    stamp.firstChild.textContent = value === 'known' ? '✓ 已背' : '不熟 · 再複習';
    void stamp.offsetWidth;
    stamp.classList.add('show');
    buzz(18);
    const expands = word.id === word.group && value === 'known';
    if (filter === 'all' || filter === value || expands) return markWord(word, value);
    // The card is about to leave this filtered list: let the stamp be seen first.
    pending = true;
    setTimeout(() => { pending = false; markWord(word, value); }, 420);
  }
  function settle() {
    arm(0);
    status.textContent = labels[statuses.get(word.id)] || '未標記';
    face.classList.remove('dragging');
    face.style.transform = '';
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
      if (Math.abs(dx) >= limit()) arm(Math.sign(dx));
      else if (dx * armed < limit() * 0.5) arm(0);
      face.classList.add('dragging');
      const distance = Math.sign(dx) * Math.min(Math.abs(dx), face.offsetWidth * 0.55);
      face.style.transform = 'translateX(' + distance + 'px)';
      cue.classList.toggle('left', dx < 0);
      cue.textContent = armed ? (dx < 0 ? '放手 ✓ 不熟' : '已背 ✓ 放手') : (dx < 0 ? '← 不熟' : '已背 →');
      status.textContent = armed ? '放手標為' + (armed < 0 ? '不熟' : '已背') : '繼續左右滑';
    }
    if (last) {
      const direction = armed || (Math.sign(dx) === flick ? flick : 0);
      settle();
      if (direction) commit(direction < 0 ? 'review' : 'known');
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
  const fold = document.createElement('button');
  fold.className = 'fold';
  fold.append(document.createElement('span'), document.createElement('span'));
  fold.lastChild.setAttribute('aria-hidden','true');
  const children = document.createElement('div');
  children.className = 'children';
  children.id = word.id + '-children';
  fold.setAttribute('aria-controls',children.id);
  const group = {root, fold, children, members:[], open:statuses.get(word.id)==='known'};
  fold.onclick = () => { group.open = !group.open; refresh(); };
  root.append(fold, children);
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
  face.onclick = () => face.setAttribute('aria-expanded', String(face.getAttribute('aria-expanded') !== 'true'));
  for (const button of entry.querySelectorAll('[data-mark]')) {
    button.setAttribute('aria-label', word.term + '，' + labels[button.dataset.mark]);
    button.onclick = () => markWord(word, statuses.get(word.id) === button.dataset.mark ? null : button.dataset.mark);
  }
  if (primary) group.root.prepend(entry);
  else group.children.append(entry);
  attachSwipe(face, word);
  entries.set(word.id,entry);
  group.members.push(word);
}
for (const word of words) {
  statuses.set(word.id, read(word.id));
  const group = groups.get(word.group) || makeGroup(word);
  makeEntry(word, group);
}
for (const button of filters) button.onclick = () => { filter = button.dataset.filter; refresh(); };
window.addEventListener('storage', event => {
  if (event.key !== null && !event.key.startsWith(prefix)) return;
  for (const word of words) {
    const value = read(word.id);
    if (word.id === word.group && value === 'known' && statuses.get(word.id) !== value) groups.get(word.group).open = true;
    statuses.set(word.id,value);
  }
  lastChange = null;
  document.querySelector('#notice').hidden = true;
  refresh();
});
refresh();
