// recorder.js — Voice Recorder with Live Animated Waveform

const Recorder = {
  mediaRecorder: null,
  chunks: [],
  stream: null,
  analyser: null,
  raf: null,
  startTime: null,
  timerInterval: null,
  recordedBlob: null,
  previewSource: null,

  async start() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (e) {
      showToast('Microphone access denied. Please allow microphone access.', 'error');
      return false;
    }

    // Setup analyser for live visualization
    if (!AudioEngine.ctx) AudioEngine.init();
    const src = AudioEngine.ctx.createMediaStreamSource(this.stream);
    this.analyser = AudioEngine.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.8;
    src.connect(this.analyser);

    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(this.stream, { mimeType: this.getSupportedMimeType() });
    this.mediaRecorder.ondataavailable = e => { if (e.data.size > 0) this.chunks.push(e.data); };
    this.mediaRecorder.onstop = () => this.onStop();
    this.mediaRecorder.start(100);

    this.startTime = Date.now();
    this.timerInterval = setInterval(() => this.updateTimer(), 100);
    this.drawLiveWave();
    return true;
  },

  stop() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    clearInterval(this.timerInterval);
    cancelAnimationFrame(this.raf);
  },

  onStop() {
    const mimeType = this.getSupportedMimeType();
    this.recordedBlob = new Blob(this.chunks, { type: mimeType });
    const dur = (Date.now() - this.startTime) / 1000;
    const btn = document.getElementById('useRecording');
    const playBtn = document.getElementById('playRecording');
    if (btn) btn.disabled = false;
    if (playBtn) playBtn.disabled = false;
    // Draw final waveform on record canvas
    this.drawFlatWave();
    showToast(`Recording complete: ${dur.toFixed(1)}s`, 'success');
  },

  async playPreview() {
    if (!this.recordedBlob) return;
    AudioEngine.stop(this.previewSource);
    const ab = await this.recordedBlob.arrayBuffer();
    const buf = await AudioEngine.ctx.decodeAudioData(ab);
    this.previewSource = AudioEngine.play(buf, () => {});
  },

  async useRecording() {
    if (!this.recordedBlob) return;
    const ab = await this.recordedBlob.arrayBuffer();
    AudioEngine.fileName = 'recording_' + new Date().toISOString().slice(0,19).replace(/:/g,'-') + '.wav';
    AudioEngine.fileSize = this.recordedBlob.size;
    await AudioEngine.loadArrayBuffer(ab.slice(0));
    return AudioEngine.origBuffer;
  },

  getSupportedMimeType() {
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    for (const t of types) { if (MediaRecorder.isTypeSupported(t)) return t; }
    return '';
  },

  drawLiveWave() {
    const canvas = document.getElementById('recordCanvas');
    if (!canvas || !this.analyser) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.offsetWidth || canvas.width || 400;
    const H = canvas.offsetHeight || canvas.height || 100;
    canvas.width = W; canvas.height = H;
    const buf = new Uint8Array(this.analyser.frequencyBinCount);

    const draw = () => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') return;
      this.raf = requestAnimationFrame(draw);
      this.analyser.getByteTimeDomainData(buf);

      ctx.fillStyle = '#0b1017'; ctx.fillRect(0, 0, W, H);

      // REC indicator
      ctx.fillStyle = `rgba(239,68,68,${0.5 + 0.5*Math.sin(Date.now()*0.006)})`;
      ctx.beginPath(); ctx.arc(W - 16, 14, 5, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle = 'rgba(239,68,68,0.8)'; ctx.font = '10px Space Mono';
      ctx.textAlign = 'right'; ctx.fillText('REC', W - 24, 18);

      // Grid
      ctx.strokeStyle = 'rgba(26,45,63,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0,H/2); ctx.lineTo(W,H/2); ctx.stroke();

      // Waveform
      const grad = ctx.createLinearGradient(0,0,W,0);
      grad.addColorStop(0,'rgba(0,229,255,0.3)');
      grad.addColorStop(0.5,'rgba(0,229,255,0.9)');
      grad.addColorStop(1,'rgba(109,40,217,0.7)');
      ctx.strokeStyle = grad; ctx.lineWidth = 2;
      ctx.shadowBlur = 6; ctx.shadowColor = '#00e5ff';
      ctx.beginPath();
      const step = W / buf.length;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        const x = i * step, y = H/2 + v * H * 0.42;
        i===0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y);
      }
      ctx.stroke(); ctx.shadowBlur = 0;
    };
    draw();
  },

  drawFlatWave() {
    const canvas = document.getElementById('recordCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
    ctx.fillStyle = '#0b1017'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(16,185,129,0.7)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, H/2); ctx.lineTo(W, H/2); ctx.stroke();
    ctx.fillStyle = 'rgba(16,185,129,0.8)'; ctx.font = '12px Space Mono';
    ctx.textAlign = 'center';
    ctx.fillText('✓ Recording ready', W/2, H/2 - 10);
  },

  updateTimer() {
    const el = document.getElementById('recordTime');
    if (!el || !this.startTime) return;
    const sec = (Date.now() - this.startTime) / 1000;
    el.textContent = formatTime(sec);
  }
};

// ── Bind recorder buttons ──
document.addEventListener('DOMContentLoaded', () => {
  const startBtn = document.getElementById('startRecord');
  const stopBtn = document.getElementById('stopRecord');
  const playBtn = document.getElementById('playRecording');
  const useBtn = document.getElementById('useRecording');

  startBtn?.addEventListener('click', async () => {
    const ok = await Recorder.start();
    if (!ok) return;
    startBtn.disabled = true;
    startBtn.classList.add('recording');
    startBtn.innerHTML = '<span class="record-dot"></span> Recording...';
    stopBtn.disabled = false;
    if (useBtn) useBtn.disabled = true;
    if (playBtn) playBtn.disabled = true;
  });

  stopBtn?.addEventListener('click', () => {
    Recorder.stop();
    startBtn.disabled = false;
    startBtn.classList.remove('recording');
    startBtn.innerHTML = '<span class="record-dot"></span> Start Recording';
    stopBtn.disabled = true;
  });

  playBtn?.addEventListener('click', () => Recorder.playPreview());

  useBtn?.addEventListener('click', async () => {
    const buf = await Recorder.useRecording();
    if (buf) {
      // Trigger the same pipeline as file upload
      window.dispatchEvent(new CustomEvent('audioLoaded', { detail: { buffer: buf } }));
    }
  });
});
