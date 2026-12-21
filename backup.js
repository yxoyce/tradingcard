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
const SHARE_LIMIT = 50 * 1024 * 1024; // Chrome 分享檔案的上限

// 把全部資料打包成一段一段的內容
async function buildBackupParts() {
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
    return parts;
}

function backupName(extension) {
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `photocard-backup-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}.${extension}`;
}

$('exportButton').onclick = async () => {
  $('exportButton').disabled = true;
  try {
    const parts = await buildBackupParts();
    const name = backupName('cardbackup');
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

// ---------- 分享到雲端硬碟 ----------
// 分成兩個按鈕：打包需要時間，而瀏覽器規定「分享」要在按下按鈕後馬上執行
let shareFile = null;

$('prepareShare').onclick = async () => {
  $('prepareShare').disabled = true;
  $('shareButton').hidden = true;
  try {
    let blob = new Blob(await buildBackupParts());
    // 壓縮讓檔案變小（匯入時會自動解開）
    if (window.CompressionStream) {
      $('backupStatus').textContent = '壓縮中…';
      blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
    }
    const size = (blob.size / 1024 / 1024).toFixed(1);
    shareFile = new File([blob], backupName('txt'), { type: 'text/plain' });

    if (blob.size > SHARE_LIMIT) {
      $('backupStatus').textContent = `備份有 ${size} MB，超過分享上限 50 MB。請改按「匯出備份」，再用雲端硬碟 App 上傳。`;
    } else if (!navigator.canShare || !navigator.canShare({ files: [shareFile] })) {
      $('backupStatus').textContent = '這個瀏覽器不支援分享檔案。請改按「匯出備份」，再用雲端硬碟 App 上傳。';
    } else {
      $('backupStatus').textContent = `打包好了（${size} MB）。請按下面的按鈕。`;
      $('shareButton').hidden = false;
    }
  } finally {
    $('prepareShare').disabled = false;
  }
};

$('shareButton').onclick = async () => {
  try {
    await navigator.share({ files: [shareFile] });
    $('backupStatus').textContent = `已交給您選的 App。請到雲端硬碟確認有這個檔案：${shareFile.name}`;
    $('shareButton').hidden = true;
    shareFile = null;
  } catch (error) {
    if (error.name === 'AbortError') {
      $('backupStatus').textContent = '已取消分享，可以再按一次。';
      return;
    }
    $('backupStatus').textContent = '分享失敗。請改按「匯出備份」，再用雲端硬碟 App 上傳。';
    throw error;
  }
};

// ---------- 匯入 ----------
// 一行一行讀，不必把整個檔案一次讀進來
async function readLines(file, onLine) {
  // 壓縮檔的開頭固定是 1f 8b
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  let stream = file.stream();
  if (head[0] === 0x1f && head[1] === 0x8b) stream = stream.pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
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
    resetFilter();
    renderGallery();
    $('backupStatus').textContent = `還原完成，共 ${state.cards.length} 款卡片。`;
  } catch (error) {
    $('backupStatus').textContent = '匯入失敗，原本的資料沒有變動。';
    throw error;
  }
};
