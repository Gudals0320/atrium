// 읽기 화면의 선 아이콘(ReadView.jsx, RunBlock.jsx)
export const PATHS = {
  read: 'M14 3H6v18h12V7zM14 3v4h4', edit: 'M4 20h4L19 9l-4-4L4 16z', run: 'M5 7l5 5-5 5M13 17h6', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  web: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', agent: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM5 20c0-4 3-6 7-6s7 2 7 6', other: 'M12 5v14M5 12h14', chev: 'M9 6l6 6-6 6',
  send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z', folder: 'M3 6h6l2 3h10v10H3z', branch: 'M6 9v6M18 9c0 5-12 2-12 6M6 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM18 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  board: 'M4 5h16v14H4zM4 9.5h16', check: 'M5 12.5l4.500 4.500L19 7.500', cross: 'M7 7l10 10M17 7L7 17',
  ask: 'M12 3l8 3v6c0 5-3.500 7.500-8 9-4.500-1.500-8-4-8-9V6zM9 12l2 2 4-4', edits: 'M4 20h4L19 9l-4-4L4 16z', auto: 'M13 3L5 14h6l-1 7 8-11h-6z', plan: 'M9 6h11M9 12h11M9 18h11M4 6h.5M4 12h.5M4 18h.5', limited: 'M6 11h12v9H6zM8.5 11V8a3.500 3.500 0 0 1 7 0v3', all: 'M12 4l9.500 16h-19zM12 10v4M12 17v.5',
};
export const Ic = ({ k }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[k]} /></svg>;
