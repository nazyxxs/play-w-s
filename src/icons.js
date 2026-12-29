const PATHS = {
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', first: 'M18 5l-7 7 7 7M7 5v14', last: 'M6 5l7 7-7 7M17 5v14',
  flag: 'M6 21V4M6 5h11l-2.5 4L17 13H6', undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4', restart: 'M5 12a7 7 0 1 0 2.2-5.1M5 4v4h4',
  half: 'M12 4v16M12 4a8 8 0 0 0 0 16M12 4a8 8 0 0 1 0 16', close: 'M6 6l12 12M18 6L6 18', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  look: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', two: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 19c.5-3 2.500-4.500 5.500-4.500s5 1.500 5.500 4.500M15 14.500c3.500-.3 6 1.300 6.500 4.500',
  exit: 'M10 5H5v14h5M14 8l4 4-4 4M18 12H9',
};
const NS = 'http://www.w3.org/2000/svg';

function svg(box, d, cls) {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', box);
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('class', cls);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  el.append(path);
  return el;
}
export const icon = (name) => svg('0 0 24 24', PATHS[name], 'icon');
export const star = () => svg('0 0 24 24', 'M12 1l3.200 3.200h4.600v4.600L23 12l-3.200 3.200v4.600h-4.600L12 23l-3.200-3.200H4.200v-4.600L1 12l3.200-3.200V4.200h4.600z', 'star');
