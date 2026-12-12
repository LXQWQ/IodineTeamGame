/* Private to this game and browser origin. The catalogue never contains ZIP blobs. */
(function () {
  'use strict';
  const mib = 1024 * 1024;
  const limit = 256 * mib;
  let opening;
  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open('phi-web-offline-charts', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('tracks', {keyPath:'id'});
        request.result.createObjectStore('packs');
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
    }).catch(err => { opening = null; throw err; });
    return opening;
  }
  async function read(store, operation) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const req = operation(db.transaction(store).objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function change(action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['tracks','packs'], 'readwrite');
      let failure;
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(failure || tx.error || new Error('无法写入缓存'));
      action(tx.objectStore('tracks'), tx.objectStore('packs'), err => { failure = err; tx.abort(); });
    });
  }
  function save(track, blob) {
    if (!Number.isSafeInteger(track.id) || track.id < 1 || !(blob instanceof Blob) || !blob.size || blob.size > 20*mib) {
      return Promise.reject(new Error('谱包无效或超过 20 MiB'));
    }
    return change((tracks,packs,fail) => {
      const scan = tracks.getAll();
      scan.onsuccess = () => {
        const total = scan.result.reduce((sum,row) => sum + (row.id === track.id ? 0 : row.size), blob.size);
        if (total > limit) { fail(new Error('谱面缓存已满，请先删除不再使用的谱面')); return; }
        const {id,title,artist,charter,level,difficulty} = track;
        tracks.put({id,title,artist,charter,level,difficulty,size:blob.size,savedAt:Date.now()});
        packs.put(blob,id);
      };
    });
  }
  window.PhiCache = {limit, save,
    list:() => read('tracks',s => s.getAll()),
    pack:id => read('packs',s => s.get(id)),
    remove:id => change((tracks,packs) => {tracks.delete(id);packs.delete(id);}),
  };
})();
