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
  rating: 3,
  viewing: null,   // 正在放大看的卡片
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

function renderGallery() {
  thumbUrls.forEach((url) => URL.revokeObjectURL(url));
  thumbUrls = [];

  const total = state.cards.length;
  const pages = Math.max(1, Math.ceil(total / state.perPage));
  state.page = Math.min(Math.max(state.page, 0), pages - 1);

  const start = state.page * state.perPage;
  const cells = state.cards.slice(start, start + state.perPage).map((card) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card';
    button.onclick = () => openViewer(card);

    const img = document.createElement('img');
    const url = URL.createObjectURL(card.thumbnail); // 圖鑑只讀縮圖
    thumbUrls.push(url);
    img.src = url;
    img.alt = nameOf('members', card.memberId);

    const stars = document.createElement('span');
    stars.textContent = '★' + card.rating;

    button.append(img, stars);
    return button;
  });

  $('grid').replaceChildren(...cells);
  $('grid').hidden = total === 0;
  $('emptyHint').hidden = total !== 0;
  $('pager').hidden = total === 0;
  $('totalCount').textContent = `共 ${total} 張`;
  $('pageLabel').textContent = `${state.page + 1} / ${pages}`;
  $('prevPage').disabled = state.page === 0;
  $('nextPage').disabled = state.page === pages - 1;
}

$('prevPage').onclick = () => { state.page -= 1; renderGallery(); };
$('nextPage').onclick = () => { state.page += 1; renderGallery(); };
window.addEventListener('resize', () => { updateLayout(); renderGallery(); });

// ---------- 放大檢視與刪除 ----------
let viewerUrl = null;

function nameOf(table, id) {
  const item = state[table].find((x) => x.id === id);
  return item ? item.name : '';
}

function openViewer(card) {
  state.viewing = card;
  viewerUrl = URL.createObjectURL(card.image);
  $('viewerImage').src = viewerUrl;

  const source = [nameOf('works', card.workId), card.sourceItem].filter(Boolean).join('／');
  const lines = [
    `成員：${nameOf('members', card.memberId)}`,
    `類型：${nameOf('types', card.typeId)}`,
    `來源：${source || '未填'}`,
    `喜愛：${'★'.repeat(card.rating)}${'☆'.repeat(5 - card.rating)}`,
  ];
  $('viewerInfo').replaceChildren(...lines.map((text) => {
    const div = document.createElement('div');
    div.textContent = text;
    return div;
  }));
  $('viewer').showModal();
}

$('closeViewer').onclick = () => $('viewer').close();
$('viewer').addEventListener('close', () => {
  URL.revokeObjectURL(viewerUrl);
  state.viewing = null;
});

$('deleteButton').onclick = async () => {
  const card = state.viewing;
  if (!card || !confirm('確定要刪除這張卡片嗎？刪除後無法復原。')) return;
  await dbDelete('cards', card.id);
  state.cards = state.cards.filter((c) => c.id !== card.id);
  $('viewer').close();
  renderGallery();
};

// ---------- 下拉選單與就地新增 ----------
const SELECTS = {
  members: { id: 'memberSelect', title: '新增成員', empty: '請選擇成員' },
  types: { id: 'typeSelect', title: '新增類型', empty: null },
  works: { id: 'workSelect', title: '新增作品', empty: '不指定' },
};

function renderSelect(table, selectedId) {
  const select = $(SELECTS[table].id);
  const keep = selectedId !== undefined ? selectedId : select.value;
  const options = state[table].map((item) => new Option(item.name, item.id));
  if (SELECTS[table].empty) options.unshift(new Option(SELECTS[table].empty, ''));
  select.replaceChildren(...options);
  if (options.some((o) => o.value === keep)) select.value = keep;
}

let addingTable = null;

document.querySelectorAll('[data-add]').forEach((button) => {
  button.onclick = () => {
    addingTable = button.dataset.add;
    $('nameTitle').textContent = SELECTS[addingTable].title;
    $('nameForm').reset();
    $('kindRow').hidden = addingTable !== 'works';
    $('nameDialog').showModal();
  };
});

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
  renderSelect(table, item.id);
  $('nameDialog').close();
};

// ---------- 星數 ----------
function renderStars() {
  [...$('stars').children].forEach((button, i) => {
    button.classList.toggle('on', i < state.rating);
    button.setAttribute('aria-pressed', String(i + 1 === state.rating));
  });
}
for (let n = 1; n <= 5; n += 1) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = '★';
  button.setAttribute('aria-label', `${n} 星`);
  button.onclick = () => { state.rating = n; renderStars(); };
  $('stars').append(button);
}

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

// ---------- 壓縮圖片 ----------
function resizeToBlob(bitmap, maxSide, quality) {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // 透明背景補成白色
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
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
  const image = await resizeToBlob(bitmap, 1600, 0.85);
  const thumbnail = await resizeToBlob(bitmap, 300, 0.8);
  bitmap.close();
  return { image, thumbnail };
}

// ---------- 儲存 ----------
$('addForm').onsubmit = async (event) => {
  event.preventDefault();
  if (!state.pending.length) return alert('請先拍照或選照片');
  if (!$('memberSelect').value) return alert('請選擇成員（沒有的話按「＋新增」）');

  const fields = {
    memberId: $('memberSelect').value,
    typeId: $('typeSelect').value,
    workId: $('workSelect').value || null,
    sourceItem: $('sourceItem').value.trim(),
    rating: state.rating,
  };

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
        acquiredAt: null,
        note: '',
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
    state.page = 0;
    $('sourceItem').value = '';
    renderGallery();
    showView('gallery');
  } finally {
    $('saveButton').disabled = false;
    renderPreviews();
  }
};

// ---------- 啟動 ----------
async function start() {
  const tables = ['cards', 'members', 'types', 'works'];
  const results = await Promise.all(tables.map(dbGetAll));
  tables.forEach((table, i) => {
    state[table] = results[i].sort((a, b) => a.createdAt - b.createdAt);
  });
  state.cards.reverse(); // 最新的排最前面

  Object.keys(SELECTS).forEach((table) => renderSelect(table));
  renderStars();
  renderPreviews();
  updateLayout();
  renderGallery();

  // 請瀏覽器盡量不要自動清掉資料
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
}

start();
