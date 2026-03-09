// trim.js — Audio Trim Module with drag handles

const Trimmer = {
  buffer: null,
  startRatio: 0,
  endRatio: 1,
  dragging: null,
  containerW: 0,

  setup(buffer) {
    this.buffer = buffer;
    this.startRatio = 0;
    this.endRatio = 1;
    this.drawTrimCanvas();
    this.updateHandles();
    this.updateLabels();
    this.bindEvents();
  },

  drawTrimCanvas() {
    const canvas = document.getElementById('trimCanvas');
    if (!canvas || !this.buffer) return;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.offsetWidth || 600;
    const H = 80;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
    this.containerW = W;

    // BG
    ctx.fillStyle = '#0b1017'; ctx.fillRect(0, 0, W, H);

    // Grid
    ctx.strokeStyle = 'rgba(26,45,63,0.6)'; ctx.lineWidth = 1;
    for (let g = 1; g < 4; g++) { const x = W/4*g; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }

    const data = this.buffer.getChannelData(0);
    const total = data.length, mid = H / 2, spp = total / W;
    const minV = new Float32Array(W).fill(1), maxV = new Float32Array(W).fill(-1);
    for (let i = 0; i < total; i++) {
      const col = Math.min(W-1, Math.floor(i/spp)), v = data[i];
      if (v < minV[col]) minV[col] = v; if (v > maxV[col]) maxV[col] = v;
    }

    // Dimmed full waveform
    for (let x = 0; x < W; x++) {
      ctx.fillStyle = 'rgba(26,45,63,0.8)';
      ctx.fillRect(x, mid + maxV[x]*mid*0.88, 1, Math.max(1, (mid + minV[x]*mid*0.88) - (mid + maxV[x]*mid*0.88)));
    }

    // Highlighted selection
    const selStart = Math.floor(this.startRatio * W);
    const selEnd = Math.ceil(this.endRatio * W);
    for (let x = selStart; x < selEnd; x++) {
      const yMax = mid + maxV[x]*mid*0.88, yMin = mid + minV[x]*mid*0.88;
      ctx.fillStyle = '#00e5ffcc';
      ctx.fillRect(x, yMax, 1, Math.max(1, yMin - yMax));
    }

    // Selection overlay tint
    ctx.fillStyle = 'rgba(0,229,255,0.06)';
    ctx.fillRect(selStart, 0, selEnd - selStart, H);

    // Time ticks
    ctx.fillStyle = 'rgba(74,96,112,0.7)'; ctx.font = '9px Space Mono'; ctx.textAlign = 'center';
    const dur = this.buffer.duration;
    for (let t = 0; t <= 4; t++) {
      const x = (t/4)*W, time = (t/4)*dur;
      ctx.fillText(formatTime(time), x === 0 ? 16 : x === W ? W-16 : x, H-4);
    }
  },

  updateHandles() {
    const container = document.getElementById('trimContainer');
    if (!container) return;
    const W = container.offsetWidth;
    const leftH = document.getElementById('trimLeft');
    const rightH = document.getElementById('trimRight');
    const sel = document.getElementById('trimSelection');
    const lx = this.startRatio * W;
    const rx = this.endRatio * W;
    if (leftH) leftH.style.left = lx + 'px';
    if (rightH) rightH.style.left = rx + 'px';
    if (sel) {
      sel.style.left = lx + 'px';
      sel.style.width = Math.max(0, rx - lx) + 'px';
    }
  },

  updateLabels() {
    if (!this.buffer) return;
    const dur = this.buffer.duration;
    const start = this.startRatio * dur;
    const end = this.endRatio * dur;
    const sv = document.getElementById('trimStartVal');
    const ev = document.getElementById('trimEndVal');
    const dv = document.getElementById('trimDur');
    if (sv) sv.textContent = start.toFixed(2) + 's';
    if (ev) ev.textContent = end.toFixed(2) + 's';
    if (dv) {
      const trimDur = end - start;
      const pct = Math.round((trimDur / dur) * 100);
      dv.textContent = trimDur < dur ? `(${trimDur.toFixed(2)}s · ${pct}%)` : '(full)';
    }
  },

  bindEvents() {
    const leftH  = document.getElementById('trimLeft');
    const rightH = document.getElementById('trimRight');
    const canvas  = document.getElementById('trimCanvas');
    const container = document.getElementById('trimContainer');
    if (!leftH || !rightH || !container) return;

    const onMove = (e) => {
      if (!this.dragging) return;
      const rect = container.getBoundingClientRect();
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      if (this.dragging === 'left') {
        this.startRatio = Math.min(ratio, this.endRatio - 0.02);
      } else {
        this.endRatio = Math.max(ratio, this.startRatio + 0.02);
      }
      this.updateHandles();
      this.updateLabels();
      this.drawTrimCanvas();
    };

    const onUp = () => { this.dragging = null; };

    leftH.addEventListener('mousedown', (e) => { e.preventDefault(); this.dragging = 'left'; });
    rightH.addEventListener('mousedown', (e) => { e.preventDefault(); this.dragging = 'right'; });
    leftH.addEventListener('touchstart', (e) => { e.preventDefault(); this.dragging = 'left'; }, { passive: false });
    rightH.addEventListener('touchstart', (e) => { e.preventDefault(); this.dragging = 'right'; }, { passive: false });

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onUp);

    // Click on canvas to set nearest handle
    if (canvas) canvas.addEventListener('click', (e) => {
      const rect = canvas.getBoundingClientRect();
      const ratio = (e.clientX - rect.left) / rect.width;
      const distLeft = Math.abs(ratio - this.startRatio);
      const distRight = Math.abs(ratio - this.endRatio);
      if (distLeft < distRight) this.startRatio = Math.min(ratio, this.endRatio - 0.02);
      else this.endRatio = Math.max(ratio, this.startRatio + 0.02);
      this.updateHandles(); this.updateLabels(); this.drawTrimCanvas();
    });
  },

  applyTrim() {
    if (!this.buffer || !AudioEngine.ctx) return null;
    const sr = this.buffer.sampleRate;
    const dur = this.buffer.duration;
    const startSample = Math.floor(this.startRatio * this.buffer.length);
    const endSample = Math.ceil(this.endRatio * this.buffer.length);
    const len = endSample - startSample;
    if (len <= 0) return null;
    const nc = this.buffer.numberOfChannels;
    const newBuf = AudioEngine.ctx.createBuffer(nc, len, sr);
    for (let ch = 0; ch < nc; ch++) {
      const src = this.buffer.getChannelData(ch);
      newBuf.copyToChannel(src.slice(startSample, endSample), ch);
    }
    return newBuf;
  },

  reset() {
    this.startRatio = 0;
    this.endRatio = 1;
    this.updateHandles();
    this.updateLabels();
    this.drawTrimCanvas();
  }
};

// Init trim section when buffer is loaded
window.addEventListener('resize', () => {
  if (Trimmer.buffer) {
    Trimmer.drawTrimCanvas();
    Trimmer.updateHandles();
  }
});
