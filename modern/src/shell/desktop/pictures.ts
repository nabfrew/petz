// The small pictures of the Desktop, drawn for it: 32 x 32, in the few colours that icons had.
const P = {
  computer: '<path fill="#d8d4c4" stroke="#000" d="M4.500 4.500h23v17h-23z"/><path fill="#0d7f7c" stroke="#666" d="M7.500 7.500h17v11h-17z"/><path fill="#ffe98a" d="M10 10h3v3h-3z"/><path fill="#d8d4c4" stroke="#000" d="M2.500 23.500h27v5h-27z"/><path fill="#3a3" d="M24 25h3v2h-3z"/><path stroke="#666" d="M5 26.500h9"/>',
  folder: '<path fill="#f0c040" stroke="#7a5a00" d="M3.500 7.500h9l3 3h13v17h-25z"/><path fill="#ffe08a" stroke="#7a5a00" d="M3.500 13.500h25v14h-25z"/>',
  page: '<path fill="#fff" stroke="#000" d="M7.500 3.500h13l5 5v20h-18z"/><path fill="#ddd" stroke="#000" d="M20.500 3.500v5h5"/><path stroke="#2a4a9a" d="M10 12.500h12M10 15.500h12M10 18.500h9M10 21.500h12M10 24.500h6"/>',
  paint: '<path fill="#c98f4a" stroke="#000" d="M16 5C7 5 2.500 11 2.500 17S8 28 14 27c3-.5 1-4 3-5.500s11 2 12-6S24 5 16 5z"/><circle cx="9" cy="14" r="2.500" fill="#d22"/><circle cx="14" cy="9.500" r="2.500" fill="#fc0"/><circle cx="21" cy="10" r="2.500" fill="#2a2"/><circle cx="25" cy="15" r="2.500" fill="#24c"/><path stroke="#000" fill="#fff" d="M10 23a3 3 0 105-1 3 3 0 00-5 1z"/>',
  chat: '<path fill="#fff" stroke="#000" d="M3.500 4.500h19v13h-11l-5 5v-5h-3z"/><path fill="#ffb3d1" stroke="#000" d="M11.500 13.500h17v11h-3v4l-5-4h-9z"/><path stroke="#000" d="M7 8.500h12M7 11.500h4M15 17.500h10M15 20.500h7"/>',
  basket: '<path fill="#cfd8dc" stroke="#000" d="M6.500 9.500h19l-3 19h-13z"/><path stroke="#567" fill="none" d="M10 12l2 14M16 12v14M22 12l-2 14M8 16.500h16M9 21.500h14"/><path fill="#e4eaec" stroke="#000" d="M5.500 7.500h21v3h-21z"/>',
  full: '<path fill="#fff" stroke="#000" d="M9 8l3-6 6 2 2 4zM17 8l3-5 5 3-2 3z"/><path fill="#cfd8dc" stroke="#000" d="M6.500 9.500h19l-3 19h-13z"/><path stroke="#567" fill="none" d="M10 12l2 14M16 12v14M22 12l-2 14M8 16.500h16M9 21.500h14"/>',
  paw: '<g fill="#c8261b" stroke="#000"><ellipse cx="16" cy="21.500" rx="8" ry="6.500"/><circle cx="6.500" cy="13.500" r="3.500"/><circle cx="12.500" cy="8" r="3.800"/><circle cx="19.500" cy="8" r="3.800"/><circle cx="25.500" cy="13.500" r="3.500"/></g>',
  bone: '<g transform="rotate(-35 16 16)" fill="#fff6dc" stroke="#7a5a30"><path d="M8 13a3.500 3.500 0 10-4 3 3.500 3.500 0 104 3h16a3.500 3.500 0 104-3 3.500 3.500 0 10-4-3z"/></g>',
  door: '<path fill="#8fd0ff" stroke="#000" d="M6.500 3.500h19v25h-19z"/><path fill="#5a3" d="M7 20h18v8H7z"/><circle cx="21" cy="9" r="3" fill="#ffd400"/><path fill="#9a5b2c" stroke="#000" d="M6.500 3.500l9 4v24l-9-3z"/><circle cx="13" cy="18" r="1.200" fill="#fd0"/>',
  phone: '<path fill="#d8d4c4" stroke="#000" d="M4.500 17.500h23v10h-23z"/><path stroke="#444" d="M8 21.500h9M8 24.500h9"/><path fill="#e33" d="M21 20h3v2h-3z"/><path fill="#3c3" d="M21 24h3v2h-3z"/><path fill="#444" stroke="#000" d="M5 9c5-6 17-6 22 0l-1 5h-5l-1-4h-8l-1 4H6z"/>',
  find: '<path fill="#fff" stroke="#000" d="M4.500 4.500h15v20h-15z"/><path stroke="#2a4a9a" d="M7 8.500h9M7 11.500h9M7 14.500h5"/><circle cx="19" cy="17" r="6.500" fill="#cfeaff" stroke="#000"/><path stroke="#000" stroke-width="4" d="M23.500 21.500l5.500 6"/><path stroke="#c80" stroke-width="2" d="M24 22l5 5.500"/>',
  monitor: '<path fill="#d8d4c4" stroke="#000" d="M3.500 3.500h25v20h-25zM10.500 25.500h11v3h-11z"/><path fill="#6a4fa3" d="M6 6h20v15H6z"/><path fill="#ffe98a" d="M9 18l5-8 4 5 2-3 4 6z"/>',
  run: '<path fill="#fff" stroke="#000" d="M3.500 6.500h25v19h-25z"/><path fill="#1d3f8f" d="M4 7h24v4H4z"/><path fill="#2a2" d="M12 14l9 4.500-9 4.500z"/>',
  off: '<path fill="#d8d4c4" stroke="#000" d="M3.500 4.500h25v18h-25zM9.500 24.500h13v3h-13z"/><path fill="#123" d="M6 7h20v13H6z"/><path fill="#ffe98a" d="M18 8a5.500 5.500 0 105 8 5 5 0 01-5-8z"/>',
  drive: '<path fill="#d8d4c4" stroke="#000" d="M3.500 11.500h25v11h-25z"/><path stroke="#666" d="M6 15.500h15"/><path fill="#3c3" d="M24 18h3v2h-3z"/>',
  floppy: '<path fill="#2a4a9a" stroke="#000" d="M4.500 4.500h20l3 3v20h-23z"/><path fill="#ddd" d="M10 5h11v8H10z"/><path fill="#2a4a9a" d="M17 6h2.500v5H17z"/><path fill="#fff" d="M8 16h16v11H8z"/><path stroke="#c44" d="M10 19.500h12M10 22.500h8"/>',
  disc: '<circle cx="16" cy="16" r="12.500" fill="#e8eef4" stroke="#000"/><path fill="#ffd1e8" d="M16 16L26 9a12 12 0 012 7z"/><path fill="#c9f5d9" d="M16 16L6 23a12 12 0 01-2-7z"/><circle cx="16" cy="16" r="3.500" fill="#fff" stroke="#000"/>',
  oops: '<circle cx="16" cy="16" r="12.500" fill="#d22" stroke="#000"/><path stroke="#fff" stroke-width="4" d="M11 11l10 10M21 11L11 21"/>',
  note: '<circle cx="16" cy="16" r="12.500" fill="#fff" stroke="#000"/><path fill="#1d3f8f" d="M14 13h4v11h-4zM14 7h4v4h-4z"/>',
  sock: '<path fill="#e9e4ff" stroke="#000" d="M11.500 3.500h9v14l-6 9c-3 4-10 1-7-4l4-6z"/><path stroke="#c3a" stroke-width="2" d="M12 7h8M12 11h8"/><path fill="#fff" stroke="#000" d="M20.500 14.500l-3 1 2 1.500-2.500 1.500 2.500 1"/>',
} as const;
export type PictureName = keyof typeof P;

/** (The drawings above are all that ever comes in here.) */
export function drawing(name: PictureName): HTMLElement {
  const el = document.createElement('span');
  el.className = 'dt-pic';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 32 32" fill="none">${P[name]}</svg>`;
  return el;
}
