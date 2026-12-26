/**
 * Vector icons and duotone asset illustrations for Heliograph.
 *
 * Every node is built via document.createElementNS with pure presentation
 * attributes and CSS classes, so nothing ever touches innerHTML, inline
 * styles, external URLs or <defs> id collisions.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgNode(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    el.setAttribute(key, String(value));
  }
  return el;
}

function appendSpecs(svg, specs) {
  for (const spec of specs ?? []) {
    if (typeof spec === 'string') {
      svg.appendChild(svgNode('path', { d: spec }));
    } else {
      const [tag, attrs] = spec;
      svg.appendChild(svgNode(tag, attrs));
    }
  }
}

/**
 * UI micro-icons on a 24x24 grid.
 * String entries inherit stroke/fill from the parent <svg>; tuple entries
 * [tag, attrs] allow crisp geometric shapes and subtle duotone fills.
 */
const ICONS = {
  'arrow-left': ['M19 12H5', 'M12 19l-7-7 7-7'],
  'arrow-right': ['M5 12h14', 'M12 5l7 7-7 7'],
  // Optical QR emit icon matching the Heliograph visual identity.
  send: [
    ['rect', { x: 3, y: 11, width: 10, height: 10, rx: 2, fill: 'currentColor', 'fill-opacity': 0.14, stroke: 'none' }],
    ['rect', { x: 3, y: 11, width: 4.5, height: 4.5, rx: 1 }],
    ['rect', { x: 3, y: 16.5, width: 4.5, height: 4.5, rx: 1 }],
    ['rect', { x: 8.5, y: 16.5, width: 4.5, height: 4.5, rx: 1 }],
    ['path', { d: 'M13.5 10.5L21 3' }],
    ['path', { d: 'M15 3h6v6' }],
  ],
  // Camera viewfinder framing QR corner dots + optical scan beam.
  scan: [
    ['path', { d: 'M3 8V6a3 3 0 0 1 3-3h2' }],
    ['path', { d: 'M16 3h2a3 3 0 0 1 3 3v2' }],
    ['path', { d: 'M21 16v2a3 3 0 0 1-3 3h-2' }],
    ['path', { d: 'M8 21H6a3 3 0 0 1-3-3v-2' }],
    ['rect', { x: 7, y: 7, width: 3.5, height: 3.5, rx: 0.8, fill: 'currentColor', 'fill-opacity': 0.25, stroke: 'none' }],
    ['rect', { x: 13.5, y: 7, width: 3.5, height: 3.5, rx: 0.8, fill: 'currentColor', 'fill-opacity': 0.25, stroke: 'none' }],
    ['rect', { x: 7, y: 13.5, width: 3.5, height: 3.5, rx: 0.8, fill: 'currentColor', 'fill-opacity': 0.25, stroke: 'none' }],
    ['rect', { x: 13.5, y: 13.5, width: 3.5, height: 3.5, rx: 0.8, fill: 'currentColor', 'fill-opacity': 0.16, stroke: 'none' }],
    ['line', { x1: 5.5, y1: 12, x2: 18.5, y2: 12 }],
  ],
  type: [
    ['rect', { x: 4, y: 4, width: 16, height: 4, rx: 1, fill: 'currentColor', 'fill-opacity': 0.12, stroke: 'none' }],
    'M5 7V4.5a.5.5 0 0 1 .5-.5h13a.5.5 0 0 1 .5.5V7',
    'M12 4v16',
    'M8.5 20h7',
  ],
  file: [
    ['path', { d: 'M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z', fill: 'currentColor', 'fill-opacity': 0.08, stroke: 'none' }],
    'M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z',
    'M14 2.5V8h5.5',
    'M8.5 13h7',
    'M8.5 16.5h4.5',
  ],
  shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
  'shield-check': [
    ['path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z', fill: 'currentColor', 'fill-opacity': 0.1, stroke: 'none' }],
    'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    'M9 12l2 2 4-4',
  ],
  eye: [
    'M1.5 12s3.8-7.5 10.5-7.5S22.5 12 22.5 12s-3.8 7.5-10.5 7.5S1.5 12 1.5 12z',
    ['circle', { cx: 12, cy: 12, r: 3 }],
  ],
  'eye-off': [
    'M17.94 17.94A10.07 10.07 0 0 1 12 19.5c-6.7 0-10.5-7.5-10.5-7.5a18.45 18.45 0 0 1 4.6-5.6',
    'M9.9 4.74A9.12 9.12 0 0 1 12 4.5c6.7 0 10.5 7.5 10.5 7.5a18.5 18.5 0 0 1-2.16 3.19',
    'M14.12 14.12a3 3 0 1 1-4.24-4.24',
    'M2.5 2.5l19 19',
  ],
  copy: [
    ['rect', { x: 9, y: 9, width: 11, height: 11, rx: 2, fill: 'currentColor', 'fill-opacity': 0.1, stroke: 'none' }],
    ['rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }],
    'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  ],
  download: ['M12 3.5v11.5', 'M7.5 10.5L12 15l4.5-4.5', 'M4.5 20h15'],
  trash: [
    'M3.5 6.5h17',
    'M8.5 6.5v-2a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v2',
    'M18.5 6.5l-1 13a2 2 0 0 1-2 1.8h-7a2 2 0 0 1-2-1.8l-1-13',
    'M10 11v5.5',
    'M14 11v5.5',
  ],
  relay: [
    'M4 7.5h14',
    'M14.5 4l3.5 3.5-3.5 3.5',
    'M20 16.5H6',
    'M9.5 13L6 16.5 9.5 20',
  ],
  settings: [
    'M4 20.5v-6.5',
    'M4 9.5v-6',
    'M12 20.5v-9',
    'M12 7v-3.5',
    'M20 20.5v-4.5',
    'M20 11.5v-8',
    ['circle', { cx: 4, cy: 11.75, r: 2.25 }],
    ['circle', { cx: 12, cy: 9.25, r: 2.25 }],
    ['circle', { cx: 20, cy: 13.75, r: 2.25 }],
  ],
  close: ['M18 6L6 18', 'M6 6l12 12'],
  check: ['M20 6L9 17l-5-5'],
  alert: [
    ['path', { d: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z', fill: 'currentColor', 'fill-opacity': 0.12, stroke: 'none' }],
    'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z',
    'M12 9v4',
    ['circle', { cx: 12, cy: 16.8, r: 0.9, fill: 'currentColor', stroke: 'none' }],
  ],
  refresh: ['M22 4.5v5.5h-5.5', 'M2 19.5V14h5.5', 'M3.9 9.2a8.6 8.6 0 0 1 14.3-3.2L22 10', 'M2 14l3.8 4a8.6 8.6 0 0 0 14.3-3.2'],
  pause: [
    ['rect', { x: 6, y: 4.5, width: 4, height: 15, rx: 1, fill: 'currentColor', 'fill-opacity': 0.16 }],
    ['rect', { x: 14, y: 4.5, width: 4, height: 15, rx: 1, fill: 'currentColor', 'fill-opacity': 0.16 }],
  ],
  play: [['path', { d: 'M6 4l13 8-13 8V4z', fill: 'currentColor', 'fill-opacity': 0.16 }]],
  stop: [['rect', { x: 5.5, y: 5.5, width: 13, height: 13, rx: 2, fill: 'currentColor', 'fill-opacity': 0.16 }]],
  expand: ['M15 3.5h5.5V9', 'M9 20.5H3.5V15', 'M20.5 3.5L14 10', 'M3.5 20.5L10 14'],
  image: [
    ['rect', { x: 3, y: 3.5, width: 18, height: 17, rx: 2.5, fill: 'currentColor', 'fill-opacity': 0.08, stroke: 'none' }],
    ['rect', { x: 3, y: 3.5, width: 18, height: 17, rx: 2.5 }],
    ['circle', { cx: 8.5, cy: 9.2, r: 1.75 }],
    'M21 15.5l-4.8-4.8a1 1 0 0 0-1.4 0L5.5 20.5',
  ],
  inbox: [
    ['path', { d: 'M21 12.5h-5.3l-1.8 2.8h-3.8l-1.8-2.8H3v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z', fill: 'currentColor', 'fill-opacity': 0.12, stroke: 'none' }],
    'M21 12.5h-5.3l-1.8 2.8h-3.8l-1.8-2.8H3',
    'M5.4 5.3L3 12.5v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5l-2.4-7.2A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.9 1.3z',
  ],
  key: [
    ['circle', { cx: 7.5, cy: 15.5, r: 4.5, fill: 'currentColor', 'fill-opacity': 0.12 }],
    'M10.8 12.2L20.5 3.5',
    'M16.8 6.8l2.5 2.5',
    'M14 9.5l2 2',
  ],
  lock: [
    ['rect', { x: 4.5, y: 10.5, width: 15, height: 10, rx: 2.5, fill: 'currentColor', 'fill-opacity': 0.12, stroke: 'none' }],
    ['rect', { x: 4.5, y: 10.5, width: 15, height: 10, rx: 2.5 }],
    'M8 10.5V7.5a4 4 0 0 1 8 0v3',
    ['circle', { cx: 12, cy: 15.5, r: 1.2, fill: 'currentColor', stroke: 'none' }],
  ],
  'chevron-down': ['M6 9l6 6 6-6'],
  info: [
    ['circle', { cx: 12, cy: 12, r: 9.5, fill: 'currentColor', 'fill-opacity': 0.1, stroke: 'none' }],
    ['circle', { cx: 12, cy: 12, r: 9.5 }],
    'M12 16v-4.2',
    ['circle', { cx: 12, cy: 8.2, r: 0.9, fill: 'currentColor', stroke: 'none' }],
  ],
  clock: [['circle', { cx: 12, cy: 12, r: 9.5 }], 'M12 6.5V12l3.8 2.2'],
  eraser: [
    ['path', { d: 'M18.8 19.5H7.2L3.6 16a1.4 1.4 0 0 1 0-2l8.9-8.9a2.4 2.4 0 0 1 3.4 0l4.3 4.3a2.4 2.4 0 0 1 0 3.4L13.5 19.5', fill: 'currentColor', 'fill-opacity': 0.08, stroke: 'none' }],
    'M19.5 19.5H7.2L3.6 16a1.4 1.4 0 0 1 0-2l8.9-8.9a2.4 2.4 0 0 1 3.4 0l4.3 4.3a2.4 2.4 0 0 1 0 3.4L13.5 19.5',
    'M8.5 10.5l5.5 5.5',
  ],
  camera: [
    'M22.5 18.5a2 2 0 0 1-2 2h-17a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2h3.5l2-2.5h6l2 2.5h3.5a2 2 0 0 1 2 2z',
    ['circle', { cx: 12, cy: 13.5, r: 4 }],
  ],
  hash: [
    'M4.5 9h15',
    'M4.5 15h15',
    'M10 3.5L8 20.5',
    'M16 3.5l-2 17',
  ],
  zap: [
    ['path', { d: 'M13.2 2.5L4 13.5h7.2l-.9 8 9.7-11h-7.3z', fill: 'currentColor', 'fill-opacity': 0.14 }],
  ],
  layers: ['M12 2.5L2.5 7.5 12 12.5l9.5-5-9.5-5z', 'M2.5 17l9.5 5 9.5-5', 'M2.5 12.2L12 17.2l9.5-5'],
};

/**
 * Handcrafted duotone asset illustrations on a 48x48 grid.
 * Colours come strictly from semantic CSS classes (.a-soft, .a-fill, .a-stroke,
 * .a-gold, .a-gold-soft, .a-gold-stroke, .a-ink) defined in app.css so every
 * asset adapts seamlessly to both light and dark themes.
 */
const ASSETS = {
  // Home · Send card: QR matrix emitting an optical heliograph signal beam.
  'send-qr': [
    ['rect', { x: 6, y: 12, width: 28, height: 28, rx: 6, class: 'a-soft' }],
    ['rect', { x: 6, y: 12, width: 28, height: 28, rx: 6, class: 'a-stroke', 'stroke-width': 2.2 }],
    // 3 finder frames
    ['rect', { x: 11, y: 17, width: 8.5, height: 8.5, rx: 2, class: 'a-stroke', 'stroke-width': 2 }],
    ['rect', { x: 13.7, y: 19.7, width: 3.1, height: 3.1, rx: 0.7, class: 'a-fill' }],
    ['rect', { x: 11, y: 28.5, width: 8.5, height: 8.5, rx: 2, class: 'a-stroke', 'stroke-width': 2 }],
    ['rect', { x: 13.7, y: 31.2, width: 3.1, height: 3.1, rx: 0.7, class: 'a-fill' }],
    ['rect', { x: 22.5, y: 28.5, width: 4, height: 4, rx: 1, class: 'a-fill', 'fill-opacity': 0.8 }],
    ['rect', { x: 27, y: 33, width: 3.5, height: 3.5, rx: 1, class: 'a-fill', 'fill-opacity': 0.55 }],
    ['rect', { x: 22.5, y: 17, width: 3.5, height: 3.5, rx: 1, class: 'a-fill', 'fill-opacity': 0.5 }],
    // Optical beam halo & upward-right arrow
    ['circle', { cx: 35, cy: 13, r: 9.5, class: 'a-gold-soft' }],
    ['path', { d: 'M24 24L39.5 8.5', class: 'a-gold-stroke', 'stroke-width': 2.6, 'stroke-linecap': 'round' }],
    ['path', { d: 'M30.5 8.5h9v9', class: 'a-gold-stroke', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
    // Small glint spark
    ['path', { d: 'M41.5 22 Q42.1 24.4 44.5 25 Q42.1 25.6 41.5 28 Q40.9 25.6 38.5 25 Q40.9 24.4 41.5 22 Z', class: 'a-gold' }],
  ],

  // Home · Receive card: camera viewfinder framing a QR matrix with warm scan beam.
  'receive-qr': [
    ['rect', { x: 10, y: 10, width: 28, height: 28, rx: 5, class: 'a-soft' }],
    // Corner viewfinder brackets
    ['path', { d: 'M6 15V9.5A3.5 3.5 0 0 1 9.5 6H15', class: 'a-stroke', 'stroke-width': 2.6, 'stroke-linecap': 'round' }],
    ['path', { d: 'M33 6h5.5A3.5 3.5 0 0 1 42 9.5V15', class: 'a-stroke', 'stroke-width': 2.6, 'stroke-linecap': 'round' }],
    ['path', { d: 'M42 33v5.5a3.5 3.5 0 0 1-3.5 3.5H33', class: 'a-stroke', 'stroke-width': 2.6, 'stroke-linecap': 'round' }],
    ['path', { d: 'M15 42H9.5A3.5 3.5 0 0 1 6 38.5V33', class: 'a-stroke', 'stroke-width': 2.6, 'stroke-linecap': 'round' }],
    // Inner QR modules
    ['rect', { x: 13.5, y: 13.5, width: 8, height: 8, rx: 1.8, class: 'a-stroke', 'stroke-width': 1.9 }],
    ['rect', { x: 16, y: 16, width: 3, height: 3, rx: 0.7, class: 'a-fill' }],
    ['rect', { x: 26.5, y: 13.5, width: 8, height: 8, rx: 1.8, class: 'a-stroke', 'stroke-width': 1.9 }],
    ['rect', { x: 29, y: 16, width: 3, height: 3, rx: 0.7, class: 'a-fill' }],
    ['rect', { x: 13.5, y: 26.5, width: 8, height: 8, rx: 1.8, class: 'a-stroke', 'stroke-width': 1.9 }],
    ['rect', { x: 16, y: 29, width: 3, height: 3, rx: 0.7, class: 'a-fill' }],
    ['rect', { x: 26.5, y: 27, width: 3.6, height: 3.6, rx: 0.8, class: 'a-fill', 'fill-opacity': 0.85 }],
    ['rect', { x: 31.4, y: 31, width: 3.4, height: 3.4, rx: 0.8, class: 'a-fill', 'fill-opacity': 0.6 }],
    // Luminous warm-gold optical scan beam
    ['rect', { x: 4, y: 21, width: 40, height: 6, rx: 3, class: 'a-gold-soft' }],
    ['line', { x1: 4.5, y1: 24, x2: 43.5, y2: 24, class: 'a-gold-stroke', 'stroke-width': 2.5, 'stroke-linecap': 'round' }],
    ['circle', { cx: 24, cy: 24, r: 2.3, class: 'a-gold' }],
  ],

  // Home · Assurance 1: optional passphrase encryption (shield + padlock + golden keyhole).
  'assure-encrypt': [
    ['path', { d: 'M24 5l15 5.4v11.8c0 10-6.5 17.5-15 20.8-8.5-3.3-15-10.8-15-20.8V10.4L24 5z', class: 'a-soft' }],
    ['path', { d: 'M24 5l15 5.4v11.8c0 10-6.5 17.5-15 20.8-8.5-3.3-15-10.8-15-20.8V10.4L24 5z', class: 'a-stroke', 'stroke-width': 2.2, 'stroke-linejoin': 'round' }],
    // Subtle QR corner pips inside shield
    ['rect', { x: 14, y: 14.5, width: 2.8, height: 2.8, rx: 0.6, class: 'a-fill', 'fill-opacity': 0.35 }],
    ['rect', { x: 31.2, y: 14.5, width: 2.8, height: 2.8, rx: 0.6, class: 'a-fill', 'fill-opacity': 0.35 }],
    // Padlock body & shackle with warm gold lock plate
    ['path', { d: 'M18.8 22.5v-3.2a5.2 5.2 0 0 1 10.4 0v3.2', class: 'a-stroke', 'stroke-width': 2.2, 'stroke-linecap': 'round' }],
    ['rect', { x: 16, y: 22.2, width: 16, height: 12.2, rx: 3, class: 'a-gold-soft' }],
    ['rect', { x: 16, y: 22.2, width: 16, height: 12.2, rx: 3, class: 'a-gold-stroke', 'stroke-width': 2.1 }],
    // Golden keyhole glint
    ['circle', { cx: 24, cy: 27.6, r: 2.3, class: 'a-gold' }],
    ['line', { x1: 24, y1: 29.2, x2: 24, y2: 31.8, class: 'a-gold-stroke', 'stroke-width': 2.2, 'stroke-linecap': 'round' }],
  ],

  // Home · Assurance 2: memory-only / ephemeral (volatile RAM chip + dissolving spark).
  'assure-memory': [
    // Pins
    ['path', { d: 'M17.5 6.5v4.5M24 6.5v4.5M30.5 6.5v4.5M17.5 37v4.5M24 37v4.5M30.5 37v4.5M6.5 17.5H11M6.5 24H11M6.5 30.5H11M37 17.5h4.5M37 24h4.5M37 30.5h4.5', class: 'a-stroke', 'stroke-width': 2.1, 'stroke-linecap': 'round', 'stroke-opacity': 0.72 }],
    // Chip body
    ['rect', { x: 11, y: 11, width: 26, height: 26, rx: 5, class: 'a-soft' }],
    ['rect', { x: 11, y: 11, width: 26, height: 26, rx: 5, class: 'a-stroke', 'stroke-width': 2.2 }],
    // Inner volatile die
    ['rect', { x: 17, y: 17, width: 14, height: 14, rx: 3, class: 'a-fill', 'fill-opacity': 0.14 }],
    ['rect', { x: 17, y: 17, width: 14, height: 14, rx: 3, class: 'a-stroke', 'stroke-width': 1.7, 'stroke-dasharray': '3.5 2.5' }],
    // Golden ephemeral pulse / 4-point spark
    ['circle', { cx: 24, cy: 24, r: 5.5, class: 'a-gold-soft' }],
    ['path', { d: 'M24 19 Q24.8 23.2 29 24 Q24.8 24.8 24 29 Q23.2 24.8 19 24 Q23.2 23.2 24 19 Z', class: 'a-gold' }],
  ],

  // Home · Assurance 3: human checksum verification (paired screens + checkmark seal).
  'assure-verify': [
    // Left screen / card (sender)
    ['rect', { x: 5.5, y: 10.5, width: 20, height: 23, rx: 4, class: 'a-soft' }],
    ['rect', { x: 5.5, y: 10.5, width: 20, height: 23, rx: 4, class: 'a-stroke', 'stroke-width': 2.1 }],
    ['rect', { x: 9.5, y: 15, width: 5, height: 5, rx: 1, class: 'a-fill', 'fill-opacity': 0.85 }],
    ['rect', { x: 16.5, y: 15, width: 5, height: 5, rx: 1, class: 'a-fill', 'fill-opacity': 0.35 }],
    ['line', { x1: 9.5, y1: 24.5, x2: 21.5, y2: 24.5, class: 'a-stroke', 'stroke-width': 2, 'stroke-linecap': 'round' }],
    ['line', { x1: 9.5, y1: 28.5, x2: 17.5, y2: 28.5, class: 'a-stroke', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-opacity': 0.55 }],
    // Right screen / card (receiver)
    ['rect', { x: 22.5, y: 14.5, width: 20, height: 23, rx: 4, class: 'a-ink' }],
    ['rect', { x: 22.5, y: 14.5, width: 20, height: 23, rx: 4, class: 'a-soft' }],
    ['rect', { x: 22.5, y: 14.5, width: 20, height: 23, rx: 4, class: 'a-stroke', 'stroke-width': 2.1 }],
    ['line', { x1: 26.5, y1: 21, x2: 38.5, y2: 21, class: 'a-stroke', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-opacity': 0.65 }],
    ['line', { x1: 26.5, y1: 25.5, x2: 35, y2: 25.5, class: 'a-stroke', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-opacity': 0.4 }],
    // Verification seal badge
    ['circle', { cx: 36, cy: 35, r: 8.5, class: 'a-ink' }],
    ['circle', { cx: 36, cy: 35, r: 7.5, class: 'a-gold-soft' }],
    ['circle', { cx: 36, cy: 35, r: 7.5, class: 'a-gold-stroke', 'stroke-width': 2.1 }],
    ['path', { d: 'M32.5 35.1l2.4 2.4 4.8-4.9', class: 'a-gold-stroke', 'stroke-width': 2.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
  ],

  // Send · File dropzone illustration: folded doc in QR corner guides + drop-in arrow.
  'dropzone-file': [
    // Subtle corner guides
    ['path', { d: 'M6 12V8.5A2.5 2.5 0 0 1 8.5 6H12', class: 'a-stroke', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-opacity': 0.55 }],
    ['path', { d: 'M36 6h3.5A2.5 2.5 0 0 1 42 8.5V12', class: 'a-stroke', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-opacity': 0.55 }],
    ['path', { d: 'M42 36v3.5a2.5 2.5 0 0 1-2.5 2.5H36', class: 'a-stroke', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-opacity': 0.55 }],
    ['path', { d: 'M12 42H8.5A2.5 2.5 0 0 1 6 39.5V36', class: 'a-stroke', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-opacity': 0.55 }],
    // Folded document
    ['path', { d: 'M15 9.5h12.5L34.5 16.5v20a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3v-24a3 3 0 0 1 3-3z', class: 'a-soft' }],
    ['path', { d: 'M15 9.5h12.5L34.5 16.5v20a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3v-24a3 3 0 0 1 3-3z', class: 'a-stroke', 'stroke-width': 2.1, 'stroke-linejoin': 'round' }],
    ['path', { d: 'M27.5 9.5v7h7', class: 'a-stroke', 'stroke-width': 2, 'stroke-linejoin': 'round' }],
    // Subtle content lines
    ['line', { x1: 16.5, y1: 18, x2: 23, y2: 18, class: 'a-stroke', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-opacity': 0.45 }],
    // Upload/drop-in arrow with golden accent
    ['circle', { cx: 23.5, cy: 29, r: 7.2, class: 'a-gold-soft' }],
    ['path', { d: 'M23.5 33.5v-8.5', class: 'a-gold-stroke', 'stroke-width': 2.4, 'stroke-linecap': 'round' }],
    ['path', { d: 'M19.8 28.5l3.7-3.8 3.7 3.8', class: 'a-gold-stroke', 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
    // Tiny QR glint pip
    ['rect', { x: 35.5, y: 11, width: 3, height: 3, rx: 0.7, class: 'a-gold' }],
  ],

  // Staging Drawer · Empty state: optical dock tray with hovering dashed QR frame.
  'empty-staging': [
    // Hovering dashed QR frame
    ['rect', { x: 15, y: 7, width: 18, height: 18, rx: 4, class: 'a-soft' }],
    ['rect', { x: 15, y: 7, width: 18, height: 18, rx: 4, class: 'a-stroke', 'stroke-width': 2, 'stroke-dasharray': '3.5 3', 'stroke-opacity': 0.75 }],
    ['rect', { x: 19, y: 11, width: 3.5, height: 3.5, rx: 0.8, class: 'a-fill', 'fill-opacity': 0.5 }],
    ['rect', { x: 25.5, y: 11, width: 3.5, height: 3.5, rx: 0.8, class: 'a-fill', 'fill-opacity': 0.3 }],
    ['rect', { x: 19, y: 17.5, width: 3.5, height: 3.5, rx: 0.8, class: 'a-fill', 'fill-opacity': 0.3 }],
    // Sun glint on top-right of hovering frame
    ['path', { d: 'M36 5 Q36.6 7.4 39 8 Q36.6 8.6 36 11 Q35.4 8.6 33 8 Q35.4 7.4 36 5 Z', class: 'a-gold' }],
    // Optical dock tray
    ['path', { d: 'M8 29h8.8l2.4 3.8h9.6l2.4-3.8H40v8a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4v-8z', class: 'a-soft' }],
    ['path', { d: 'M8 29l4.2-7.5a2 2 0 0 1 1.7-1H15M40 29l-4.2-7.5a2 2 0 0 0-1.7-1H33', class: 'a-stroke', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-opacity': 0.55 }],
    ['path', { d: 'M8 29h8.8l2.4 3.8h9.6l2.4-3.8H40v8a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4v-8z', class: 'a-stroke', 'stroke-width': 2.2, 'stroke-linejoin': 'round' }],
  ],

  // Item card · File badge (tuned to look sharp at 22px–28px).
  'item-file': [
    ['path', { d: 'M12 6h16l10 10v23a3.5 3.5 0 0 1-3.5 3.5h-22.5A3.5 3.5 0 0 1 8.5 39V9.5A3.5 3.5 0 0 1 12 6z', class: 'a-soft' }],
    ['path', { d: 'M12 6h16l10 10v23a3.5 3.5 0 0 1-3.5 3.5h-22.5A3.5 3.5 0 0 1 8.5 39V9.5A3.5 3.5 0 0 1 12 6z', class: 'a-stroke', 'stroke-width': 2.8, 'stroke-linejoin': 'round' }],
    ['path', { d: 'M28 6v10h10', class: 'a-stroke', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }],
    ['line', { x1: 15.5, y1: 23, x2: 31.5, y2: 23, class: 'a-stroke', 'stroke-width': 2.6, 'stroke-linecap': 'round' }],
    ['line', { x1: 15.5, y1: 30, x2: 25.5, y2: 30, class: 'a-stroke', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-opacity': 0.6 }],
    ['rect', { x: 28, y: 29, width: 5, height: 5, rx: 1.2, class: 'a-gold' }],
  ],

  // Item card · Text message badge (tuned to look sharp at 22px–28px).
  'item-text': [
    ['path', { d: 'M13 8h22a6 6 0 0 1 6 6v15a6 6 0 0 1-6 6H20l-7.5 6.5V35H13a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z', class: 'a-soft' }],
    ['path', { d: 'M13 8h22a6 6 0 0 1 6 6v15a6 6 0 0 1-6 6H20l-7.5 6.5V35H13a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z', class: 'a-stroke', 'stroke-width': 2.8, 'stroke-linejoin': 'round' }],
    ['line', { x1: 15, y1: 17.5, x2: 33, y2: 17.5, class: 'a-stroke', 'stroke-width': 2.8, 'stroke-linecap': 'round' }],
    ['line', { x1: 15, y1: 25, x2: 26, y2: 25, class: 'a-stroke', 'stroke-width': 2.8, 'stroke-linecap': 'round', 'stroke-opacity': 0.65 }],
    ['rect', { x: 29.5, y: 22.8, width: 4.5, height: 4.5, rx: 1.1, class: 'a-gold' }],
  ],
};

export function icon(name, size = 20) {
  const svg = svgNode('svg', {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  appendSpecs(svg, ICONS[name]);
  return svg;
}

export function assetIcon(name, size = 48) {
  const svg = svgNode('svg', {
    viewBox: '0 0 48 48',
    width: size,
    height: size,
    fill: 'none',
    class: 'asset-icon',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  appendSpecs(svg, ASSETS[name]);
  return svg;
}
