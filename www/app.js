const FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const PRESETS = {
  flat:   [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass:   [8, 7, 5, 2, 0, 0, 1, 2, 3, 2],
  vocal:  [-2, -2, -1, 2, 5, 6, 4, 2, 0, -1],
  horek:  [10, 9, 6, 1, -2, -1, 2, 5, 6, 4],
  rock:   [5, 4, 2, -1, -2, 0, 3, 5, 6, 5],
  custom: JSON.parse(localStorage.getItem("de88_custom_eq") || "[0,0,0,0,0,0,0,0,0,0]")
};

let eqValues = [...PRESETS.flat];
let eqViewMode = "vertical";
let monoSum = false;
let dspEnabled = true;
let vizMode = "led";

let audioCtx, source, hpfNode, preampNode, bassNode, trebleNode, compNode, makeupNode, panNode, analyser, analyserL, analyserR, splitter, monoSumGain;
let eqFilters = [];
let playlist = [], currentIndex = -1;
let peakL = 0, peakR = 0;
let peakBars = new Array(64).fill(0);
let testOsc = null, testGain = null;

const el = (id) => document.getElementById(id);
const audioEl = el("audioEl");
const eqContainer = el("eqContainer");
const canvas = el("visualizer");
const ctx = canvas.getContext("2d");
const dbToGain = (db) => Math.pow(10, db / 20);

function setEqBand(i, val) {
  const clamped = Math.max(-12, Math.min(12, Math.round(val * 2) / 2));
  eqValues[i] = clamped;
  if (eqFilters[i]) eqFilters[i].gain.value = dspEnabled ? clamped : 0;
  const vEl = el(`eqVal${i}`);
  if (vEl) vEl.textContent = `${clamped > 0 ? "+" : ""}${clamped}`;
}

function renderEq() {
  eqContainer.innerHTML = "";
  if (eqViewMode === "vertical") {
    eqContainer.className = "eq-vertical-grid";
    FREQS.forEach((f, i) => {
      const col = document.createElement("div");
      col.className = "eq-v-col";
      const label = f >= 1000 ? `${f / 1000}k` : `${f}`;
      const v = eqValues[i];
      col.innerHTML = `
        <span class="eq-val" id="eqVal${i}">${v > 0 ? "+" : ""}${v}</span>
        <div class="v-slider-wrap"><input type="range" min="-12" max="12" step="0.5" value="${v}" /></div>
        <span class="eq-freq">${label}</span>
      `;
      col.querySelector("input").addEventListener("input", (e) => setEqBand(i, parseFloat(e.target.value)));
      eqContainer.appendChild(col);
    });
  } else {
    eqContainer.className = "eq-knob-grid";
    FREQS.forEach((f, i) => {
      const item = document.createElement("div");
      item.className = "knob-item";
      const label = f >= 1000 ? `${f / 1000}kHz` : `${f}Hz`;
      const v = eqValues[i];
      item.innerHTML = `
        <span class="eq-val" id="eqVal${i}">${v > 0 ? "+" : ""}${v}</span>
        <div class="knob-dial" style="transform: rotate(${(v / 12) * 135}deg);"></div>
        <span class="eq-freq">${label}</span>
      `;
      const dial = item.querySelector(".knob-dial");
      let startY = 0, startVal = 0;
      dial.addEventListener("pointerdown", (e) => {
        startY = e.clientY; startVal = eqValues[i];
        dial.setPointerCapture(e.pointerId);
        const moveH = (ev) => {
          setEqBand(i, startVal + (startY - ev.clientY) * 0.14);
          dial.style.transform = `rotate(${(eqValues[i] / 12) * 135}deg)`;
        };
        const upH = () => {
          dial.removeEventListener("pointermove", moveH);
          dial.removeEventListener("pointerup", upH);
        };
        dial.addEventListener("pointermove", moveH);
        dial.addEventListener("pointerup", upH);
      });
      eqContainer.appendChild(item);
    });
  }
}
renderEq();

function connectRouting() {
  if (!audioCtx || !panNode) return;
  panNode.disconnect();
  splitter.disconnect();
  if (monoSumGain) monoSumGain.disconnect();

  panNode.connect(analyser);
  analyser.connect(audioCtx.destination);

  if (monoSum) {
    monoSumGain = audioCtx.createGain();
    monoSumGain.gain.value = 0.5;
    panNode.connect(monoSumGain);
    monoSumGain.connect(analyserL);
    monoSumGain.connect(analyserR);
  } else {
    panNode.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);
  }
}

function initAudioGraph() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();

  hpfNode = audioCtx.createBiquadFilter(); hpfNode.type = "highpass";
  preampNode = audioCtx.createGain();
  bassNode = audioCtx.createBiquadFilter(); bassNode.type = "lowshelf"; bassNode.frequency.value = 80;
  trebleNode = audioCtx.createBiquadFilter(); trebleNode.type = "highshelf"; trebleNode.frequency.value = 10000;

  const qInit = parseFloat(el("eqQ").value);
  eqFilters = FREQS.map((freq, i) => {
    const f = audioCtx.createBiquadFilter();
    f.type = "peaking"; f.frequency.value = freq; f.Q.value = qInit; f.gain.value = eqValues[i];
    return f;
  });

  compNode = audioCtx.createDynamicsCompressor();
  makeupNode = audioCtx.createGain();
  panNode = audioCtx.createStereoPanner();

  analyser = audioCtx.createAnalyser(); analyser.fftSize = 256;
  splitter = audioCtx.createChannelSplitter(2);
  analyserL = audioCtx.createAnalyser(); analyserL.fftSize = 256;
  analyserR = audioCtx.createAnalyser(); analyserR.fftSize = 256;

  source = audioCtx.createMediaElementSource(audioEl);
  source.connect(hpfNode); hpfNode.connect(preampNode); preampNode.connect(bassNode); bassNode.connect(trebleNode);
  let last = trebleNode;
  eqFilters.forEach((f) => { last.connect(f); last = f; });
  last.connect(compNode); compNode.connect(makeupNode); makeupNode.connect(panNode);

  connectRouting();
  applyDspState();
  drawLoop();
}

function applyDspState() {
  if (!audioCtx) return;
  const qVal = parseFloat(el("eqQ").value);
  hpfNode.frequency.value = dspEnabled ? parseFloat(el("hpfFreq").value) : 20;
  preampNode.gain.value = dspEnabled ? dbToGain(parseFloat(el("preamp").value)) : 1;
  bassNode.gain.value = dspEnabled ? parseFloat(el("bassBoost").value) : 0;
  trebleNode.gain.value = dspEnabled ? parseFloat(el("trebleBoost").value) : 0;
  makeupNode.gain.value = dspEnabled ? dbToGain(parseFloat(el("makeupGain").value)) : 1;
  panNode.pan.value = dspEnabled ? (monoSum ? 0 : parseFloat(el("panBalance").value)) : 0;

  compNode.threshold.value = dspEnabled ? parseFloat(el("compThresh").value) : 0;
  compNode.ratio.value = dspEnabled ? parseFloat(el("compRatio").value) : 1;
  compNode.attack.value = parseFloat(el("compAttack").value) / 1000;
  compNode.release.value = parseFloat(el("compRelease").value) / 1000;

  eqFilters.forEach((f, i) => { f.Q.value = qVal; f.gain.value = dspEnabled ? eqValues[i] : 0; });
}

const bindSlider = (id, labelId, suffix, fn) => {
  el(id).addEventListener("input", () => {
    const v = el(id).value;
    el(labelId).textContent = fn ? fn(v) : `${v}${suffix}`;
    applyDspState();
  });
};
bindSlider("hpfFreq", "valHpf", " Hz");
bindSlider("panBalance", "valPan", "", (v) => Number(v).toFixed(1));
bindSlider("bassBoost", "valBass", " dB");
bindSlider("trebleBoost", "valTreble", " dB");
bindSlider("preamp", "valPreamp", " dB");
bindSlider("makeupGain", "valMakeup", " dB");
bindSlider("compThresh", "valThresh", " dB");
bindSlider("compRatio", "valRatio", "", (v) => `${v}:1`);
bindSlider("compAttack", "valAttack", " ms");
bindSlider("compRelease", "valRelease", " ms");
bindSlider("eqQ", "valEqQ", "", (v) => Number(v).toFixed(1));

el("btnMono").addEventListener("click", () => {
  monoSum = !monoSum;
  el("btnMono").textContent = monoSum ? "MONO ON" : "MONO OFF";
  el("btnMono").classList.toggle("active", monoSum);
  connectRouting(); applyDspState();
});

el("btnBypass").addEventListener("click", () => {
  dspEnabled = !dspEnabled;
  el("btnBypass").textContent = dspEnabled ? "DSP ON" : "BYPASS";
  el("btnBypass").classList.toggle("active", dspEnabled);
  applyDspState();
});

el("btnTestTone").addEventListener("click", () => {
  initAudioGraph(); audioCtx.resume();
  if (testOsc) {
    testOsc.stop(); testOsc = null;
    el("btnTestTone").textContent = "Tes Nada";
    el("trackName").textContent = "Tes nada berhenti";
    return;
  }
  audioEl.pause(); el("btnPlay").textContent = "Play";
  testOsc = audioCtx.createOscillator(); testGain = audioCtx.createGain();
  testOsc.type = "sawtooth"; testOsc.frequency.value = 110; testGain.gain.value = 0.16;
  testOsc.connect(testGain); testGain.connect(hpfNode); testOsc.start();
  el("btnTestTone").textContent = "Stop Nada";
  el("trackName").textContent = "Tes Nada 110Hz (Aktif)";
});

function updateMediaSession(title) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title, artist: "DE88 DSP Audio Mobile", album: "Doddi Elektronik88" });
  navigator.mediaSession.setActionHandler("play", () => { if (audioCtx) audioCtx.resume(); audioEl.play(); el("btnPlay").textContent = "Pause"; });
  navigator.mediaSession.setActionHandler("pause", () => { audioEl.pause(); el("btnPlay").textContent = "Play"; });
  navigator.mediaSession.setActionHandler("previoustrack", () => loadTrack(currentIndex - 1));
  navigator.mediaSession.setActionHandler("nexttrack", () => loadTrack(currentIndex + 1));
}

function loadTrack(idx) {
  if (!playlist.length) return;
  if (testOsc) { testOsc.stop(); testOsc = null; el("btnTestTone").textContent = "Tes Nada"; }
  currentIndex = (idx + playlist.length) % playlist.length;
  const file = playlist[currentIndex];
  audioEl.src = URL.createObjectURL(file);
  const clean = file.name.replace(/\.[^/.]+$/, "");
  el("trackName").textContent = `${currentIndex + 1}/${playlist.length} • ${clean}`;
  el("playlistCount").textContent = `${playlist.length} lagu`;
  initAudioGraph(); audioCtx.resume(); audioEl.play().catch(() => {});
  el("btnPlay").textContent = "Pause"; updateMediaSession(clean);
}

el("audioFile").addEventListener("change", (e) => { playlist = Array.from(e.target.files); if (playlist.length) loadTrack(0); });
el("btnPlay").addEventListener("click", () => {
  if (!audioEl.src) { alert("Pilih lagu atau klik 'Tes Nada'."); return; }
  initAudioGraph();
  if (audioEl.paused) { audioCtx.resume(); audioEl.play(); el("btnPlay").textContent = "Pause"; }
  else { audioEl.pause(); el("btnPlay").textContent = "Play"; }
});
el("btnPrev").addEventListener("click", () => loadTrack(currentIndex - 1));
el("btnNext").addEventListener("click", () => loadTrack(currentIndex + 1));
audioEl.addEventListener("ended", () => { if (playlist.length) loadTrack(currentIndex + 1); });

document.querySelectorAll("#vizSwitch .mode-btn").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("#vizSwitch .mode-btn").forEach((x) => x.classList.remove("active"));
  b.classList.add("active"); vizMode = b.dataset.viz;
}));
el("btnEqVertical").addEventListener("click", () => { eqViewMode = "vertical"; el("btnEqVertical").classList.add("active"); el("btnEqKnob").classList.remove("active"); renderEq(); });
el("btnEqKnob").addEventListener("click", () => { eqViewMode = "knob"; el("btnEqKnob").classList.add("active"); el("btnEqVertical").classList.remove("active"); renderEq(); });

document.querySelectorAll(".preset-btn").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll(".preset-btn").forEach((x) => x.classList.remove("active"));
  b.classList.add("active");
  PRESETS[b.dataset.preset].forEach((v, i) => setEqBand(i, v));
  renderEq();
}));

el("btnSavePreset").addEventListener("click", () => { PRESETS.custom = [...eqValues]; localStorage.setItem("de88_custom_eq", JSON.stringify(eqValues)); alert("Preset Custom DE88 tersimpan!"); });
el("btnResetEq").addEventListener("click", () => document.querySelector('[data-preset="flat"]').click());

el("btnExport").addEventListener("click", () => {
  const data = { brand: "DE88 DSP PRO", eq: eqValues, q: parseFloat(el("eqQ").value), hpf: parseFloat(el("hpfFreq").value), bass: parseFloat(el("bassBoost").value), treble: parseFloat(el("trebleBoost").value), preamp: parseFloat(el("preamp").value), makeup: parseFloat(el("makeupGain").value), thresh: parseFloat(el("compThresh").value), ratio: parseFloat(el("compRatio").value), attack: parseFloat(el("compAttack").value), release: parseFloat(el("compRelease").value) };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "de88-dsp-preset.json"; a.click();
});

el("importJson").addEventListener("change", async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const d = JSON.parse(await file.text());
    if (Array.isArray(d.eq) && d.eq.length === 10) { d.eq.forEach((v, i) => setEqBand(i, v)); renderEq(); }
    const setS = (id, lbl, val, fmt) => { if (val !== undefined) { el(id).value = val; el(lbl).textContent = fmt(val); } };
    setS("eqQ", "valEqQ", d.q, (v) => Number(v).toFixed(1));
    setS("hpfFreq", "valHpf", d.hpf, (v) => `${v} Hz`);
    setS("bassBoost", "valBass", d.bass, (v) => `${v} dB`);
    setS("trebleBoost", "valTreble", d.treble, (v) => `${v} dB`);
    setS("preamp", "valPreamp", d.preamp, (v) => `${v} dB`);
    setS("makeupGain", "valMakeup", d.makeup, (v) => `${v} dB`);
    setS("compThresh", "valThresh", d.thresh, (v) => `${v} dB`);
    setS("compRatio", "valRatio", d.ratio, (v) => `${v}:1`);
    setS("compAttack", "valAttack", d.attack, (v) => `${v} ms`);
    setS("compRelease", "valRelease", d.release, (v) => `${v} ms`);
    applyDspState(); alert("Preset JSON berhasil di-import!");
  } catch { alert("File JSON tidak valid."); }
});

const fmtTime = (s) => isNaN(s) ? "00:00" : `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
audioEl.addEventListener("timeupdate", () => {
  if (audioEl.duration) {
    el("seekBar").value = (audioEl.currentTime / audioEl.duration) * 100;
    el("timeDisplay").textContent = `${fmtTime(audioEl.currentTime)} / ${fmtTime(audioEl.duration)}`;
  }
});
el("seekBar").addEventListener("input", () => { if (audioEl.duration) audioEl.currentTime = (el("seekBar").value / 100) * audioEl.duration; });

function getRms(an) {
  const arr = new Uint8Array(an.fftSize); an.getByteTimeDomainData(arr);
  let sum = 0; for (let i = 0; i < arr.length; i++) { const v = (arr[i] - 128) / 128; sum += v * v; }
  return Math.sqrt(sum / arr.length);
}

function updateVuRack() {
  const rmsL = analyserL ? getRms(analyserL) : 0;
  const rmsR = analyserR ? getRms(analyserR) : 0;
  const dbL = rmsL > 1e-4 ? 20 * Math.log10(rmsL) : -60;
  const dbR = rmsR > 1e-4 ? 20 * Math.log10(rmsR) : -60;

  const pctL = Math.max(0, Math.min(100, ((dbL + 42) / 45) * 100));
  const pctR = Math.max(0, Math.min(100, ((dbR + 42) / 45) * 100));

  peakL = pctL > peakL ? pctL : Math.max(0, peakL - 0.9);
  peakR = pctR > peakR ? pctR : Math.max(0, peakR - 0.9);

  el("vuFillL").style.width = `${pctL}%`;
  el("vuFillR").style.width = `${pctR}%`;
  el("vuPeakL").style.left = `${peakL}%`;
  el("vuPeakR").style.left = `${peakR}%`;
  el("vuDbL").textContent = dbL <= -59 ? "-∞" : `${dbL.toFixed(1)}`;
  el("vuDbR").textContent = dbR <= -59 ? "-∞" : `${dbR.toFixed(1)}`;
}

function drawLedBars(data) {
  const w = canvas.width, h = canvas.height, bars = 36, step = Math.floor(data.length / bars);
  const bw = (w - 20) / bars, segs = 16, segH = (h - 14) / segs;
  for (let i = 0; i < bars; i++) {
    const val = data[i * step] / 255, activeSegs = Math.round(val * segs);
    peakBars[i] = val > peakBars[i] ? val : Math.max(0, peakBars[i] - 0.015);
    const peakSeg = Math.round(peakBars[i] * segs), x = 10 + i * bw;
    for (let s = 0; s < activeSegs; s++) {
      const y = h - 6 - (s + 1) * segH;
      ctx.fillStyle = !dspEnabled ? "#4f5b6e" : (s < 9 ? "#00e676" : (s < 13 ? "#ffea00" : "#ff1744"));
      ctx.fillRect(x + 1, y, bw - 3, segH - 2);
    }
    if (peakSeg > 0 && dspEnabled) { ctx.fillStyle = "#ffffff"; ctx.fillRect(x + 1, h - 6 - peakSeg * segH, bw - 3, 2); }
  }
}

function drawMirror(data) {
  const w = canvas.width, h = canvas.height, bars = 40, bw = w / bars, mid = h / 2;
  for (let i = 0; i < bars; i++) {
    const v = (data[i] / 255) * (h * 0.45);
    ctx.fillStyle = dspEnabled ? `hsl(${(i / bars) * 300 + 180}, 100%, 55%)` : "#5b6577";
    ctx.fillRect(i * bw + 1, mid - v, bw - 2, v * 2);
  }
}

function drawWave() {
  const w = canvas.width, h = canvas.height, wave = new Uint8Array(analyser.fftSize);
  analyser.getByteTimeDomainData(wave);
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, "#00e5ff"); grad.addColorStop(0.5, "#00e676"); grad.addColorStop(1, "#ff4081");
  ctx.lineWidth = 2.5; ctx.strokeStyle = dspEnabled ? grad : "#6c788c"; ctx.beginPath();
  const slice = w / wave.length;
  for (let i = 0; i < wave.length; i++) { const y = (wave[i] / 128) * (h / 2); if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * slice, y); }
  ctx.stroke();
}

function drawCircle(data) {
  const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2, r = 38, count = 48;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2, len = (data[i] / 255) * 48;
    ctx.strokeStyle = dspEnabled ? `hsl(${(i / count) * 360}, 100%, 55%)` : "#5b6577";
    ctx.lineWidth = 3; ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    ctx.lineTo(cx + Math.cos(a) * (r + len), cy + Math.sin(a) * (r + len));
    ctx.stroke();
  }
  ctx.fillStyle = "#00e5ff"; ctx.font = "bold 13px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("DE88", cx, cy);
}

function drawLoop() {
  requestAnimationFrame(drawLoop);
  updateVuRack();
  const data = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(data);
  ctx.fillStyle = "#070a0f"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (vizMode === "led") drawLedBars(data);
  else if (vizMode === "mirror") drawMirror(data);
  else if (vizMode === "wave") drawWave();
  else if (vizMode === "circle") drawCircle(data);
}
