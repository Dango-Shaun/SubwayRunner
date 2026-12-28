import * as THREE from 'three';

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function paintedSurface(style, repeatX, repeatY) {
  const size = 128;
  const texture = canvasTexture(size, size, (ctx) => {
    let seed = 127;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    ctx.fillStyle = { paving: '#9a9289', gravel: '#aba39f', plaster: '#e9e4dc', wood: '#d6c6b4' }[style];
    ctx.fillRect(0, 0, size, size);
    if (style === 'paving') {
      for (let row = 0; row < 4; row++) {
        for (let col = -1; col < 4; col++) {
          const value = 208 + Math.floor(random() * 26);
          ctx.fillStyle = `rgb(${value},${value - 4},${value - 9})`;
          ctx.fillRect(col * 32 + (row % 2) * 16 + 1, row * 32 + 1, 30, 30);
        }
      }
    }
    if (style === 'plaster') {
      for (let i = 0; i < 24; i++) {
        const x = random() * size, y = random() * size;
        const radius = 5 + random() * 21;
        for (const dx of [-size, 0, size]) {
          for (const dy of [-size, 0, size]) {
            const gradient = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, radius);
            gradient.addColorStop(0, i % 2 ? '#b2a19431' : '#fff9e596');
            gradient.addColorStop(1, '#e9e4dc00');
            ctx.fillStyle = gradient;
            ctx.fillRect(x + dx - radius, y + dy - radius, radius * 2, radius * 2);
          }
        }
      }
    }
    if (style === 'wood') {
      ctx.lineWidth = 1.3;
      for (let i = 0; i < 35; i++) {
        const x = random() * size;
        const wave = 0.4 + random() * 2.6;
        const phase = random() * Math.PI * 2;
        ctx.strokeStyle = i % 3 ? '#74635340' : '#fff1db5c';
        for (const wrap of [-size, 0, size]) {
          ctx.beginPath();
          for (let y = 0; y <= size; y += 4) {
            const tx = x + wrap + Math.sin(y / size * Math.PI * 2 + phase) * wave;
            if (y === 0) ctx.moveTo(tx, y);
            else ctx.lineTo(tx, y);
          }
          ctx.stroke();
        }
      }
    }
    for (let i = 0; i < (style === 'gravel' ? 430 : 155); i++) {
      const x = random() * size;
      const y = random() * size;
      const value = 98 + Math.floor(random() * 125);
      const far = style === 'gravel' ? 5 : 2;
      const w = 1 + random() * far;
      const h = 0.5 + random() * (far - 1);
      ctx.fillStyle = `rgba(${value},${value - 4},${value - 8},${style === 'gravel' ? 0.48 : 0.22})`;
      for (const dx of [0, -size]) {
        for (const dy of [0, -size]) ctx.fillRect(x + dx, y + dy, w, h);
      }
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  return texture;
}

export function stationSign(line, destination, color) {
  return canvasTexture(512, 144, (ctx) => {
    ctx.fillStyle = '#203d44';
    ctx.fillRect(0, 0, 512, 144);
    ctx.strokeStyle = '#6c8985';
    ctx.lineWidth = 3;
    ctx.strokeRect(6, 6, 500, 132);
    ctx.fillStyle = color;
    ctx.fillRect(18, 18, 108, 108);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#23343a';
    ctx.font = 'bold 47px "Segoe UI", sans-serif';
    ctx.fillText(line, 72, 76);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff1d9';
    ctx.font = 'bold 61px "Microsoft YaHei", sans-serif';
    ctx.fillText(destination, 148, 76);
  });
}

export function contactShadow() {
  return canvasTexture(64, 64, (ctx) => {
    const falloff = ctx.createRadialGradient(32, 32, 3, 32, 32, 32);
    falloff.addColorStop(0, 'rgba(19,25,35,0.75)');
    falloff.addColorStop(0.5, 'rgba(19,25,35,0.38)');
    falloff.addColorStop(1, 'rgba(19,25,35,0)');
    ctx.fillStyle = falloff;
    ctx.fillRect(0, 0, 64, 64);
  });
}

export function lanternGlow() {
  return canvasTexture(64, 64, (ctx) => {
    const gradient = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
    gradient.addColorStop(0, '#fff4cae6');
    gradient.addColorStop(0.24, '#ffd07bb7');
    gradient.addColorStop(0.58, '#f5a04c58');
    gradient.addColorStop(1, '#f0873500');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  });
}

export function canopyLightTexture() {
  return canvasTexture(96, 192, (ctx) => {
    const rgba = ctx.createImageData(96, 192);
    for (let y = 0; y < 192; y++) {
      const t = y / 191;
      const spread = 0.11 + 0.68 * t ** 0.78;
      const energy = Math.sin(Math.PI * t) ** 1.33 * (1 - t * 0.63);
      for (let x = 0; x < 96; x++) {
        const p = (y * 96 + x) * 4;
        const lateral = (x / 95 * 2 - 1) / spread;
        rgba.data[p] = 242;
        rgba.data[p + 1] = 238;
        rgba.data[p + 2] = 209;
        rgba.data[p + 3] = Math.round(Math.max(0, 1 - lateral ** 2) ** 2.1 * energy * 185);
      }
    }
    ctx.putImageData(rgba, 0, 0);
  });
}

export function snowFlake() {
  return canvasTexture(32, 32, (ctx) => {
    const frost = ctx.createRadialGradient(16, 16, 0, 16, 16, 15);
    frost.addColorStop(0, '#ffffff');
    frost.addColorStop(0.38, '#ffffffc9');
    frost.addColorStop(0.78, '#ffffff28');
    frost.addColorStop(1, '#ffffff00');
    ctx.fillStyle = frost;
    ctx.fillRect(0, 0, 32, 32);
  });
}

export function weatherParticle(style) {
  if (style === 'snow') return snowFlake();
  return canvasTexture(32, 32, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    if (style === 'rain') {
      const drop = ctx.createLinearGradient(21, 4, 11, 30);
      drop.addColorStop(0, '#ffffff00');
      drop.addColorStop(0.66, '#ffffff9e');
      drop.addColorStop(1, '#ffffff');
      ctx.fillStyle = drop;
      ctx.moveTo(20, 1);
      ctx.quadraticCurveTo(17, 16, 12, 30);
      ctx.quadraticCurveTo(9, 32, 10, 27);
      ctx.quadraticCurveTo(16, 13, 20, 1);
    } else if (style === 'leaves') {
      ctx.moveTo(27, 4);
      ctx.bezierCurveTo(9, 4, 2, 15, 6, 23);
      ctx.bezierCurveTo(18, 28, 28, 19, 27, 4);
    } else {
      ctx.moveTo(16, 27);
      ctx.bezierCurveTo(1, 22, 3, 9, 11, 6);
      ctx.quadraticCurveTo(15, 5, 17, 10);
      ctx.quadraticCurveTo(23, 4, 28, 9);
      ctx.bezierCurveTo(32, 17, 24, 24, 16, 27);
    }
    ctx.fill();
  });
}

export function routePoster(title, subtitle, accent, night = false) {
  return canvasTexture(256, 144, (ctx) => {
    ctx.fillStyle = night ? '#432b37' : '#203945';
    ctx.fillRect(0, 0, 256, 144);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(5, 5, 246, 134);
    ctx.fillStyle = '#f9e9cd';
    ctx.font = 'bold 37px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, 128, 61);
    ctx.fillStyle = accent;
    ctx.fillRect(34, 79, 188, 2);
    ctx.fillStyle = '#f4dfbc';
    ctx.font = '19px "Microsoft YaHei", sans-serif';
    ctx.fillText(subtitle, 128, 111);
  });
}
