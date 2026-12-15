      /** Crisp monochrome 14px SVG icons for stage & dock chrome. */
      function IconSvg({ name, size = 14, className = '' }) {
        const common = {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.9,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          className: className || undefined,
        };
        if (name === 'back') return h('svg', common, h('polyline', { points: '15 18 9 12 15 6' }));
        if (name === 'forward') return h('svg', common, h('polyline', { points: '9 18 15 12 9 6' }));
        if (name === 'refresh') return h('svg', common, h('path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }), h('polyline', { points: '21 3 21 9 15 9' }));
        if (name === 'restart') return h('svg', common, h('path', { d: 'M12 2v6' }), h('path', { d: 'M18.36 6.64A9 9 0 1 1 5.64 6.64' }));
        if (name === 'sleep') return h('svg', common, h('path', { d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' }));
        if (name === 'external') return h('svg', common, h('path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }), h('polyline', { points: '15 3 21 3 21 9' }), h('line', { x1: 10, y1: 14, x2: 21, y2: 3 }));
        if (name === 'settings' || name === 'sliders') return h('svg', common, h('line', { x1: 4, y1: 21, x2: 4, y2: 14 }), h('line', { x1: 4, y1: 10, x2: 4, y2: 3 }), h('line', { x1: 12, y1: 21, x2: 12, y2: 12 }), h('line', { x1: 12, y1: 8, x2: 12, y2: 3 }), h('line', { x1: 20, y1: 21, x2: 20, y2: 16 }), h('line', { x1: 20, y1: 12, x2: 20, y2: 3 }), h('line', { x1: 1, y1: 14, x2: 7, y2: 14 }), h('line', { x1: 9, y1: 8, x2: 15, y2: 8 }), h('line', { x1: 17, y1: 16, x2: 23, y2: 16 }));
        if (name === 'plus') return h('svg', common, h('line', { x1: 12, y1: 5, x2: 12, y2: 19 }), h('line', { x1: 5, y1: 12, x2: 19, y2: 12 }));
        if (name === 'terminal') return h('svg', common, h('polyline', { points: '4 17 10 11 4 5' }), h('line', { x1: 12, y1: 19, x2: 20, y2: 19 }));
        if (name === 'stop') return h('svg', common, h('rect', { x: 6, y: 6, width: 12, height: 12, rx: 2 }));
        if (name === 'clear') return h('svg', common, h('path', { d: 'M3 6h18' }), h('path', { d: 'M8 6V4h8v2' }), h('path', { d: 'M19 6l-1 14H6L5 6' }));
        if (name === 'spark') return h('svg', common, h('path', { d: 'M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.5l-1.9-5.4L5 10.2l5.1-1.9L12 3z' }));
        if (name === 'store') return h('svg', common, h('path', { d: 'M3 9l1.5-5h15L21 9' }), h('path', { d: 'M4 9v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9' }), h('path', { d: 'M9 20v-6h6v6' }));
        if (name === 'shield') return h('svg', common, h('path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }));
        if (name === 'printer') return h('svg', common, h('polyline', { points: '6 9 6 2 18 2 18 9' }), h('path', { d: 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2' }), h('rect', { x: 6, y: 14, width: 12, height: 8 }));
        if (name === 'command') return h('svg', common, h('path', { d: 'M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z' }));
        if (name === 'bolt') return h('svg', common, h('polygon', { points: '13 2 3 14 12 14 11 22 21 10 12 10 13 2' }));
        if (name === 'globe') return h('svg', common, h('circle', { cx: 12, cy: 12, r: 9 }), h('line', { x1: 3, y1: 12, x2: 21, y2: 12 }), h('path', { d: 'M12 3a14.5 14.5 0 0 1 0 18 14.5 14.5 0 0 1 0-18z' }));
        if (name === 'play') return h('svg', common, h('polygon', { points: '6 4 20 12 6 20 6 4' }));
        if (name === 'bell') return h('svg', common, h('path', { d: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9' }), h('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }));
        if (name === 'bellOff') return h('svg', common, h('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }), h('path', { d: 'M18.63 13A17.89 17.89 0 0 1 18 8' }), h('path', { d: 'M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14' }), h('path', { d: 'M18 8a6 6 0 0 0-9.33-5' }), h('line', { x1: 1, y1: 1, x2: 23, y2: 23 }));
        if (name === 'x') return h('svg', common, h('line', { x1: 18, y1: 6, x2: 6, y2: 18 }), h('line', { x1: 6, y1: 6, x2: 18, y2: 18 }));
        if (name === 'check') return h('svg', common, h('polyline', { points: '20 6 9 17 4 12' }));
        if (name === 'home') return h('svg', common, h('path', { d: 'M3 10.5L12 3l9 7.5' }), h('path', { d: 'M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5' }));
        return null;
      }
