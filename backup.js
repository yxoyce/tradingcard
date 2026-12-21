// 匯出與匯入備份
// 檔案格式：第 1 行是名單和版本號，之後每一行是一張卡片（含圖片）。
// 一行一張，卡片很多時手機也比較不會記憶體不足。
const SCHEMA_VERSION = 1;
const BACKUP_APP = 'photocard-book';

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const [head, body] = dataUrl.split(',');
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: head.slice(5, head.indexOf(';')) });
}

// ---------- 匯出 ----------
$('exportButton').onclick = async () => {
  $('exportButton').disabled = true;
  try {
    const header = {
      app: BACKUP_APP,
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      cardCount: state.cards.length,
      members: state.members,
      types: state.types,
      works: state.works,
    };
    const parts = [JSON.stringify(header) + '\n'];
    for (let i = 0; i < state.cards.length; i += 1) {
      $('backupStatus').textContent = `打包中 ${i + 1} / ${state.cards.length}…`;
      const card = state.cards[i];
      const line = JSON.stringify({
        ...card,
        image: await blobToDataUrl(card.image),
        thumbnail: await blobToDataUrl(card.thumbnail),
      }) + '\n';
      parts.push(new Blob([line]));
    }

    const d = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const name = `photocard-backup-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.cardbackup`;
    const url = URL.createObjectURL(new Blob(parts, { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    $('backupStatus').textContent = `已匯出 ${state.cards.length} 款卡片，請到手機的「下載」資料夾確認：${name}`;
  } finally {
    $('exportButton').disabled = false;
  }
};

// ---------- 匯入 ----------
// 一行一行讀，不必把整個檔案一次讀進來
async function readLines(file, onLine) {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let pieces = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const split = value.split('\n');
    for (let i = 0; i < split.length; i += 1) {
      pieces.push(split[i]);
      if (i < split.length - 1) {
        const line = pieces.join('');
        pieces = [];
        if (line.trim()) onLine(line);
      }
    }
  }
  const last = pieces.join('');
  if (last.trim()) onLine(last);
}

// 先把整個檔案檢查完，確定沒問題才會動到手機裡的資料
async function parseBackup(file) {
  let header = null;
  const cards = [];
  try {
    await readLines(file, (line) => {
      const data = JSON.parse(line);
      if (!header) {
        header = data;
        return;
      }
      if (!data.id || !data.image || !data.thumbnail) throw new Error('卡片資料不完整');
      cards.push({ ...data, image: dataUrlToBlob(data.image), thumbnail: dataUrlToBlob(data.thumbnail) });
    });
  } catch (error) {
    throw new Error('備份檔讀取失敗，檔案可能不完整或選錯了');
  }
  if (!header || header.app !== BACKUP_APP) throw new Error('這不是小卡冊的備份檔');
  if (header.schemaVersion > SCHEMA_VERSION) throw new Error('備份檔來自較新的版本，請先更新網頁');
  const listsOk = [header.members, header.types, header.works].every(Array.isArray);
  if (!listsOk || cards.length !== header.cardCount) throw new Error('備份檔不完整');
  return { cards, members: header.members, types: header.types, works: header.works };
}

$('importInput').onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  $('backupStatus').textContent = '檢查備份檔中…';
  try {
    const data = await parseBackup(file);
    const ok = confirm(
      `備份檔有 ${data.cards.length} 款卡片，手機目前有 ${state.cards.length} 款。\n` +
      '匯入後，目前的資料會全部被備份取代。確定嗎？'
    );
    if (!ok) {
      $('backupStatus').textContent = '已取消，資料沒有變動。';
      return;
    }
    await dbReplaceAll(data);
    await loadData();
    addFields.set({});
    state.page = 0;
    renderGallery();
    $('backupStatus').textContent = `還原完成，共 ${state.cards.length} 款卡片。`;
  } catch (error) {
    $('backupStatus').textContent = '匯入失敗，原本的資料沒有變動。';
    throw error;
  }
};
