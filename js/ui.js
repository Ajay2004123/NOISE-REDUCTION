// ui.js — SoundClear Main UI Controller v3

document.addEventListener('DOMContentLoaded', () => {

  // ── Init decorations ──
  drawNavLogo();
  startHeroWave();

  // ── Mode toggle ──
  const modeToggle = document.getElementById('modeToggle');
  const modeLabel  = document.getElementById('modeLabel');
  const modeIcon   = document.getElementById('modeIcon');
  let phoneMode = false;
  modeToggle?.addEventListener('click', () => {
    phoneMode = !phoneMode;
    document.body.classList.toggle('phone-mode', phoneMode);
    document.body.classList.toggle('desktop-mode', !phoneMode);
    if (modeLabel) modeLabel.textContent = phoneMode ? 'Phone' : 'Desktop';
    if (modeIcon) modeIcon.textContent = phoneMode ? '📱' : '🖥';
  });

  // ── Input tabs (Upload / Record) ──
  document.querySelectorAll('.input-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.input-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.tab;
      document.getElementById('panelUpload').style.display = tab === 'upload' ? '' : 'none';
      document.getElementById('panelRecord').style.display = tab === 'record' ? '' : 'none';
    });
  });

  // ── Range value displays ──
  [['cutoffFreq','cutoffVal'], ['noiseReduction','reductionVal'], ['filterStrength','strengthVal']].forEach(([inputId, displayId]) => {
    document.getElementById(inputId)?.addEventListener('input', e => {
      const el = document.getElementById(displayId); if (el) el.textContent = e.target.value;
    });
  });

  // ── Drag & Drop ──
  const dropZone = document.getElementById('dropZone');
  const audioInput = document.getElementById('audioInput');

  dropZone?.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone?.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone?.addEventListener('drop', e => {
    e.preventDefault(); dropZone.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith('audio/')) handleFile(file);
    else showToast('Please drop an audio file', 'error');
  });
  dropZone?.addEventListener('click', e => { if (e.target !== audioInput) audioInput?.click(); });
  audioInput?.addEventListener('change', e => { if (e.target.files[0]) handleFile(e.target.files[0]); });

  // ── Handle audio loaded from recorder ──
  window.addEventListener('audioLoaded', async e => {
    await onAudioReady();
    showToast('Recording loaded — ready to process!', 'success');
    // Switch to Upload tab view
    document.querySelector('[data-tab="upload"]')?.click();
  });

  // ── File handler ──
  async function handleFile(file) {
    showProcessing('Loading audio file...');
    try {
      setProgress(20);
      await AudioEngine.loadFile(file);
      setProgress(70);
      await delay(150);
      setProgress(100);
      await delay(150);
      hideProcessing();
      await onAudioReady();
      showToast('Loaded: ' + file.name, 'success');
    } catch(e) {
      hideProcessing();
      showToast('Failed to load audio file. Try a different format.', 'error');
      console.error(e);
    }
  }

  async function onAudioReady() {
    const buf = AudioEngine.origBuffer;
    if (!buf) return;

    // Show all sections
    show('animWaveCard');
    show('trimCard');
    show('controlsCard');
    show('metricsCard');
    // hide processed until done
    hide('vizSection');
    hide('downloadCard');

    // File info
    const nameEl = document.getElementById('fileNameBadge');
    const durEl  = document.getElementById('fileDurBadge');
    const totEl  = document.getElementById('playTotalTime');
    if (nameEl) nameEl.textContent = AudioEngine.fileName || 'audio';
    if (durEl)  durEl.textContent  = formatTime(buf.duration);
    if (totEl)  totEl.textContent  = formatTime(buf.duration);

    // Setup animated waveform player
    await delay(50); // let DOM render
    AnimWave.setup(buf);

    // Setup trimmer
    await delay(30);
    Trimmer.setup(buf);

    // Update original SNR
    updateMetrics(buf, null);
  }

  // ── Animated waveform playback ──
  document.getElementById('mainPlayBtn')?.addEventListener('click', () => {
    if (AnimWave.playing) {
      AnimWave.pause();
      updatePlayBtn(false);
    } else {
      AnimWave.play();
      updatePlayBtn(true);
    }
  });

  // Seek by clicking on waveform
  document.getElementById('animWaveCanvas')?.addEventListener('click', e => {
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    AnimWave.seek(ratio);
  });

  // ── Trim apply/reset ──
  document.getElementById('applyTrimBtn')?.addEventListener('click', () => {
    const trimmed = Trimmer.applyTrim();
    if (!trimmed) { showToast('Invalid trim selection', 'error'); return; }
    AudioEngine.origBuffer = trimmed;
    AudioEngine.procBuffer = null;
    AnimWave.setup(trimmed);
    Trimmer.setup(trimmed);
    updateMetrics(trimmed, null);
    hide('vizSection');
    hide('downloadCard');
    document.getElementById('playProc').disabled = true;
    showToast(`Trimmed to ${trimmed.duration.toFixed(2)}s`, 'success');
  });

  document.getElementById('resetTrimBtn')?.addEventListener('click', () => {
    Trimmer.reset();
    showToast('Trim reset');
  });

  // ── Process button ──
  document.getElementById('processBtn')?.addEventListener('click', async () => {
    if (!AudioEngine.origBuffer) { showToast('Please load audio first', 'error'); return; }
    const settings = {
      filterType:   document.getElementById('filterType').value,
      cutoffHz:     parseInt(document.getElementById('cutoffFreq').value),
      reductionPct: parseInt(document.getElementById('noiseReduction').value),
      strength:     parseInt(document.getElementById('filterStrength').value)
    };

    showProcessing('Applying ' + settings.filterType + ' filter...');
    animProcWave();
    setProgress(10);

    const steps = [
      [20, 'Estimating noise floor...'],
      [45, 'Transforming frequency domain...'],
      [70, 'Applying noise reduction...'],
      [88, 'Reconstructing signal...'],
      [100, 'Done!']
    ];

    for (const [pct, msg] of steps) {
      await delay(200);
      setProgress(pct);
      const msgEl = document.getElementById('processingMsg');
      if (msgEl) msgEl.textContent = msg;
    }

    try {
      AudioEngine.procBuffer = AudioEngine.processBuffer(AudioEngine.origBuffer, settings);
      await delay(200);
      hideProcessing();

      // Show viz
      show('vizSection');
      show('downloadCard');

      await delay(80);
      drawViz(AudioEngine.origBuffer, 'canvasOrigWave', 'canvasOrigSpec');
      drawViz(AudioEngine.procBuffer, 'canvasProcWave', 'canvasProcSpec', '#10b981', '#f59e0b');

      updateMetrics(AudioEngine.origBuffer, AudioEngine.procBuffer);
      document.getElementById('playProc').disabled = false;
      showToast('Processing complete! ✓', 'success');
    } catch (e) {
      hideProcessing();
      showToast('Processing error: ' + e.message, 'error');
      console.error(e);
    }
  });

  // ── Reset ──
  document.getElementById('resetBtn')?.addEventListener('click', () => {
    AudioEngine.stop(AudioEngine.origSource);
    AudioEngine.stop(AudioEngine.procSource);
    AudioEngine.procBuffer = null;
    clearCanvas('canvasProcWave');
    clearCanvas('canvasProcSpec');
    document.getElementById('playProc').disabled = true;
    hide('vizSection'); hide('downloadCard');
    showToast('Reset');
  });

  // ── Viz tab switching ──
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const canvasId = btn.dataset.canvas;
      const card = btn.closest('.viz-card');
      card.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      card.querySelectorAll('.viz-canvas').forEach(c => c.style.display = c.id === canvasId ? '' : 'none');
      requestAnimationFrame(() => {
        const c = document.getElementById(canvasId); if (!c) return;
        const isOrig = canvasId.includes('Orig');
        const buf = isOrig ? AudioEngine.origBuffer : AudioEngine.procBuffer;
        if (!buf) return;
        if (canvasId.includes('Wave')) Visualizer.drawWaveform(c, buf, isOrig ? '#00e5ff' : '#10b981');
        else Visualizer.drawSpectrum(c, buf, isOrig ? '#7c3aed' : '#f59e0b');
      });
    });
  });

  // ── Playback original / processed ──
  let origPlaying = false, procPlaying = false;

  document.getElementById('playOrig')?.addEventListener('click', () => {
    if (!AudioEngine.origBuffer) return;
    if (origPlaying) {
      AudioEngine.stop(AudioEngine.origSource);
      document.getElementById('playOrig').textContent = '▶ Play Original';
      origPlaying = false;
    } else {
      AudioEngine.origSource = AudioEngine.play(AudioEngine.origBuffer, () => {
        document.getElementById('playOrig').textContent = '▶ Play Original'; origPlaying = false;
      });
      document.getElementById('playOrig').textContent = '⏹ Stop';
      origPlaying = true;
    }
  });

  document.getElementById('playProc')?.addEventListener('click', () => {
    if (!AudioEngine.procBuffer) return;
    if (procPlaying) {
      AudioEngine.stop(AudioEngine.procSource);
      document.getElementById('playProc').textContent = '▶ Play Processed';
      procPlaying = false;
    } else {
      AudioEngine.procSource = AudioEngine.play(AudioEngine.procBuffer, () => {
        document.getElementById('playProc').textContent = '▶ Play Processed'; procPlaying = false;
      });
      document.getElementById('playProc').textContent = '⏹ Stop';
      procPlaying = true;
    }
  });

  // ── Export ──
  document.getElementById('downloadWav')?.addEventListener('click', () => {
    if (!AudioEngine.procBuffer) { showToast('Process audio first', 'error'); return; }
    const blob = AudioEngine.exportWAV(AudioEngine.procBuffer);
    const name = (AudioEngine.fileName || 'audio').replace(/\.[^.]+$/, '') + '_clean.wav';
    AudioEngine.downloadBlob(blob, name);
    showToast('WAV downloaded!', 'success');
  });

  document.getElementById('downloadMp3')?.addEventListener('click', () => {
    if (!AudioEngine.procBuffer) { showToast('Process audio first', 'error'); return; }
    const blob = AudioEngine.exportWAV(AudioEngine.procBuffer);
    const name = (AudioEngine.fileName || 'audio').replace(/\.[^.]+$/, '') + '_clean.mp3';
    AudioEngine.downloadBlob(blob, name);
    showToast('Audio exported!', 'success');
  });

  document.getElementById('saveHistory')?.addEventListener('click', () => {
    Auth.requireAuth(user => {
      const history = JSON.parse(localStorage.getItem('sc_history_' + user.id) || '[]');
      history.unshift({
        id: Date.now(),
        fileName: AudioEngine.fileName || 'unknown',
        fileSize: AudioEngine.fileSize || 0,
        filter: document.getElementById('filterType')?.value || 'spectral',
        cutoff: document.getElementById('cutoffFreq')?.value || '1500',
        date: new Date().toISOString()
      });
      localStorage.setItem('sc_history_' + user.id, JSON.stringify(history.slice(0, 100)));
      showToast('Saved to history!', 'success');
    });
  });

  // ── Helpers ──
  function drawViz(buffer, waveId, specId, waveColor='#00e5ff', specColor='#7c3aed') {
    requestAnimationFrame(() => {
      const wc = document.getElementById(waveId);
      const sc = document.getElementById(specId);
      if (wc) Visualizer.drawWaveform(wc, buffer, waveColor);
      if (sc) Visualizer.drawSpectrum(sc, buffer, specColor);
    });
  }

  function updateMetrics(origBuf, procBuf) {
    const snrBefore = AudioEngine.calcSNR(origBuf);
    const snrAfter  = procBuf ? AudioEngine.calcSNR(procBuf) : null;
    const noiseRem  = snrAfter !== null ? Math.min(100, Math.round(Math.max(0, (snrAfter - snrBefore) / 30 * 100 + 60))) : 0;

    setText('snrBefore', snrBefore.toFixed(1) + ' dB');
    setWidth('snrBeforeFill', (snrBefore/60*100) + '%');
    setText('snrAfter', snrAfter !== null ? snrAfter.toFixed(1) + ' dB' : '—');
    setWidth('snrAfterFill', snrAfter !== null ? (snrAfter/60*100)+'%' : '0%');
    setText('noiseRemoved', snrAfter !== null ? noiseRem + '%' : '—');
    setWidth('noiseRemovedFill', snrAfter !== null ? noiseRem+'%' : '0%');
    setText('fileDuration', formatTime(origBuf.duration));
    setWidth('durationFill', '60%');
  }

  function clearCanvas(id) {
    const c = document.getElementById(id); if (!c) return;
    const ctx = c.getContext('2d'); ctx.clearRect(0,0,c.width,c.height);
    ctx.fillStyle='#080c10'; ctx.fillRect(0,0,c.width,c.height);
  }

  function show(id) { const el=document.getElementById(id); if(el) el.style.display=''; }
  function hide(id) { const el=document.getElementById(id); if(el) el.style.display='none'; }
  function setText(id, val) { const el=document.getElementById(id); if(el) el.textContent=val; }
  function setWidth(id, val) { const el=document.getElementById(id); if(el) el.style.width=val; }

  function showProcessing(msg) {
    const ov=document.getElementById('processingOverlay');
    const ms=document.getElementById('processingMsg');
    if(ov) ov.style.display='flex';
    if(ms) ms.textContent=msg;
    setProgress(0);
  }
  function hideProcessing() {
    const ov=document.getElementById('processingOverlay');
    if(ov) ov.style.display='none';
  }
  function setProgress(pct) {
    const f=document.getElementById('progressFill');
    if(f) f.style.width=pct+'%';
  }
  function delay(ms) { return new Promise(r=>setTimeout(r,ms)); }
});

// Resize redraw
window.addEventListener('resize', () => {
  if (AudioEngine.origBuffer) {
    const wc=document.getElementById('canvasOrigWave'), sc=document.getElementById('canvasOrigSpec');
    if(wc && wc.offsetParent) Visualizer.drawWaveform(wc, AudioEngine.origBuffer);
    if(sc && sc.offsetParent) Visualizer.drawSpectrum(sc, AudioEngine.origBuffer);
    AnimWave.setup && AnimWave.buffer && AnimWave.setup(AnimWave.buffer);
    Trimmer.buffer && Trimmer.drawTrimCanvas && Trimmer.drawTrimCanvas();
  }
  if (AudioEngine.procBuffer) {
    const wc=document.getElementById('canvasProcWave'), sc=document.getElementById('canvasProcSpec');
    if(wc && wc.offsetParent) Visualizer.drawWaveform(wc, AudioEngine.procBuffer,'#10b981');
    if(sc && sc.offsetParent) Visualizer.drawSpectrum(sc, AudioEngine.procBuffer,'#f59e0b');
  }
});
