// The game's folders in the browser (IndexedDB), shared by index.html and publisher.html.

// petz4: 1: Adopted Petz; 2: PetzPix (the photos); 3: Pictures (the picture frames' BMPs); 4: the files
// UpdateAdoptedPets and LoadAdoptedPets move away (petmodule.js moveBadPetzFile)
export const PET_FOLDERS = ['Adopted Petz', 'PetzPix', 'Pictures', 'Petz Missing Breedz', 'Invalid Petz II Petz'];
export const PET_DB = ['petz4', 4, PET_FOLDERS];

// (a page of an older version in another tab keeps the database: the browser waits until that is closed)
export function openDb(name, version, stores) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name, version);
    r.onupgradeneeded = () => { for (const n of stores) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export function readFolder(db, name, m = new Map()) {    // -> Map file name -> bytes
  return new Promise((res, rej) => {
    const req = db.transaction(name).objectStore(name).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (c) { m.set(c.key, new Uint8Array(c.value)); c.continue(); } else res(m);
    };
    req.onerror = () => rej(req.error);
  });
}

export const writeFile = (db, folder, name, bytes) => db.transaction(folder, 'readwrite').objectStore(folder).put(bytes, name);
export const deleteFile = (db, folder, name) => db.transaction(folder, 'readwrite').objectStore(folder).delete(name);
