'use strict';
// ---------- receipt photos (kept in IndexedDB, not in the main saved data) ----------
const PHOTO_MAX_PX = 1600;
const PHOTO_QUALITY = 0.72;
let draft = { photos: [], removed: [] };
let dbPromise = null;
function photoDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('jobbooks-photos', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('photos');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}
async function photoTx(mode, fn) {
  const db = await photoDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('photos', mode);
    const result = fn(tx.objectStore('photos'));
    tx.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const putPhoto = (id, url) => photoTx('readwrite', (s) => s.put(url, id));
const getPhoto = (id) => photoTx('readonly', (s) => s.get(id)).catch(() => undefined);
const deletePhotos = (ids) => (ids.length ? photoTx('readwrite', (s) => ids.forEach((id) => s.delete(id))).catch((e) => console.error('Could not delete photos', e)) : Promise.resolve());
const clearPhotos = () => photoTx('readwrite', (s) => s.clear());

function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, PHOTO_MAX_PX / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(src);
      resolve(canvas.toDataURL('image/jpeg', PHOTO_QUALITY));
    };
    img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('unreadable')); };
    img.src = src;
  });
}

function renderThumbs() {
  const box = $('[data-thumbs]');
  if (!box) return;
  box.replaceChildren(...draft.photos.map((p) => {
    const wrap = document.createElement('div'); wrap.className = 'thumb';
    const img = document.createElement('img'); img.src = p.url; img.alt = 'Receipt photo'; img.dataset.act = 'photo-view';
    const del = document.createElement('button'); del.type = 'button'; del.textContent = '×'; del.dataset.act = 'photo-remove'; del.dataset.id = p.id; del.setAttribute('aria-label', 'Remove photo');
    wrap.append(img, del);
    return wrap;
  }));
}

async function addPhotos(files) {
  const bad = [];
  for (const file of files) {
    try { draft.photos.push({ id: JB.makeId(), url: await shrinkImage(file), isNew: true }); } catch (e) { bad.push(file.name); }
  }
  renderThumbs();
  const form = $('form[data-form="cost"]');
  if (bad.length && form) formError(form, `Could not read: ${bad.join(', ')}. Try a JPG or PNG photo.`);
}
