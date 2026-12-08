/* Hand-rolled SVG line charts: smooth monotone lines, dots, labelled gridlines,
   a crosshair and a tooltip. Drawn at real pixel size so text never scales. */
const Charts = (() => {
  const NS = 'http://www.w3.org/2000/svg';

  function svg(tag, attrs = {}, text) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function niceStep(max, integer) {
    const raw = max / 4;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= raw);
    return integer ? Math.max(1, Math.ceil(step)) : step;
  }

  // Monotone cubic (Fritsch-Carlson): smooth, but never overshoots the data,
  // so a count can't dip below zero between two points.
  function smooth(p) {
    const n = p.length;
    if (n === 1) return `M${p[0][0]},${p[0][1]}`;
    const d = [];
    for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
    const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2]
      : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    let path = `M${p[0][0]},${p[0][1]}`;
    for (let i = 0; i < n - 1; i++) {
      const h = (p[i + 1][0] - p[i][0]) / 3;
      path += `C${p[i][0] + h},${p[i][1] + h * m[i]} ${p[i + 1][0] - h},${p[i + 1][1] - h * m[i + 1]} ${p[i + 1][0]},${p[i + 1][1]}`;
    }
    return path;
  }

  /* options:
     label      accessible name
     axis       x labels, one per point
     series     [{ name, cls, values }]; the first series is drawn on top
     marks      [{ series, index, text }] emphasised points with a direct label
     bands      [{ from, to, text }] hatched background columns (index range, inclusive)
     tooltip    i => [title, ...lines]
     integer    whole-number y ticks
     formatY    tick formatter
     minMax     smallest y maximum                                          */
  function line(box, o) {
    const width = Math.max(260, box.clientWidth);
    const left = 34, right = 14, top = 22, plot = o.height || 170, height = top + plot + 30;
    const n = o.axis.length;
    // Leave room above the highest point for a direct label.
    const max = Math.max(o.minMax || 0, ...o.series.flatMap(s => s.values)) * (o.marks?.length ? 1.2 : 1);
    const step = niceStep(max || 1, o.integer);
    const yMax = Math.max(step, Math.ceil(max / step - 1e-9) * step);
    const x = i => (n === 1 ? (left + width - right) / 2 : left + i * (width - left - right) / (n - 1));
    const y = v => top + plot - plot * v / yMax;
    const format = o.formatY || (v => String(Math.round(v * 100) / 100));
    const root = svg('svg', { width, height, role: 'img', 'aria-label': o.label });
    const pitch = n > 1 ? (width - left - right) / (n - 1) : width;
    if (o.bands?.length) {
      const id = `hatch${Math.random().toString(36).slice(2, 8)}`;
      const defs = svg('defs');
      const pattern = svg('pattern', { id, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(135)' });
      pattern.append(svg('rect', { class: 'hatch', width: 2, height: 6 }));
      defs.append(pattern);
      root.append(defs);
      for (const b of o.bands) {
        const x1 = Math.max(left, x(b.from) - pitch / 2), x2 = Math.min(width - right, x(b.to) + pitch / 2);
        root.append(svg('rect', { class: 'band', x: x1, y: top, width: x2 - x1, height: plot, fill: `url(#${id})` }));
        root.append(svg('text', { class: 'band-label', x: Math.min(width - right - 50, Math.max(left + 50, (x1 + x2) / 2)), y: top - 6 }, b.text));
      }
    }

    for (let v = 0; v <= yMax + step / 2; v += step) {
      root.append(svg('line', { class: 'grid', x1: left, x2: width - right, y1: y(v), y2: y(v) }));
      root.append(svg('text', { class: 'tick', x: left - 8, y: y(v) + 4 }, format(v)));
    }
    // Keep x labels about 56px apart, always including the newest point.
    const every = Math.ceil(n / Math.max(1, Math.floor((width - left - right) / 56)));
    o.axis.forEach((label, i) => {
      if ((n - 1 - i) % every === 0) root.append(svg('text', { class: 'axis', x: x(i), y: top + plot + 22 }, label));
    });

    const cross = svg('line', { class: 'cross', y1: top, y2: top + plot, visibility: 'hidden' });
    root.append(cross);
    [...o.series].reverse().forEach(s => {
      const points = s.values.map((v, i) => [x(i), y(v)]);
      root.append(svg('path', { class: `line ${s.cls}`, d: smooth(points) }));
      if (pitch >= 9) for (const [px, py] of points) root.append(svg('circle', { class: `dot ${s.cls}`, cx: px, cy: py, r: 4.5 }));
    });
    for (const mark of o.marks || []) {
      const v = o.series[mark.series].values[mark.index];
      root.append(svg('circle', { class: 'dot hot', cx: x(mark.index), cy: y(v), r: 7 }));
      const tx = Math.min(width - right - 44, Math.max(left + 44, x(mark.index)));
      root.append(svg('text', { class: 'mark', x: tx, y: Math.max(14, y(v) - 13) }, mark.text));
    }

    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    const show = i => {
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      const [title, ...lines] = o.tooltip(i);
      tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: title }),
        ...lines.map(text => Object.assign(document.createElement('span'), { textContent: text })));
      tip.hidden = false;
      tip.style.left = `${Math.min(width - tip.offsetWidth - 4, Math.max(4, x(i) - tip.offsetWidth / 2))}px`;
    };
    const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
    o.axis.forEach((_, i) => {
      const hit = svg('rect', {
        class: 'hit', x: x(i) - pitch / 2, y: 0, width: pitch, height: top + plot + 30,
        tabindex: 0, role: 'img', 'aria-label': o.tooltip(i).join('. ')
      });
      for (const type of ['pointerenter', 'focus', 'click']) hit.addEventListener(type, () => show(i));
      hit.addEventListener('blur', hide);
      root.append(hit);
    });
    root.addEventListener('pointerleave', hide);

    const legend = document.createElement('ul');
    legend.className = 'legend';
    if (o.series.length > 1) {
      for (const s of o.series) {
        const item = document.createElement('li');
        item.className = s.cls;
        item.textContent = s.name;
        legend.append(item);
      }
    }
    box.replaceChildren(...(o.series.length > 1 ? [legend] : []), root, tip);
  }

  return { line, svg };
})();
