import * as THREE from 'three';
import { createRng } from './math';

export interface ProceduralTextureSet {
  walnutMap: THREE.CanvasTexture;
  walnutBump: THREE.CanvasTexture;
  strataMap: THREE.CanvasTexture;
  strataBump: THREE.CanvasTexture;
  mossMap: THREE.CanvasTexture;
  mossBump: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkBump: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  tableMap: THREE.CanvasTexture;
  tableBump: THREE.CanvasTexture;
  brassBump: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  condensationMap: THREE.CanvasTexture;
  mistMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create 2D canvas context');
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  clampToEdge = false
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = clampToEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clampToEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildWalnutTextures(aniso: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const w = 512;
  const h = 256;
  const [cCol, ctxC] = makeCanvas(w, h);
  const [cBmp, ctxB] = makeCanvas(w, h);
  const rng = createRng(1042);

  ctxC.fillStyle = '#3d2618';
  ctxC.fillRect(0, 0, w, h);
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, w, h);

  // Horizontal turned walnut grain bands
  for (let y = 0; y < h; y++) {
    const wave = Math.sin((y / h) * Math.PI * 18) * 0.45 + Math.sin((y / h) * Math.PI * 43 + 1.1) * 0.25;
    const fine = (rng() - 0.5) * 0.14;
    const t = Math.max(0, Math.min(1, 0.5 + wave * 0.35 + fine));
    const r = Math.round(44 + t * 44);
    const g = Math.round(26 + t * 28);
    const b = Math.round(16 + t * 17);
    ctxC.fillStyle = `rgb(${r},${g},${b})`;
    ctxC.fillRect(0, y, w, 1);

    const bv = Math.round(96 + t * 64);
    ctxB.fillStyle = `rgb(${bv},${bv},${bv})`;
    ctxB.fillRect(0, y, w, 1);
  }

  // Subtle wavy cathedral ribbons
  for (let i = 0; i < 42; i++) {
    const baseY = rng() * h;
    const amp = 2 + rng() * 7;
    const freq = (1 + Math.floor(rng() * 2)) * Math.PI * 2;
    const phase = rng() * Math.PI * 2;
    const dark = rng() > 0.35;
    ctxC.strokeStyle = dark ? 'rgba(24, 13, 7, 0.28)' : 'rgba(112, 74, 46, 0.20)';
    ctxC.lineWidth = 0.8 + rng() * 2.2;
    ctxC.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const yy = baseY + Math.sin((x / w) * freq + phase) * amp;
      if (x === 0) ctxC.moveTo(x, yy);
      else ctxC.lineTo(x, yy);
    }
    ctxC.stroke();
  }

  // Fine wood vessel pores
  for (let i = 0; i < 900; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const len = 4 + rng() * 18;
    ctxC.fillStyle = 'rgba(18, 10, 5, 0.26)';
    ctxC.fillRect(x, y, len, 1);
    ctxB.fillStyle = 'rgba(42, 42, 42, 0.45)';
    ctxB.fillRect(x, y, len, 1);
  }

  return [
    finalizeTexture(cCol, true, aniso, 2, 1),
    finalizeTexture(cBmp, false, aniso, 2, 1),
  ];
}

function buildStrataTextures(aniso: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const w = 1024;
  const h = 384;
  const [cCol, ctxC] = makeCanvas(w, h);
  const [cBmp, ctxB] = makeCanvas(w, h);
  const rng = createRng(7331);

  const seamOffset = (u: number, p1: number, p2: number, amp: number) =>
    (Math.sin(u * Math.PI * 4 + p1) * 0.55 +
      Math.sin(u * Math.PI * 10 + p2) * 0.3 +
      Math.cos(u * Math.PI * 18 + p1 * 1.7) * 0.15) *
    amp;

  // Base dark espresso peat loam
  ctxC.fillStyle = '#2b2017';
  ctxC.fillRect(0, 0, w, h);
  ctxB.fillStyle = '#747474';
  ctxB.fillRect(0, 0, w, h);

  // Subtle green moss lip along the very top edge
  for (let x = 0; x < w; x += 2) {
    const u = x / w;
    const mossH = h * (0.095 + seamOffset(u, 0.4, 2.1, 0.028));
    const grad = ctxC.createLinearGradient(0, 0, 0, mossH);
    grad.addColorStop(0, '#4f6b36');
    grad.addColorStop(0.55, '#3b4f28');
    grad.addColorStop(1, 'rgba(43, 32, 23, 0)');
    ctxC.fillStyle = grad;
    ctxC.fillRect(x, 0, 2, mossH);
  }

  // Band 2: Golden-olive fibrous sphagnum moss divider (~38% down to ~48%)
  ctxC.beginPath();
  ctxB.beginPath();
  for (let x = 0; x <= w; x += 4) {
    const u = x / w;
    const y = h * (0.38 + seamOffset(u, 1.3, 0.7, 0.028));
    if (x === 0) {
      ctxC.moveTo(x, y);
      ctxB.moveTo(x, y);
    } else {
      ctxC.lineTo(x, y);
      ctxB.lineTo(x, y);
    }
  }
  for (let x = w; x >= 0; x -= 4) {
    const u = x / w;
    const y = h * (0.49 + seamOffset(u, 2.9, 1.9, 0.024));
    ctxC.lineTo(x, y);
    ctxB.lineTo(x, y);
  }
  ctxC.closePath();
  ctxB.closePath();
  ctxC.fillStyle = '#7e7b3f';
  ctxC.fill();
  ctxB.fillStyle = '#9c9c9c';
  ctxB.fill();

  // Band 3: Activated charcoal seam (~48% to ~61%)
  ctxC.beginPath();
  ctxB.beginPath();
  for (let x = 0; x <= w; x += 4) {
    const u = x / w;
    const y = h * (0.48 + seamOffset(u, 2.9, 1.9, 0.024));
    if (x === 0) {
      ctxC.moveTo(x, y);
      ctxB.moveTo(x, y);
    } else {
      ctxC.lineTo(x, y);
      ctxB.lineTo(x, y);
    }
  }
  for (let x = w; x >= 0; x -= 4) {
    const u = x / w;
    const y = h * (0.61 + seamOffset(u, 4.1, 0.3, 0.024));
    ctxC.lineTo(x, y);
    ctxB.lineTo(x, y);
  }
  ctxC.closePath();
  ctxB.closePath();
  ctxC.fillStyle = '#1b1f24';
  ctxC.fill();
  ctxB.fillStyle = '#484848';
  ctxB.fill();

  // Band 4: Dark recessed matrix beneath river drainage gravel (~60% to 100%)
  ctxC.beginPath();
  for (let x = 0; x <= w; x += 4) {
    const u = x / w;
    const y = h * (0.60 + seamOffset(u, 4.1, 0.3, 0.024));
    if (x === 0) ctxC.moveTo(x, y);
    else ctxC.lineTo(x, y);
  }
  ctxC.lineTo(w, h);
  ctxC.lineTo(0, h);
  ctxC.closePath();
  ctxC.fillStyle = '#252320';
  ctxC.fill();

  // Rich organic soil crumbs + faint perlite mineral flecks in upper loam band
  for (let i = 0; i < 4200; i++) {
    const x = rng() * w;
    const u = x / w;
    const maxY = h * (0.385 + seamOffset(u, 1.3, 0.7, 0.028));
    const y = h * 0.03 + rng() * (maxY - h * 0.03);
    const rad = 0.8 + rng() * 2.8;
    const pick = rng();
    if (pick > 0.962) {
      ctxC.fillStyle = 'rgba(222, 216, 202, 0.76)';
      ctxB.fillStyle = 'rgba(220, 220, 220, 0.7)';
    } else if (pick > 0.62) {
      ctxC.fillStyle = 'rgba(72, 52, 36, 0.58)';
      ctxB.fillStyle = 'rgba(155, 155, 155, 0.45)';
    } else {
      ctxC.fillStyle = 'rgba(24, 16, 11, 0.64)';
      ctxB.fillStyle = 'rgba(55, 55, 55, 0.55)';
    }
    ctxC.beginPath();
    ctxC.arc(x, y, rad, 0, Math.PI * 2);
    ctxC.fill();
    ctxB.beginPath();
    ctxB.arc(x, y, rad, 0, Math.PI * 2);
    ctxB.fill();
  }

  // Delicate pale botanical rootlets threading downward through loam
  ctxC.strokeStyle = 'rgba(196, 178, 140, 0.28)';
  for (let i = 0; i < 28; i++) {
    let rx = rng() * w;
    let ry = h * (0.04 + rng() * 0.1);
    ctxC.lineWidth = 0.7 + rng() * 0.8;
    ctxC.beginPath();
    ctxC.moveTo(rx, ry);
    const steps = 5 + Math.floor(rng() * 5);
    for (let s = 0; s < steps; s++) {
      rx += (rng() - 0.5) * 12;
      ry += 6 + rng() * 11;
      if (ry > h * 0.36) break;
      ctxC.lineTo(rx, ry);
    }
    ctxC.stroke();
  }

  // Fibrous crisscrossing sphagnum strands
  for (let i = 0; i < 1200; i++) {
    const x = rng() * w;
    const u = x / w;
    const topY = h * (0.375 + seamOffset(u, 1.3, 0.7, 0.028));
    const botY = h * (0.49 + seamOffset(u, 2.9, 1.9, 0.024));
    const y = topY + rng() * (botY - topY);
    const angle = (rng() - 0.5) * 0.85;
    const len = 6 + rng() * 16;
    ctxC.strokeStyle = rng() > 0.42 ? 'rgba(174, 166, 94, 0.62)' : 'rgba(84, 78, 38, 0.64)';
    ctxC.lineWidth = 1.2 + rng() * 1.5;
    ctxC.beginPath();
    ctxC.moveTo(x - Math.cos(angle) * len * 0.5, y - Math.sin(angle) * len * 0.5);
    ctxC.lineTo(x + Math.cos(angle) * len * 0.5, y + Math.sin(angle) * len * 0.5);
    ctxC.stroke();
    ctxB.strokeStyle = rng() > 0.5 ? 'rgba(205,205,205,0.45)' : 'rgba(85,85,85,0.45)';
    ctxB.beginPath();
    ctxB.moveTo(x - Math.cos(angle) * len * 0.5, y - Math.sin(angle) * len * 0.5);
    ctxB.lineTo(x + Math.cos(angle) * len * 0.5, y + Math.sin(angle) * len * 0.5);
    ctxB.stroke();
  }

  // Angular charcoal granules
  for (let i = 0; i < 1500; i++) {
    const x = rng() * w;
    const u = x / w;
    const topY = h * (0.475 + seamOffset(u, 2.9, 1.9, 0.024));
    const botY = h * (0.615 + seamOffset(u, 4.1, 0.3, 0.024));
    const y = topY + rng() * (botY - topY);
    const sx = 2.5 + rng() * 6.5;
    const sy = 2 + rng() * 4.5;
    const shade = Math.round(16 + rng() * 34);
    ctxC.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    ctxC.save();
    ctxC.translate(x, y);
    ctxC.rotate(rng() * Math.PI);
    ctxC.fillRect(-sx * 0.5, -sy * 0.5, sx, sy);
    ctxC.restore();

    const bShade = Math.round(60 + rng() * 140);
    ctxB.fillStyle = `rgb(${bShade},${bShade},${bShade})`;
    ctxB.fillRect(x - sx * 0.4, y - sy * 0.4, sx * 0.8, sy * 0.8);
  }

  // Rounded multi-tone drainage river pebbles wrapped cleanly across seam x=0/w
  const pebblePalette = [
    [138, 129, 114],
    [104, 108, 109],
    [164, 147, 122],
    [88, 84, 78],
    [146, 138, 129],
    [122, 106, 88],
    [175, 166, 150],
  ];
  for (let i = 0; i < 680; i++) {
    const x = rng() * w;
    const u = x / w;
    const topY = h * (0.615 + seamOffset(u, 4.1, 0.3, 0.024));
    const y = topY + rng() * (h - topY - 4);
    const rx = 5 + rng() * 11;
    const ry = 3.6 + rng() * 6.8;
    const rot = (rng() - 0.5) * 0.65;
    const base = pebblePalette[Math.floor(rng() * pebblePalette.length)];
    const jitter = 0.82 + rng() * 0.34;
    const r = Math.min(235, Math.round(base[0] * jitter));
    const g = Math.min(235, Math.round(base[1] * jitter));
    const b = Math.min(235, Math.round(base[2] * jitter));

    const drawStone = (ox: number) => {
      ctxC.save();
      ctxC.translate(ox, y);
      ctxC.rotate(rot);
      const grad = ctxC.createRadialGradient(-rx * 0.25, -ry * 0.3, 1, 0, 0, rx);
      grad.addColorStop(0, `rgb(${Math.min(250, r + 32)},${Math.min(250, g + 30)},${Math.min(250, b + 26)})`);
      grad.addColorStop(0.7, `rgb(${r},${g},${b})`);
      grad.addColorStop(1, `rgb(${Math.max(20, r - 48)},${Math.max(20, g - 46)},${Math.max(20, b - 42)})`);
      ctxC.fillStyle = grad;
      ctxC.beginPath();
      ctxC.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctxC.fill();
      ctxC.restore();

      ctxB.save();
      ctxB.translate(ox, y);
      ctxB.rotate(rot);
      const bGrad = ctxB.createRadialGradient(0, 0, 1, 0, 0, rx);
      bGrad.addColorStop(0, '#ededed');
      bGrad.addColorStop(0.75, '#a6a6a6');
      bGrad.addColorStop(1, '#262626');
      ctxB.fillStyle = bGrad;
      ctxB.beginPath();
      ctxB.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctxB.fill();
      ctxB.restore();
    };

    drawStone(x);
    if (x < rx + 2) drawStone(x + w);
    if (x > w - rx - 2) drawStone(x - w);
  }

  return [
    finalizeTexture(cCol, true, aniso, 1, 1),
    finalizeTexture(cBmp, false, aniso, 1, 1),
  ];
}

function buildMossTextures(aniso: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const s = 512;
  const [cCol, ctxC] = makeCanvas(s, s);
  const [cBmp, ctxB] = makeCanvas(s, s);
  const rng = createRng(3109);

  // Neutral high-value mottled ground so biome vertex colors tint richly without muddying
  ctxC.fillStyle = '#cfd4c8';
  ctxC.fillRect(0, 0, s, s);
  ctxB.fillStyle = '#787878';
  ctxB.fillRect(0, 0, s, s);

  for (let i = 0; i < 650; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const rad = 8 + rng() * 24;
    const light = rng() > 0.45;
    ctxC.fillStyle = light ? 'rgba(242, 246, 232, 0.14)' : 'rgba(128, 136, 118, 0.16)';
    ctxC.beginPath();
    ctxC.arc(x, y, rad, 0, Math.PI * 2);
    ctxC.fill();
  }

  // Dense velvety moss rosette micro-stipple
  for (let i = 0; i < 9500; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const rad = 0.8 + rng() * 2.4;
    const v = rng();
    if (v > 0.58) {
      ctxC.fillStyle = 'rgba(248, 252, 238, 0.48)';
      ctxB.fillStyle = 'rgba(225, 225, 225, 0.55)';
    } else if (v > 0.25) {
      ctxC.fillStyle = 'rgba(182, 192, 168, 0.42)';
      ctxB.fillStyle = 'rgba(138, 138, 138, 0.45)';
    } else {
      ctxC.fillStyle = 'rgba(92, 102, 84, 0.48)';
      ctxB.fillStyle = 'rgba(42, 42, 42, 0.58)';
    }
    ctxC.fillRect(x, y, rad, rad);
    ctxB.fillRect(x, y, rad, rad);
  }

  return [
    finalizeTexture(cCol, true, aniso, 4, 4),
    finalizeTexture(cBmp, false, aniso, 4, 4),
  ];
}

function buildBarkTextures(aniso: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const s = 256;
  const [cCol, ctxC] = makeCanvas(s, s);
  const [cBmp, ctxB] = makeCanvas(s, s);
  const rng = createRng(5521);

  ctxC.fillStyle = '#c8c0b4';
  ctxC.fillRect(0, 0, s, s);
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, s, s);

  for (let x = 0; x < s; x += 2) {
    const n = Math.sin((x / s) * Math.PI * 16) * 0.4 + Math.cos((x / s) * Math.PI * 34) * 0.25;
    const shade = Math.round(170 + n * 42 + (rng() - 0.5) * 18);
    ctxC.fillStyle = `rgb(${shade},${shade - 6},${shade - 14})`;
    ctxC.fillRect(x, 0, 2, s);
    ctxB.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctxB.fillRect(x, 0, 2, s);
  }

  // Deep gnarled longitudinal fissures
  for (let i = 0; i < 160; i++) {
    let x = rng() * s;
    const y0 = rng() * s;
    const len = 28 + rng() * 95;
    const dark = rng() > 0.28;
    ctxC.strokeStyle = dark ? 'rgba(62, 54, 46, 0.55)' : 'rgba(232, 228, 214, 0.34)';
    ctxB.strokeStyle = dark ? 'rgba(26, 26, 26, 0.72)' : 'rgba(226, 226, 226, 0.5)';
    ctxC.lineWidth = 0.9 + rng() * 2.1;
    ctxB.lineWidth = ctxC.lineWidth;
    ctxC.beginPath();
    ctxB.beginPath();
    ctxC.moveTo(x, y0);
    ctxB.moveTo(x, y0);
    for (let dy = 0; dy < len; dy += 8) {
      x += (rng() - 0.5) * 3.4;
      ctxC.lineTo(x, y0 + dy);
      ctxB.lineTo(x, y0 + dy);
    }
    ctxC.stroke();
    ctxB.stroke();
  }

  return [
    finalizeTexture(cCol, true, aniso, 2, 4),
    finalizeTexture(cBmp, false, aniso, 2, 4),
  ];
}

function buildStoneTextures(aniso: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const s = 256;
  const [cCol, ctxC] = makeCanvas(s, s);
  const [cBmp, ctxB] = makeCanvas(s, s);
  const rng = createRng(8843);

  ctxC.fillStyle = '#cfcfc9';
  ctxC.fillRect(0, 0, s, s);
  ctxB.fillStyle = '#848484';
  ctxB.fillRect(0, 0, s, s);

  for (let i = 0; i < 420; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const rw = 10 + rng() * 44;
    const rh = 3 + rng() * 14;
    const shade = Math.round(138 + rng() * 88);
    ctxC.fillStyle = `rgba(${shade},${shade},${shade - 3},0.18)`;
    ctxC.fillRect(x, y, rw, rh);
    ctxB.fillStyle = `rgba(${shade},${shade},${shade},0.22)`;
    ctxB.fillRect(x, y, rw, rh);
  }

  for (let i = 0; i < 3200; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const v = rng() > 0.5 ? 236 : 92;
    ctxC.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctxC.fillRect(x, y, 1.5, 1.5);
    ctxB.fillStyle = `rgba(${v},${v},${v},0.32)`;
    ctxB.fillRect(x, y, 1.5, 1.5);
  }

  return [
    finalizeTexture(cCol, true, aniso, 2, 2),
    finalizeTexture(cBmp, false, aniso, 2, 2),
  ];
}

function buildTableTextures(aniso: number): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const s = 512;
  const [cCol, ctxC] = makeCanvas(s, s);
  const [cBmp, ctxB] = makeCanvas(s, s);
  const rng = createRng(4117);

  ctxC.fillStyle = '#dcdad2';
  ctxC.fillRect(0, 0, s, s);
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, s, s);

  // Subtle matte honed limestone / gallery plaster clouding
  for (let i = 0; i < 480; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const rad = 16 + rng() * 58;
    const v = rng() > 0.5 ? 232 : 198;
    ctxC.fillStyle = `rgba(${v},${v - 1},${v - 5},0.09)`;
    ctxC.beginPath();
    ctxC.arc(x, y, rad, 0, Math.PI * 2);
    ctxC.fill();
  }

  for (let i = 0; i < 4500; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const v = rng() > 0.52 ? 240 : 178;
    ctxC.fillStyle = `rgba(${v},${v - 1},${v - 4},0.16)`;
    ctxC.fillRect(x, y, 1.6, 1.6);
    const bv = rng() > 0.5 ? 148 : 112;
    ctxB.fillStyle = `rgba(${bv},${bv},${bv},0.28)`;
    ctxB.fillRect(x, y, 2, 2);
  }

  return [
    finalizeTexture(cCol, true, aniso, 14, 14),
    finalizeTexture(cBmp, false, aniso, 14, 14),
  ];
}

function buildBrassBump(aniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  const rng = createRng(621);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y++) {
    const v = Math.round(108 + rng() * 42);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, w, 1);
  }
  return finalizeTexture(canvas, false, aniso, 4, 2);
}

function buildContactShadow(): THREE.CanvasTexture {
  const s = 512;
  const [canvas, ctx] = makeCanvas(s, s);
  const cx = s * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, s * 0.16, cx, cx, s * 0.49);
  grad.addColorStop(0, 'rgba(10, 14, 12, 0.88)');
  grad.addColorStop(0.55, 'rgba(12, 16, 14, 0.72)');
  grad.addColorStop(0.68, 'rgba(14, 18, 16, 0.34)');
  grad.addColorStop(0.84, 'rgba(16, 20, 18, 0.10)');
  grad.addColorStop(1, 'rgba(16, 20, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);
  return finalizeTexture(canvas, true, 1, 1, 1, true);
}

/** R channel: droplet mask, G channel: vertical specular highlight, B channel: soft frost fog variation. */
function buildCondensationMap(aniso: number): THREE.CanvasTexture {
  const s = 512;
  const [canvas, ctx] = makeCanvas(s, s);
  const rng = createRng(9923);

  ctx.fillStyle = 'rgb(0, 0, 110)';
  ctx.fillRect(0, 0, s, s);

  // Soft cloudy fog patches stored in blue channel
  for (let i = 0; i < 95; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const rad = 28 + rng() * 76;
    const g = ctx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, 'rgba(0, 0, 255, 0.12)');
    g.addColorStop(1, 'rgba(0, 0, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine micro-dew spray
  for (let i = 0; i < 1900; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const rad = 0.9 + rng() * 2.1;
    const draw = (ox: number, oy: number) => {
      ctx.fillStyle = 'rgba(175, 190, 200, 0.55)';
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, Math.PI * 2);
      ctx.fill();
    };
    draw(x, y);
  }

  // Larger beaded condensation droplets with bright highlight offset
  for (let i = 0; i < 290; i++) {
    const x = rng() * s;
    const y = rng() * s;
    const rx = 2.4 + rng() * 4.4;
    const ry = rx * (1.05 + rng() * 0.45);
    const drawDrop = (ox: number, oy: number) => {
      const grad = ctx.createRadialGradient(ox - rx * 0.22, oy - ry * 0.28, 0.3, ox, oy, ry);
      grad.addColorStop(0, 'rgba(255, 255, 220, 0.92)');
      grad.addColorStop(0.55, 'rgba(220, 155, 180, 0.68)');
      grad.addColorStop(1, 'rgba(120, 40, 120, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    drawDrop(x, y);
    if (x < rx + 2) drawDrop(x + s, y);
    if (x > s - rx - 2) drawDrop(x - s, y);
    if (y < ry + 2) drawDrop(x, y + s);
    if (y > s - ry - 2) drawDrop(x, y - s);
  }

  return finalizeTexture(canvas, false, aniso, 3, 2);
}

function buildMistSprite(): THREE.CanvasTexture {
  const s = 256;
  const [canvas, ctx] = makeCanvas(s, s);
  const rng = createRng(2027);
  ctx.clearRect(0, 0, s, s);

  const lobes = 9;
  for (let i = 0; i < lobes; i++) {
    const angle = (i / lobes) * Math.PI * 2 + rng() * 0.5;
    const dist = i === 0 ? 0 : 18 + rng() * 38;
    const cx = s * 0.5 + Math.cos(angle) * dist;
    const cy = s * 0.5 + Math.sin(angle) * dist * 0.68;
    const rad = i === 0 ? 86 : 48 + rng() * 38;
    const grad = ctx.createRadialGradient(cx, cy, rad * 0.08, cx, cy, rad);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
    grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.14)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, true, 1, 1, 1, true);
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.max(1, Math.min(maxAnisotropy, 8));
  const [walnutMap, walnutBump] = buildWalnutTextures(aniso);
  const [strataMap, strataBump] = buildStrataTextures(aniso);
  const [mossMap, mossBump] = buildMossTextures(aniso);
  const [barkMap, barkBump] = buildBarkTextures(aniso);
  const [stoneMap, stoneBump] = buildStoneTextures(aniso);
  const [tableMap, tableBump] = buildTableTextures(aniso);
  const brassBump = buildBrassBump(aniso);
  const contactShadowMap = buildContactShadow();
  const condensationMap = buildCondensationMap(aniso);
  const mistMap = buildMistSprite();

  const all: THREE.Texture[] = [
    walnutMap,
    walnutBump,
    strataMap,
    strataBump,
    mossMap,
    mossBump,
    barkMap,
    barkBump,
    stoneMap,
    stoneBump,
    tableMap,
    tableBump,
    brassBump,
    contactShadowMap,
    condensationMap,
    mistMap,
  ];

  return {
    walnutMap,
    walnutBump,
    strataMap,
    strataBump,
    mossMap,
    mossBump,
    barkMap,
    barkBump,
    stoneMap,
    stoneBump,
    tableMap,
    tableBump,
    brassBump,
    contactShadowMap,
    condensationMap,
    mistMap,
    dispose: () => {
      for (const tex of all) tex.dispose();
    },
  };
}
