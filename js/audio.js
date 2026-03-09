// audio.js — SoundClear Audio Engine v3
// Iterative FFT · IIR Biquad · Overlap-Add Spectral Subtraction · Wiener Filter

const AudioEngine = {
  ctx: null,
  origBuffer: null,
  procBuffer: null,
  origSource: null,
  procSource: null,
  fileName: '',
  fileSize: 0,

  init() { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); },

  async loadFile(file) {
    this.fileName = file.name;
    this.fileSize = file.size;
    if (!this.ctx) this.init();
    const ab = await file.arrayBuffer();
    this.origBuffer = await this.ctx.decodeAudioData(ab);
    return this.origBuffer;
  },

  async loadArrayBuffer(ab) {
    if (!this.ctx) this.init();
    this.origBuffer = await this.ctx.decodeAudioData(ab);
    return this.origBuffer;
  },

  // ── Iterative FFT ──
  fft(re, im) {
    const N = re.length;
    for (let i = 1, j = 0; i < N; i++) {
      let bit = N >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i]=re[j]; re[j]=t;
        t = im[i]; im[i]=im[j]; im[j]=t;
      }
    }
    for (let len=2; len<=N; len<<=1) {
      const ang = -2*Math.PI/len, wRe=Math.cos(ang), wIm=Math.sin(ang);
      for (let i=0; i<N; i+=len) {
        let cRe=1, cIm=0;
        for (let k=0; k<len>>1; k++) {
          const uR=re[i+k], uI=im[i+k];
          const vR=re[i+k+(len>>1)]*cRe-im[i+k+(len>>1)]*cIm;
          const vI=re[i+k+(len>>1)]*cIm+im[i+k+(len>>1)]*cRe;
          re[i+k]=uR+vR; im[i+k]=uI+vI;
          re[i+k+(len>>1)]=uR-vR; im[i+k+(len>>1)]=uI-vI;
          const nR=cRe*wRe-cIm*wIm; cIm=cRe*wIm+cIm*wRe; cRe=nR;
        }
      }
    }
  },

  ifft(re, im) {
    const N=re.length;
    for(let i=0;i<N;i++) im[i]=-im[i];
    this.fft(re,im);
    for(let i=0;i<N;i++){re[i]/=N; im[i]=-im[i]/N;}
  },

  nextPow2(n) { let p=1; while(p<n) p<<=1; return p; },

  hannWindow(N) {
    const w=new Float32Array(N);
    for(let i=0;i<N;i++) w[i]=0.5*(1-Math.cos(2*Math.PI*i/(N-1)));
    return w;
  },

  // ── Main router ──
  processBuffer(buffer, settings) {
    const {filterType,cutoffHz,reductionPct,strength} = settings;
    const sr=buffer.sampleRate, numCh=buffer.numberOfChannels;
    const out=this.ctx.createBuffer(numCh,buffer.length,sr);
    for(let ch=0;ch<numCh;ch++){
      const inp=new Float32Array(buffer.getChannelData(ch));
      let res;
      if(filterType==='spectral') res=this.spectralSubtraction(inp,sr,reductionPct,strength);
      else if(filterType==='wiener') res=this.wienerFilter(inp,sr,reductionPct,strength);
      else res=this.iirFilter(inp,sr,filterType,cutoffHz,strength,reductionPct);
      out.copyToChannel(res,ch);
    }
    return out;
  },

  // ── IIR Biquad Filter ──
  iirFilter(input,sr,type,fc,order,reductionPct){
    const output=new Float32Array(input.length);
    const stages=Math.min(Math.max(Math.floor(order/2)+1,2),8);
    fc=Math.max(20,Math.min(fc,sr*0.499));
    const sections=[];
    for(let s=0;s<stages;s++) sections.push({...this.biquadCoeff(type,fc,sr,s,stages,reductionPct/100),x1:0,x2:0,y1:0,y2:0});
    for(let i=0;i<input.length;i++){
      let x=input[i];
      for(const s of sections){
        const y=s.b0*x+s.b1*s.x1+s.b2*s.x2-s.a1*s.y1-s.a2*s.y2;
        s.x2=s.x1; s.x1=x; s.y2=s.y1; s.y1=y; x=isFinite(y)?y:0;
      }
      output[i]=x;
    }
    return output;
  },

  biquadCoeff(type,fc,sr,stage,total,reduction){
    const w=2*Math.PI*fc/sr, cw=Math.cos(w), sw=Math.sin(w);
    const Q=1/(2*Math.sin(Math.PI*(2*stage+1)/(4*total)));
    let b0,b1,b2,a0,a1,a2;
    if(type==='lowpass'){
      const al=sw/(2*Q); b0=(1-cw)/2; b1=1-cw; b2=(1-cw)/2; a0=1+al; a1=-2*cw; a2=1-al;
    } else if(type==='highpass'){
      const al=sw/(2*Q); b0=(1+cw)/2; b1=-(1+cw); b2=(1+cw)/2; a0=1+al; a1=-2*cw; a2=1-al;
    } else if(type==='bandpass'){
      const al=sw*Math.sinh(Math.log(2)/2*0.7*w/sw);
      b0=sw/2; b1=0; b2=-sw/2; a0=1+al; a1=-2*cw; a2=1-al;
    } else { // notch
      const nQ=12*(1+stage), al=sw/(2*nQ);
      b0=1; b1=-2*cw; b2=1; a0=1+al; a1=-2*cw; a2=1-al;
    }
    return {b0:b0/a0,b1:b1/a0,b2:b2/a0,a1:a1/a0,a2:a2/a0};
  },

  // ── Spectral Subtraction (Overlap-Add) ──
  spectralSubtraction(input,sr,reductionPct,strength){
    const FRAME=2048, HOP=FRAME>>2, N=this.nextPow2(FRAME);
    const win=this.hannWindow(FRAME);
    const output=new Float32Array(input.length), norm=new Float32Array(input.length);
    const alpha=1+(reductionPct/100)*strength*0.5, beta=0.002;

    const noiseFrames=Math.max(5,Math.floor(input.length*0.05/HOP));
    const noiseMag=new Float32Array(N);
    for(let f=0;f<noiseFrames;f++){
      const re=new Float32Array(N),im=new Float32Array(N);
      for(let i=0;i<FRAME;i++) re[i]=(input[f*HOP+i]||0)*win[i];
      this.fft(re,im);
      for(let k=0;k<N;k++) noiseMag[k]+=Math.sqrt(re[k]*re[k]+im[k]*im[k]);
    }
    const smoothN=new Float32Array(N);
    for(let k=0;k<N;k++){
      let s=0,c=0; for(let j=Math.max(0,k-3);j<=Math.min(N-1,k+3);j++){s+=noiseMag[j];c++;}
      smoothN[k]=s/c/noiseFrames;
    }

    for(let pos=0;pos+FRAME<=input.length+HOP;pos+=HOP){
      const re=new Float32Array(N),im=new Float32Array(N);
      for(let i=0;i<FRAME;i++) re[i]=(pos+i<input.length?input[pos+i]:0)*win[i];
      this.fft(re,im);
      for(let k=0;k<N;k++){
        const mag=Math.sqrt(re[k]*re[k]+im[k]*im[k]);
        const phase=Math.atan2(im[k],re[k]);
        const clean=Math.max(mag-alpha*smoothN[k],beta*mag);
        const mask=mag>1e-10?Math.pow(clean/mag,1.3):0;
        re[k]=mag*mask*Math.cos(phase); im[k]=mag*mask*Math.sin(phase);
      }
      this.ifft(re,im);
      for(let i=0;i<FRAME;i++){
        if(pos+i<output.length){ output[pos+i]+=re[i]*win[i]; norm[pos+i]+=win[i]*win[i]; }
      }
    }
    for(let i=0;i<output.length;i++) output[i]=norm[i]>1e-8?output[i]/norm[i]:0;
    return output;
  },

  // ── Wiener Filter (MMSE) ──
  wienerFilter(input,sr,reductionPct,strength){
    const FRAME=2048,HOP=FRAME>>2,N=this.nextPow2(FRAME);
    const win=this.hannWindow(FRAME);
    const output=new Float32Array(input.length),norm=new Float32Array(input.length);
    const mu=(reductionPct/100)*strength*0.5;
    const noiseFrames=Math.max(5,Math.floor(input.length*0.05/HOP));
    const noisePow=new Float32Array(N);
    for(let f=0;f<noiseFrames;f++){
      const re=new Float32Array(N),im=new Float32Array(N);
      for(let i=0;i<FRAME;i++) re[i]=(input[f*HOP+i]||0)*win[i];
      this.fft(re,im);
      for(let k=0;k<N;k++) noisePow[k]+=re[k]*re[k]+im[k]*im[k];
    }
    for(let k=0;k<N;k++) noisePow[k]/=noiseFrames;
    for(let pos=0;pos+FRAME<=input.length+HOP;pos+=HOP){
      const re=new Float32Array(N),im=new Float32Array(N);
      for(let i=0;i<FRAME;i++) re[i]=(pos+i<input.length?input[pos+i]:0)*win[i];
      this.fft(re,im);
      for(let k=0;k<N;k++){
        const sp=re[k]*re[k]+im[k]*im[k];
        const H=sp>1e-10?Math.max(0,(sp-mu*noisePow[k])/sp):0;
        re[k]*=H; im[k]*=H;
      }
      this.ifft(re,im);
      for(let i=0;i<FRAME;i++){
        if(pos+i<output.length){ output[pos+i]+=re[i]*win[i]; norm[pos+i]+=win[i]*win[i]; }
      }
    }
    for(let i=0;i<output.length;i++) output[i]=norm[i]>1e-8?output[i]/norm[i]:0;
    return output;
  },

  calcSNR(buffer){
    const data=buffer.getChannelData(0), N=data.length;
    const nLen=Math.max(1,Math.floor(N*0.05));
    let np=0,sp=0;
    for(let i=0;i<nLen;i++) np+=data[i]*data[i];
    for(let i=0;i<N;i++) sp+=data[i]*data[i];
    np/=nLen; sp/=N;
    const snr=np>1e-12?10*Math.log10(sp/np):40;
    return parseFloat(Math.min(Math.max(snr,0),60).toFixed(1));
  },

  play(buffer,onEnd){
    if(!this.ctx) this.init();
    if(this.ctx.state==='suspended') this.ctx.resume();
    const src=this.ctx.createBufferSource();
    src.buffer=buffer; src.connect(this.ctx.destination); src.start();
    if(onEnd) src.onended=onEnd;
    return src;
  },

  stop(src){ try{if(src) src.stop();}catch(e){} },

  exportWAV(buffer){
    const nc=buffer.numberOfChannels,len=buffer.length,sr=buffer.sampleRate;
    const ab=new ArrayBuffer(44+len*nc*2), v=new DataView(ab);
    const ws=(o,s)=>{for(let i=0;i<s.length;i++) v.setUint8(o+i,s.charCodeAt(i));};
    ws(0,'RIFF'); v.setUint32(4,36+len*nc*2,true);
    ws(8,'WAVE'); ws(12,'fmt ');
    v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,nc,true);
    v.setUint32(24,sr,true); v.setUint32(28,sr*nc*2,true);
    v.setUint16(32,nc*2,true); v.setUint16(34,16,true);
    ws(36,'data'); v.setUint32(40,len*nc*2,true);
    let off=44;
    for(let i=0;i<len;i++) for(let ch=0;ch<nc;ch++){
      const s=Math.max(-1,Math.min(1,buffer.getChannelData(ch)[i]));
      v.setInt16(off,s<0?s*0x8000:s*0x7FFF,true); off+=2;
    }
    return new Blob([ab],{type:'audio/wav'});
  },

  downloadBlob(blob,filename){
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url; a.download=filename; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
};

// ══════════════════════════════════════════════
// VISUALIZER — high-DPI waveform + log spectrum
// ══════════════════════════════════════════════
const Visualizer = {
  drawWaveform(canvas, buffer, color='#00e5ff'){
    const dpr=window.devicePixelRatio||1;
    const W=canvas.offsetWidth||500, H=canvas.offsetHeight||150;
    canvas.width=W*dpr; canvas.height=H*dpr;
    canvas.style.width=W+'px'; canvas.style.height=H+'px';
    const ctx=canvas.getContext('2d'); ctx.scale(dpr,dpr);
    const bg=ctx.createLinearGradient(0,0,0,H);
    bg.addColorStop(0,'#080c10'); bg.addColorStop(1,'#0d1117');
    ctx.fillStyle=bg; ctx.fillRect(0,0,W,H);
    // grid
    ctx.strokeStyle='rgba(26,45,63,0.7)'; ctx.lineWidth=1;
    for(let g=1;g<4;g++){const y=H/4*g; ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke();}
    for(let g=1;g<8;g++){const x=W/8*g; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke();}
    const data=buffer.getChannelData(0), total=data.length, mid=H/2, spp=total/W;
    const minV=new Float32Array(W).fill(1), maxV=new Float32Array(W).fill(-1), rmsV=new Float32Array(W);
    for(let i=0;i<total;i++){
      const col=Math.min(W-1,Math.floor(i/spp)), v=data[i];
      if(v<minV[col]) minV[col]=v; if(v>maxV[col]) maxV[col]=v; rmsV[col]+=v*v;
    }
    for(let x=0;x<W;x++) rmsV[x]=Math.sqrt(rmsV[x]/spp);
    // envelope fill
    const eg=ctx.createLinearGradient(0,0,0,H);
    eg.addColorStop(0,color+'18'); eg.addColorStop(0.5,color+'44'); eg.addColorStop(1,color+'18');
    ctx.beginPath();
    for(let x=0;x<W;x++) ctx.lineTo(x,mid+maxV[x]*mid*0.88);
    for(let x=W-1;x>=0;x--) ctx.lineTo(x,mid+minV[x]*mid*0.88);
    ctx.closePath(); ctx.fillStyle=eg; ctx.fill();
    // rms fill
    const rg=ctx.createLinearGradient(0,0,0,H);
    rg.addColorStop(0,color+'44'); rg.addColorStop(0.5,color+'88'); rg.addColorStop(1,color+'44');
    ctx.beginPath();
    for(let x=0;x<W;x++) ctx.lineTo(x,mid-rmsV[x]*mid*0.82);
    for(let x=W-1;x>=0;x--) ctx.lineTo(x,mid+rmsV[x]*mid*0.82);
    ctx.closePath(); ctx.fillStyle=rg; ctx.fill();
    // peak lines
    ctx.strokeStyle=color; ctx.lineWidth=1.5; ctx.shadowBlur=8; ctx.shadowColor=color+'99';
    ctx.beginPath(); for(let x=0;x<W;x++){const y=mid+maxV[x]*mid*0.88; x===0?ctx.moveTo(x,y):ctx.lineTo(x,y);} ctx.stroke();
    ctx.beginPath(); for(let x=0;x<W;x++){const y=mid+minV[x]*mid*0.88; x===0?ctx.moveTo(x,y):ctx.lineTo(x,y);} ctx.stroke();
    ctx.shadowBlur=0;
    // zero line
    ctx.strokeStyle=color+'44'; ctx.lineWidth=1; ctx.setLineDash([4,4]);
    ctx.beginPath(); ctx.moveTo(0,mid); ctx.lineTo(W,mid); ctx.stroke(); ctx.setLineDash([]);
    // labels
    ctx.font='10px Space Mono'; ctx.fillStyle=color+'66'; ctx.textAlign='right';
    ctx.fillText(buffer.duration.toFixed(2)+'s',W-4,H-5);
  },

  drawSpectrum(canvas, buffer, color='#7c3aed'){
    const dpr=window.devicePixelRatio||1;
    const W=canvas.offsetWidth||500, H=canvas.offsetHeight||150;
    canvas.width=W*dpr; canvas.height=H*dpr;
    canvas.style.width=W+'px'; canvas.style.height=H+'px';
    const ctx=canvas.getContext('2d'); ctx.scale(dpr,dpr);
    ctx.fillStyle='#080c10'; ctx.fillRect(0,0,W,H);
    const data=buffer.getChannelData(0);
    const FFT_N=4096, win=AudioEngine.hannWindow(FFT_N), hop=FFT_N>>1;
    const avgMag=new Float32Array(FFT_N/2);
    let frames=0;
    for(let pos=0;pos+FFT_N<=data.length&&frames<20;pos+=hop){
      const re=new Float32Array(FFT_N),im=new Float32Array(FFT_N);
      for(let i=0;i<FFT_N;i++) re[i]=data[pos+i]*win[i];
      AudioEngine.fft(re,im);
      for(let k=1;k<FFT_N/2;k++) avgMag[k]+=Math.sqrt(re[k]*re[k]+im[k]*im[k]);
      frames++;
    }
    const halfN=FFT_N/2;
    let maxM=0; for(let k=1;k<halfN;k++) if(avgMag[k]>maxM) maxM=avgMag[k];
    for(let k=0;k<halfN;k++) avgMag[k]/=frames||1;
    const DB=-80;
    const magDB=new Float32Array(halfN);
    for(let k=1;k<halfN;k++) magDB[k]=maxM>0?Math.max(DB,20*Math.log10(avgMag[k]/maxM)):DB;
    // dB grid
    ctx.strokeStyle='rgba(26,45,63,0.6)'; ctx.lineWidth=1;
    [-60,-48,-36,-24,-12,0].forEach(db=>{
      const y=H-(db-DB)/(-DB)*H*0.88-H*0.06; if(y<0||y>H) return;
      ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke();
      ctx.fillStyle='rgba(74,96,112,0.6)'; ctx.font='9px Space Mono'; ctx.textAlign='left';
      ctx.fillText(db+'dB',3,y-2);
    });
    const nyq=buffer.sampleRate/2, logMin=Math.log10(20), logMax=Math.log10(nyq);
    const freqToX=f=>((Math.log10(Math.max(f,20))-logMin)/(logMax-logMin))*W;
    const xToFreq=x=>Math.pow(10,logMin+(x/W)*(logMax-logMin));
    const smooth=new Float32Array(W);
    for(let x=0;x<W;x++){
      const freq=xToFreq(x), k=Math.round(freq/nyq*(halfN-1));
      let s=0,c=0;
      for(let j=Math.max(1,k-2);j<=Math.min(halfN-1,k+2);j++){s+=magDB[j];c++;}
      smooth[x]=(c>0?s/c:DB-DB)/(-DB);
    }
    const fg=ctx.createLinearGradient(0,0,0,H);
    fg.addColorStop(0,color+'cc'); fg.addColorStop(0.6,color+'66'); fg.addColorStop(1,color+'11');
    ctx.beginPath(); ctx.moveTo(0,H);
    for(let x=0;x<W;x++) ctx.lineTo(x,H-Math.max(0,smooth[x])*H*0.88-H*0.06);
    ctx.lineTo(W,H); ctx.closePath(); ctx.fillStyle=fg; ctx.fill();
    ctx.beginPath(); ctx.strokeStyle=color; ctx.lineWidth=2; ctx.shadowBlur=8; ctx.shadowColor=color+'88';
    for(let x=0;x<W;x++){const y=H-Math.max(0,smooth[x])*H*0.88-H*0.06; x===0?ctx.moveTo(x,y):ctx.lineTo(x,y);}
    ctx.stroke(); ctx.shadowBlur=0;
    [[50,'50'],[100,'100'],[200,'200'],[500,'500'],[1000,'1k'],[2000,'2k'],[5000,'5k'],[10000,'10k']].forEach(([f,l])=>{
      if(f>=nyq) return; const x=freqToX(f);
      ctx.strokeStyle='rgba(74,96,112,0.2)'; ctx.setLineDash([2,4]);
      ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H-16); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle=color+'bb'; ctx.font='9px Space Mono'; ctx.textAlign='center';
      ctx.fillText(l,x,H-4);
    });
  }
};

// ══ ANIMATED LIVE WAVEFORM ══
const AnimWave = {
  raf: null,
  analyser: null,
  source: null,
  playing: false,
  startTime: 0,
  pauseOffset: 0,
  buffer: null,
  peakData: null,

  setup(buffer) {
    this.buffer = buffer;
    this.playing = false;
    this.pauseOffset = 0;
    // Pre-compute peaks for fast rendering
    const data = buffer.getChannelData(0);
    const canvas = document.getElementById('animWaveCanvas');
    const W = canvas.offsetWidth || 800;
    const spp = data.length / W;
    this.peakData = { min: new Float32Array(W), max: new Float32Array(W) };
    this.peakData.min.fill(1); this.peakData.max.fill(-1);
    for (let i = 0; i < data.length; i++) {
      const col = Math.min(W-1, Math.floor(i / spp)), v = data[i];
      if (v < this.peakData.min[col]) this.peakData.min[col] = v;
      if (v > this.peakData.max[col]) this.peakData.max[col] = v;
    }
    this.drawStatic(0);
  },

  drawStatic(progress) {
    const canvas = document.getElementById('animWaveCanvas');
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.offsetWidth || 800;
    const H = canvas.offsetHeight || 90;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
    // BG
    ctx.fillStyle = '#080c10'; ctx.fillRect(0, 0, W, H);
    const mid = H / 2;
    const peaks = this.peakData;
    if (!peaks) return;
    const playedX = Math.floor(progress * W);
    for (let x = 0; x < W; x++) {
      const isPlayed = x <= playedX;
      const color = isPlayed ? '#00e5ff' : '#1a3d52';
      const maxY = mid + peaks.max[x] * mid * 0.88;
      const minY = mid + peaks.min[x] * mid * 0.88;
      ctx.fillStyle = color + (isPlayed ? 'cc' : '88');
      ctx.fillRect(x, maxY, 1, Math.max(1, minY - maxY));
    }
    // played glow overlay
    if (playedX > 0) {
      const grad = ctx.createLinearGradient(0, 0, playedX, 0);
      grad.addColorStop(0, 'rgba(0,229,255,0.04)');
      grad.addColorStop(1, 'rgba(0,229,255,0.1)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, playedX, H);
    }
    // Playhead line
    if (playedX > 0 && playedX < W) {
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 2;
      ctx.shadowBlur = 10; ctx.shadowColor = '#00e5ff';
      ctx.beginPath(); ctx.moveTo(playedX, 0); ctx.lineTo(playedX, H); ctx.stroke();
      ctx.shadowBlur = 0;
    }
    // Update DOM playhead
    const ph = document.getElementById('playhead');
    if (ph) { ph.style.left = (progress * 100) + '%'; ph.style.display = progress > 0 ? 'block' : 'none'; }
  },

  animate() {
    if (!this.playing || !this.buffer) return;
    const elapsed = (AudioEngine.ctx.currentTime - this.startTime) + this.pauseOffset;
    const progress = Math.min(elapsed / this.buffer.duration, 1);
    this.drawStatic(progress);
    // Update time display
    const cur = document.getElementById('playCurrentTime');
    const tot = document.getElementById('playTotalTime');
    if (cur) cur.textContent = formatTime(elapsed);
    if (tot) tot.textContent = formatTime(this.buffer.duration);
    if (progress >= 1) { this.playing = false; this.pauseOffset = 0; updatePlayBtn(false); return; }
    this.raf = requestAnimationFrame(() => this.animate());
  },

  play() {
    if (!this.buffer) return;
    if (!AudioEngine.ctx) AudioEngine.init();
    if (AudioEngine.ctx.state === 'suspended') AudioEngine.ctx.resume();
    const src = AudioEngine.ctx.createBufferSource();
    src.buffer = this.buffer;
    // Connect to analyser if available
    src.connect(AudioEngine.ctx.destination);
    src.start(0, this.pauseOffset);
    this.source = src;
    this.startTime = AudioEngine.ctx.currentTime;
    this.playing = true;
    src.onended = () => {
      if (this.playing) { this.playing = false; this.pauseOffset = 0; updatePlayBtn(false); this.drawStatic(0); }
    };
    cancelAnimationFrame(this.raf);
    this.animate();
  },

  pause() {
    if (!this.playing) return;
    this.pauseOffset += AudioEngine.ctx.currentTime - this.startTime;
    AudioEngine.stop(this.source);
    this.playing = false;
    cancelAnimationFrame(this.raf);
  },

  seek(progress) {
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.pauseOffset = progress * (this.buffer ? this.buffer.duration : 0);
    this.drawStatic(progress);
    const cur = document.getElementById('playCurrentTime');
    if (cur) cur.textContent = formatTime(this.pauseOffset);
    if (wasPlaying) this.play();
  }
};

function updatePlayBtn(playing) {
  const btn = document.getElementById('mainPlayBtn');
  if (!btn) return;
  btn.innerHTML = playing
    ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`
    : `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21"/></svg>`;
}

function formatTime(sec) {
  if (!isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return m + ':' + String(s).padStart(2, '0');
}

// Hero animated wave
function startHeroWave() {
  const canvas = document.getElementById('heroWaveCanvas');
  if (!canvas) return;
  let t = 0;
  function draw() {
    const W = canvas.offsetWidth || 500, H = 60;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, 'rgba(0,229,255,0)');
    grad.addColorStop(0.3, 'rgba(0,229,255,0.7)');
    grad.addColorStop(0.7, 'rgba(109,40,217,0.7)');
    grad.addColorStop(1, 'rgba(109,40,217,0)');
    ctx.strokeStyle = grad; ctx.lineWidth = 2; ctx.shadowBlur = 8; ctx.shadowColor = '#00e5ff66';
    ctx.beginPath();
    for (let x = 0; x < W; x++) {
      const y = H/2 + Math.sin(x*0.025 + t)*14 + Math.sin(x*0.05 + t*1.3)*7 + Math.sin(x*0.01 + t*0.7)*10;
      x===0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y);
    }
    ctx.stroke(); ctx.shadowBlur = 0;
    t += 0.04;
    requestAnimationFrame(draw);
  }
  draw();
}

// Nav logo mini waveform
function drawNavLogo() {
  const c = document.getElementById('navLogoCanvas');
  if (!c) return;
  const ctx = c.getContext('2d'), W=32, H=32;
  ctx.clearRect(0,0,W,H);
  const bars = [3,6,10,14,10,6,3,5,8,12,8,5,3];
  const barW = 2, gap = (W - bars.length*(barW)) / (bars.length+1);
  bars.forEach((h,i) => {
    const x = gap + i*(barW+gap), y = (H-h)/2;
    const grad = ctx.createLinearGradient(0,y,0,y+h);
    grad.addColorStop(0,'#00e5ff'); grad.addColorStop(1,'#6d28d9');
    ctx.fillStyle=grad; ctx.beginPath();
    ctx.roundRect(x,y,barW,h,1); ctx.fill();
  });
}

// Processing overlay wave
function animProcWave() {
  const c = document.getElementById('procWaveCanvas'); if(!c) return;
  let t=0;
  function draw(){
    if(!document.getElementById('processingOverlay') || document.getElementById('processingOverlay').style.display==='none') return;
    const W=200,H=60; c.width=W; c.height=H;
    const ctx=c.getContext('2d'); ctx.clearRect(0,0,W,H);
    ctx.strokeStyle='#00e5ff'; ctx.lineWidth=2; ctx.shadowBlur=6; ctx.shadowColor='#00e5ff';
    ctx.beginPath();
    for(let x=0;x<W;x++){
      const y=H/2+Math.sin(x*0.08+t)*10+Math.sin(x*0.2+t*2)*4;
      x===0?ctx.moveTo(x,y):ctx.lineTo(x,y);
    }
    ctx.stroke(); ctx.shadowBlur=0; t+=0.08;
    requestAnimationFrame(draw);
  }
  draw();
}
