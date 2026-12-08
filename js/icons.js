/* Original line icons on a 24px grid. Icons.el(name) returns a decorative <svg>. */
const Icons = (() => {
  const PATHS = {
    alert: 'M12 3 2 21h20L12 3zM12 10v5M12 18h.01',
    siren: 'M6 17v-5a6 6 0 0 1 12 0v5M4 17h16v3H4zM12 2v2M4.2 5.2l1.4 1.4M19.8 5.2l-1.4 1.4M10 12a2 2 0 0 1 2-2',
    flame: 'M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 1.6 1 2.6 2 3 0-3 .5-5.5.5-8z',
    trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M9.5 17h5',
    calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
    grid: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01',
    moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
    moonstar: 'M18 15.5A7 7 0 1 1 8.5 6a5.5 5.5 0 0 0 9.5 9.5zM17 3l.8 1.7 1.7.8-1.7.8L17 8l-.8-1.7-1.7-.8 1.7-.8z',
    stopwatch: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M10 2h4M12 2v3M18.5 6.5 20 5',
    thermometer: 'M10 13.5V5a2 2 0 0 1 4 0v8.5a4 4 0 1 1-4 0zM12 9v7',
    snowflake: 'M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 3.5l3 2 3-2M9 20.5l3-2 3 2M3.6 10.5l3.1-.6-.6-3M20.4 13.5l-3.1.6.6 3M3.6 13.5l3.1.6-.6 3M20.4 10.5l-3.1-.6.6-3',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5h4',
    film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4',
    tophat: 'M8 4h8v11H8zM3 15h18v3H3zM8 11h8',
    popcorn: 'M6 9l2 12h8l2-12zM10 9l.5 12M14 9l-.5 12M6 9a2 2 0 0 1 1-3.5A2.5 2.5 0 0 1 11.5 4 2.5 2.5 0 0 1 16 5.5 2 2 0 0 1 18 9',
    leaf: 'M5 19C5 10 10 5 20 4c-1 10-6 15-15 15zM5 19l8-8',
    sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
    book: 'M4 19V5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h14v-4M8 7h8',
    clipboard: 'M8 3h8v3H8zM6 4.5H5V21h14V4.5h-1M8.5 13l2.5 2.5 4.5-5',
    steam: 'M8 20c-2-2 2-4 0-6s2-4 0-6M12 20c-2-2 2-4 0-6s2-4 0-6M16 20c-2-2 2-4 0-6s2-4 0-6',
    toast: 'M5 11a4 4 0 0 1 2-7h10a4 4 0 0 1 2 7v9H5z',
    pan: 'M3 11h13v1a6.5 6.5 0 0 1-13 0zM16 11.5h5M7 7c0-1 1-1.5 1-2.5M11 7c0-1 1-1.5 1-2.5',
    cloud: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z',
    candle: 'M9 11h6v10H9zM12 11V9M12 3c1 1.5 1.5 2.5 0 4-1.5-1.5-1-2.5 0-4z',
    lever: 'M6 3h12v18H6zM10 8h4v6h-4zM12 14v3',
    bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
    drop: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
    cone: 'M10 3h4l5 16H5zM7.5 11h9M6 15h12M3 21h18',
    question: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h.01',
    check: 'M5 12l5 5 9-10',
    x: 'M6 6l12 12M18 6 6 18',
    lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
    arrow: 'M5 12h14M13 6l6 6-6 6',
    back: 'M19 12H5M11 6l-6 6 6 6',
    sigma: 'M18 4H6l6 8-6 8h12'
  };

  function el(name, className = '') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', `icon ${className}`.trim());
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', PATHS[name] || PATHS.question);
    svg.append(path);
    return svg;
  }

  // Swap every <i data-icon="name"></i> in static HTML for its icon.
  function hydrate(root = document) {
    for (const slot of root.querySelectorAll('i[data-icon]')) slot.replaceWith(el(slot.dataset.icon, slot.className));
  }

  return { el, hydrate, names: Object.keys(PATHS) };
})();
