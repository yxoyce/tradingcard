// 畫面操作的程式
const $ = (id) => document.getElementById(id);

const state = {
  cards: [],
  members: [],
  types: [],
  works: [],
  page: 0,
  perPage: 9,
  pending: [],     // 選好但還沒儲存的照片
  viewing: null,   // 正在放大看的卡片
  expand: false,   // 是否展開複數
  filter: { member: '', type: '', work: '', rating: '' },
  sort: 'newest',
  viewList: [],    // 放大檢視時可以滑動的範圍
};

// ---------- 錯誤訊息 ----------
function showError(message) {
  $('errorText').textContent = '發生錯誤：' + message;
  $('errorBox').hidden = false;
}
$('errorClose').onclick = () => { $('errorBox').hidden = true; };
window.addEventListener('error', (e) => showError(`${e.message}（第 ${e.lineno} 行）`));
window.addEventListener('unhandledrejection', (e) => {
  showError(String(e.reason && e.reason.message ? `${e.reason.name}: ${e.reason.message}` : e.reason));
});

// ---------- 分頁切換 ----------
function showView(name) {
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== 'view-' + name; });
  document.querySelectorAll('nav button').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === name);
  });
}
document.querySelectorAll('nav button').forEach((b) => {
  b.onclick = () => showView(b.dataset.view);
});

// ---------- 圖鑑 ----------
// 手機每頁 9 張（3×3）；寬螢幕每頁 12 張（6×2 或 4×3，看螢幕比例）
function updateLayout() {
  const wide = window.innerWidth >= 700;
  const cols = !wide ? 3 : (window.innerWidth / window.innerHeight >= 1.4 ? 6 : 4);
  const perPage = wide ? 12 : 9;
  const firstIndex = state.page * state.perPage;
  state.perPage = perPage;
  state.page = Math.floor(firstIndex / perPage);
  $('grid').style.setProperty('--cols', cols);
  $('grid').style.setProperty('--rows', perPage / cols);
}

let thumbUrls = [];

// 舊版存的卡片沒有數量欄位，當作 1
const quantityOf = (card) => card.quantity || 1;

// 依照篩選條件和排序，回傳要顯示的卡片
function visibleCards() {
  const { member, type, work, rating } = state.filter;
  const list = state.cards.filter((card) =>
    (!member || card.memberId === member) &&
    (!type || card.typeId === type) &&
    (!work || (work === 'none' ? !card.workId : card.workId === work)) &&
    (!rating || card.rating === Number(rating)));
  const compare = {
    newest: (a, b) => b.createdAt - a.createdAt,
    oldest: (a, b) => a.createdAt - b.createdAt,
    ratingHigh: (a, b) => b.rating - a.rating || b.createdAt - a.createdAt,
    ratingLow: (a, b) => a.rating - b.rating || b.createdAt - a.createdAt,
  };
  return list.sort(compare[state.sort]);
}

const filterCount = () => Object.values(state.filter).filter(Boolean).length;

function galleryEntries() {
  const cards = visibleCards();
  if (!state.expand) return cards;
  return cards.flatMap((card) => Array(quantityOf(card)).fill(card));
}

function renderGallery() {
  thumbUrls.forEach((url) => URL.revokeObjectURL(url));
  thumbUrls = [];

  const entries = galleryEntries();
  const pages = Math.max(1, Math.ceil(entries.length / state.perPage));
  state.page = Math.min(Math.max(state.page, 0), pages - 1);

  const start = state.page * state.perPage;
  const cells = entries.slice(start, start + state.perPage).map((card) => {
    const slot = document.createElement('div');
    slot.className = 'slot';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card';
    button.onclick = () => openViewer(card);

    const img = document.createElement('img');
    const url = URL.createObjectURL(card.thumbnail); // 圖鑑只讀縮圖
    thumbUrls.push(url);
    img.src = url;
    img.alt = nameOf('members', card.memberId);

    const badge = document.createElement('span');
    const count = !state.expand && quantityOf(card) > 1 ? ` ×${quantityOf(card)}` : '';
    badge.textContent = '★' + card.rating + count;

    button.append(img, badge);
    slot.append(button);
    return slot;
  });

  const shown = visibleCards();
  const total = shown.reduce((sum, card) => sum + quantityOf(card), 0);
  const filtered = filterCount() > 0;
  $('filterButton').classList.toggle('active', filtered);
  $('filterButton').textContent = filtered ? `篩選中（${filterCount()}）` : '篩選排序';
  $('emptyHint').textContent = state.cards.length
    ? '沒有符合條件的卡片，按「篩選中」可以清除條件。'
    : '還沒有卡片，按下方「新增」開始收藏。';
  $('grid').replaceChildren(...cells);
  $('grid').hidden = entries.length === 0;
  $('emptyHint').hidden = entries.length !== 0;
  $('pager').hidden = entries.length === 0;
  $('totalCount').textContent = `${filtered ? '符合 ' : ''}${shown.length} 款・共 ${total} 張`;
  $('pageLabel').textContent = `${state.page + 1} / ${pages}`;
  $('prevPage').disabled = state.page === 0;
  $('nextPage').disabled = state.page === pages - 1;
}

$('prevPage').onclick = () => { state.page -= 1; renderGallery(); };
$('nextPage').onclick = () => { state.page += 1; renderGallery(); };
window.addEventListener('resize', () => { updateLayout(); renderGallery(); });

// 記住開關狀態（只存這個小設定，照片仍在 IndexedDB）
try { state.expand = localStorage.getItem('expandCopies') === '1'; } catch (e) { /* 不能存也沒關係 */ }
$('expandToggle').checked = state.expand;
$('expandToggle').onchange = () => {
  state.expand = $('expandToggle').checked;
  try { localStorage.setItem('expandCopies', state.expand ? '1' : '0'); } catch (e) { /* 略過 */ }
  state.page = 0;
  renderGallery();
};

// ---------- 放大檢視、滑動、刪除 ----------
let viewerUrl = null;

function nameOf(table, id) {
  const item = state[table].find((x) => x.id === id);
  return item ? item.name : '';
}

function showCard(card) {
  state.viewing = card;
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = URL.createObjectURL(card.image);
  $('viewerImage').src = viewerUrl;

  const index = state.viewList.indexOf(card);
  $('cardPosition').textContent = `${index + 1} / ${state.viewList.length}`;
  $('prevCard').disabled = index === 0;
  $('nextCard').disabled = index === state.viewList.length - 1;

  const source = [nameOf('works', card.workId), card.sourceItem].filter(Boolean).join('／');
  const lines = [
    `成員：${nameOf('members', card.memberId)}`,
    `類型：${nameOf('types', card.typeId)}`,
    `來源：${source || '未填'}`,
    `喜愛：${'★'.repeat(card.rating)}${'☆'.repeat(5 - card.rating)}`,
    `持有：${quantityOf(card)} 張`,
  ];
  if (card.acquiredAt) lines.push(`取得日期：${card.acquiredAt}`);
  if (card.note) lines.push(`備註：${card.note}`);
  $('viewerInfo').replaceChildren(...lines.map((text) => {
    const div = document.createElement('div');
    div.textContent = text;
    return div;
  }));
}

function openViewer(card) {
  state.viewList = visibleCards();
  showCard(card);
  $('viewer').showModal();
}

// step：1 是下一張，-1 是上一張
function moveCard(step) {
  const next = state.viewList[state.viewList.indexOf(state.viewing) + step];
  if (next) showCard(next);
}
$('prevCard').onclick = () => moveCard(-1);
$('nextCard').onclick = () => moveCard(1);
$('viewer').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') moveCard(-1);
  if (e.key === 'ArrowRight') moveCard(1);
});

let swipeStart = null;
$('viewerFrame').addEventListener('pointerdown', (e) => { swipeStart = { x: e.clientX, y: e.clientY }; });
$('viewerFrame').addEventListener('pointercancel', () => { swipeStart = null; });
$('viewerFrame').addEventListener('pointerup', (e) => {
  if (!swipeStart) return;
  const dx = e.clientX - swipeStart.x;
  const dy = e.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) moveCard(dx < 0 ? 1 : -1);
});

$('closeViewer').onclick = () => $('viewer').close();
$('viewer').addEventListener('close', () => {
  // 圖鑑跳到剛剛看的那張所在的頁
  const index = galleryEntries().indexOf(state.viewing);
  if (index >= 0) state.page = Math.floor(index / state.perPage);
  URL.revokeObjectURL(viewerUrl);
  viewerUrl = null;
  state.viewing = null;
  renderGallery();
});

$('deleteButton').onclick = async () => {
  const card = state.viewing;
  if (!card) return;
  const extra = quantityOf(card) > 1 ? `（持有的 ${quantityOf(card)} 張會一起刪除，只想減少數量請用「編輯」）` : '';
  if (!confirm(`確定要刪除這張卡片嗎？${extra}刪除後無法復原。`)) return;
  await dbDelete('cards', card.id);
  state.cards = state.cards.filter((c) => c !== card);
  state.viewing = null;
  $('viewer').close();
};

// ---------- 新增與編輯共用的欄位 ----------
const SELECTS = {
  members: { field: 'memberId', title: '新增成員', empty: '請選擇成員' },
  types: { field: 'typeId', title: '新增類型', empty: null },
  works: { field: 'workId', title: '新增作品', empty: '不指定' },
};

let addingTable = null;
let addingFields = null; // 按「＋新增」的是哪一組欄位

function createFields(container) {
  container.append($('fieldsTemplate').content.cloneNode(true));
  const input = (name) => container.querySelector(`[data-field="${name}"]`);
  const starBox = container.querySelector('.stars');
  let rating = 3;

  function renderStars() {
    [...starBox.children].forEach((button, i) => {
      button.classList.toggle('on', i < rating);
      button.setAttribute('aria-pressed', String(i + 1 === rating));
    });
  }
  for (let n = 1; n <= 5; n += 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '★';
    button.setAttribute('aria-label', `${n} 星`);
    button.onclick = () => { rating = n; renderStars(); };
    starBox.append(button);
  }

  const clampQuantity = (value) => Math.min(99, Math.max(1, Math.round(Number(value)) || 1));
  container.querySelectorAll('[data-step]').forEach((button) => {
    button.onclick = () => {
      input('quantity').value = clampQuantity(Number(input('quantity').value) + Number(button.dataset.step));
    };
  });

  function renderSelect(table, selectedId) {
    const select = input(SELECTS[table].field);
    const keep = selectedId !== undefined ? selectedId : select.value;
    const options = state[table].map((item) => new Option(item.name, item.id));
    if (SELECTS[table].empty) options.unshift(new Option(SELECTS[table].empty, ''));
    select.replaceChildren(...options);
    if (options.some((o) => o.value === keep)) select.value = keep;
  }

  const fields = {
    renderSelect,
    set(card) {
      Object.keys(SELECTS).forEach((t) => renderSelect(t, card[SELECTS[t].field] || ''));
      input('sourceItem').value = card.sourceItem || '';
      input('quantity').value = quantityOf(card);
      input('acquiredAt').value = card.acquiredAt || '';
      input('note').value = card.note || '';
      rating = card.rating || 3;
      renderStars();
    },
    get() {
      return {
        memberId: input('memberId').value,
        typeId: input('typeId').value,
        workId: input('workId').value || null,
        sourceItem: input('sourceItem').value.trim(),
        rating,
        quantity: clampQuantity(input('quantity').value),
        acquiredAt: input('acquiredAt').value || null,
        note: input('note').value.trim(),
      };
    },
  };

  container.querySelectorAll('[data-add]').forEach((button) => {
    button.onclick = () => {
      addingTable = button.dataset.add;
      addingFields = fields;
      $('nameTitle').textContent = SELECTS[addingTable].title;
      $('nameForm').reset();
      $('kindRow').hidden = addingTable !== 'works';
      $('nameDialog').showModal();
    };
  });
  return fields;
}

const addFields = createFields($('addFields'));
const editFields = createFields($('editFields'));

$('nameCancel').onclick = () => $('nameDialog').close();

$('nameForm').onsubmit = async (event) => {
  event.preventDefault();
  const table = addingTable;
  const name = $('nameInput').value.trim();
  if (!name) return;

  // 同名就直接選它，避免重複
  let item = state[table].find((x) => x.name === name);
  if (!item) {
    item = { id: newId(), name, createdAt: Date.now() };
    if (table === 'works') item.kind = $('kindSelect').value;
    await dbPutMany(table, [item]);
    state[table].push(item);
  }
  [addFields, editFields].forEach((f) => f.renderSelect(table, f === addingFields ? item.id : undefined));
  $('nameDialog').close();
};

// ---------- 編輯 ----------
$('editButton').onclick = () => {
  editFields.set(state.viewing);
  $('editDialog').showModal();
  $('editDialog').scrollTop = 0;
};
$('editCancel').onclick = () => $('editDialog').close();

$('editForm').onsubmit = async (event) => {
  event.preventDefault();
  const values = editFields.get();
  if (!values.memberId) return alert('請選擇成員');
  const old = state.viewing;
  const updated = { ...old, ...values, updatedAt: Date.now() };
  await dbPutMany('cards', [updated]);
  state.cards[state.cards.indexOf(old)] = updated;
  state.viewList[state.viewList.indexOf(old)] = updated;
  $('editDialog').close();
  showCard(updated);
};

// ---------- 選照片 ----------
function renderPreviews() {
  const items = state.pending.map((entry) => {
    const box = document.createElement('div');
    box.className = 'preview';
    const img = document.createElement('img');
    img.src = entry.url;
    img.alt = '待儲存的照片';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '✕';
    remove.setAttribute('aria-label', '移除這張');
    remove.onclick = () => {
      URL.revokeObjectURL(entry.url);
      state.pending = state.pending.filter((p) => p !== entry);
      renderPreviews();
    };
    box.append(img, remove);
    return box;
  });
  $('previews').replaceChildren(...items);
  $('saveButton').textContent = state.pending.length ? `儲存 ${state.pending.length} 張` : '儲存';
}

function addFiles(event) {
  for (const file of event.target.files) {
    state.pending.push({ file, url: URL.createObjectURL(file) });
  }
  event.target.value = ''; // 讓同一張可以再選一次
  renderPreviews();
}
$('cameraInput').onchange = addFiles;
$('albumInput').onchange = addFiles;

// ---------- 裁切與壓縮圖片 ----------
const CARD_RATIO = 55 / 85; // 寬 ÷ 高

// 置中裁成 55:85，再把高度縮到 maxSide 以內
function cropToBlob(bitmap, maxSide, quality) {
  let sw = bitmap.width;
  let sh = bitmap.height;
  if (sw / sh > CARD_RATIO) sw = sh * CARD_RATIO; // 太寬，裁左右
  else sh = sw / CARD_RATIO;                      // 太長，裁上下
  const scale = Math.min(1, maxSide / sh);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // 透明背景補成白色
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh,
    0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('圖片壓縮失敗'))),
      'image/jpeg',
      quality
    );
  });
}

async function processImage(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (error) {
    throw new Error(`無法讀取照片「${file.name}」，請改用 JPG 或 PNG 格式`);
  }
  const image = await cropToBlob(bitmap, 1600, 0.85);
  const thumbnail = await cropToBlob(bitmap, 300, 0.8);
  bitmap.close();
  return { image, thumbnail };
}

// ---------- 儲存新卡片 ----------
$('addForm').onsubmit = async (event) => {
  event.preventDefault();
  if (!state.pending.length) return alert('請先拍照或選照片');
  const fields = addFields.get();
  if (!fields.memberId) return alert('請選擇成員（沒有的話按「＋新增」）');

  $('saveButton').disabled = true;
  try {
    const records = [];
    const start = Date.now();
    for (let i = 0; i < state.pending.length; i += 1) {
      $('saveButton').textContent = `處理中 ${i + 1} / ${state.pending.length}…`;
      const images = await processImage(state.pending[i].file);
      records.push({
        id: newId(),
        ...images,
        ...fields,
        tags: [],
        extra: {},
        createdAt: start + i,
        updatedAt: start + i,
      });
    }
    await dbPutMany('cards', records);

    state.cards = [...records.reverse(), ...state.cards];
    state.pending.forEach((p) => URL.revokeObjectURL(p.url));
    state.pending = [];
    resetFilter(); // 避免剛新增的卡被篩選條件藏起來
    // 成員、類型、作品、星數保留，方便連續新增
    addFields.set({ ...fields, sourceItem: '', quantity: 1, acquiredAt: null, note: '' });
    renderGallery();
    showView('gallery');
  } finally {
    $('saveButton').disabled = false;
    renderPreviews();
  }
};

// ---------- 篩選與排序 ----------
function resetFilter() {
  state.filter = { member: '', type: '', work: '', rating: '' };
  state.page = 0;
}

function fillFilter(id, items, selected, extra = []) {
  $(id).replaceChildren(
    new Option('不限', ''),
    ...extra,
    ...items.map((item) => new Option(item.name, item.id)),
  );
  $(id).value = selected;
}

$('filterButton').onclick = () => {
  fillFilter('filterMember', state.members, state.filter.member);
  fillFilter('filterType', state.types, state.filter.type);
  fillFilter('filterWork', state.works, state.filter.work, [new Option('未指定作品', 'none')]);
  $('filterRating').value = state.filter.rating;
  $('sortSelect').value = state.sort;
  $('filterDialog').showModal();
};

$('filterForm').onsubmit = (event) => {
  event.preventDefault();
  state.filter = {
    member: $('filterMember').value,
    type: $('filterType').value,
    work: $('filterWork').value,
    rating: $('filterRating').value,
  };
  state.sort = $('sortSelect').value;
  state.page = 0;
  $('filterDialog').close();
  renderGallery();
};

$('filterClear').onclick = () => {
  resetFilter();
  $('filterDialog').close();
  renderGallery();
};

// ---------- 統計（計算全部卡片，不受篩選影響） ----------
$('statsButton').onclick = () => {
  const sum = (cards) => cards.reduce((n, card) => n + quantityOf(card), 0);
  $('statsTotal').textContent = `總共 ${state.cards.length} 款、${sum(state.cards)} 張`;
  const rows = state.members
    .map((member) => {
      const cards = state.cards.filter((c) => c.memberId === member.id);
      return [member.name, cards.length, sum(cards)];
    })
    .sort((a, b) => b[2] - a[2]);
  $('statsBody').replaceChildren(...rows.map((values) => {
    const tr = document.createElement('tr');
    values.forEach((value) => {
      const td = document.createElement('td');
      td.textContent = value;
      tr.append(td);
    });
    return tr;
  }));
  $('statsDialog').showModal();
};
$('statsClose').onclick = () => $('statsDialog').close();

// ---------- 啟動 ----------
async function loadData() {
  const tables = ['cards', 'members', 'types', 'works'];
  const results = await Promise.all(tables.map(dbGetAll));
  tables.forEach((table, i) => {
    state[table] = results[i].sort((a, b) => a.createdAt - b.createdAt);
  });
  state.cards.reverse(); // 最新的排最前面
}

async function start() {
  await loadData();
  addFields.set({});
  renderPreviews();
  updateLayout();
  renderGallery();

  // 請瀏覽器盡量不要自動清掉資料
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
}

start();
