"use strict";

(() => {
  const strings = [
    { name: "E", midi: 64 }, { name: "B", midi: 59 }, { name: "G", midi: 55 },
    { name: "D", midi: 50 }, { name: "A", midi: 45 }, { name: "E", midi: 40 }
  ];
  const symbols = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  const stringOrdinals = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
  const allStrings = strings.map((_, i) => i);
  const storageKey = "ladograf.settings.v1";
  const byId = id => document.getElementById(id);
  const board = byId("fretboard");
  const fretCard = byId("fret-card");
  const tempo = byId("tempo");
  const play = byId("play");
  const beatDots = byId("beat-dots");
  const announcement = byId("announcement");

  function loadSettings() {
    try { return JSON.parse(localStorage.getItem(storageKey)) || {}; }
    catch { return {}; }
  }
  const saved = loadSettings();
  const savedStrings = Array.isArray(saved.strings) ? saved.strings.filter(i => allStrings.includes(i)) : [];
  const selected = new Set(savedStrings.length ? savedStrings : allStrings);
  const beatsPerBar = 4;
  const minBpm = Number(tempo.min);
  const maxBpm = Number(tempo.max);
  const legacyInterval = Number.isInteger(saved.interval) && saved.interval >= 2 && saved.interval <= 12
    ? saved.interval : 4;
  const savedBpm = Number.isInteger(saved.bpm)
    ? saved.bpm : Math.round(60 * beatsPerBar / legacyInterval);
  let bpm = Math.min(maxBpm, Math.max(minBpm, savedBpm));
  function saveSettings() {
    try { localStorage.setItem(storageKey, JSON.stringify({ strings: [...selected], bpm })); }
    catch { /* The trainer also works when browser storage is unavailable. */ }
  }

  let phase = "idle";
  let currentTarget = null;
  let nextTarget = null;
  let beatsPlayed = 0;
  let nextBeatAt = null;
  let remainingBeats = 1; // One warm-up beat before the four-beat count-in.
  let warmupVoice = null;
  const schedulerIntervalMs = 25;
  let timer = null;
  let audioContext;
  let useAudioClock = false;
  let scheduledVoices = null;
  const sounding = new Set();

  function beatLengthMs() { return 60000 / bpm; }
  function clockMs() {
    const wall = performance.now();
    const audio = (audioContext?.currentTime ?? 0) * 1000;
    const running = audioContext?.state === "running";
    if (running !== useAudioClock) {
      // Transfer the remaining fraction of the beat between the two clock domains.
      if (nextBeatAt !== null) nextBeatAt += running ? audio - wall : wall - audio;
      useAudioClock = running;
      if (!running) stopAudio();
    }
    return running ? audio : wall;
  }
  function cancelScheduledBeat() {
    for (const oscillator of scheduledVoices ?? []) oscillator.stop();
    scheduledVoices = null;
  }
  async function enableAudio() {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!audioContext) {
        audioContext = new Audio({ latencyHint: "interactive" });
        audioContext.onstatechange = clockMs;
      }
      if (audioContext.state !== "running") await audioContext.resume();
    } catch {
      if (phase === "running" && audioContext?.state !== "running") {
        announcement.textContent = "Audio is unavailable. Follow the highlighted notes on the fretboard.";
      }
    }
  }
  function startOscillator(at, frequency, gain) {
    const oscillator = audioContext.createOscillator();
    oscillator.frequency.value = frequency;
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
      sounding.delete(oscillator);
    };
    sounding.add(oscillator);
    oscillator.start(at);
    return oscillator;
  }
  function tone(at, frequency, duration, peak, sustain = 0) {
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(.00001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + .003);
    if (sustain > 0) gain.gain.exponentialRampToValueAtTime(sustain, at + duration * .85);
    gain.gain.exponentialRampToValueAtTime(.00001, at + duration);
    const oscillator = startOscillator(at, frequency, gain);
    oscillator.stop(at + duration);
    return oscillator;
  }
  function isNoteBeat(index) {
    return index > 0 && index % beatsPerBar === 0;
  }
  function scheduleBeat(at, index) {
    if (!isNoteBeat(index)) return [tone(at, index === 0 ? 1560 : 1120, .045, .26)];

    const voices = [];
    const { midi } = nextTarget;
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const duration = 2 * beatLengthMs() / 1000;
    for (let harmonic = 1; harmonic <= 12; harmonic++) {
      if (frequency * harmonic >= audioContext.sampleRate / 2) break;
      const peak = .32 * Math.abs(Math.sin(harmonic * Math.PI * .19)) / harmonic ** 1.24;
      const sustain = Math.max(.00002, peak * .3 ** Math.sqrt(harmonic));
      voices.push(tone(at, frequency * harmonic, duration, peak, sustain));
    }
    return voices;
  }

  function placeOnRandomString(note) {
    const choices = [...selected];
    const string = choices[Math.floor(Math.random() * choices.length)];
    const openMidi = strings[string].midi;
    const fret = (note - (openMidi % 12) + 12) % 12 || 12;
    return { note, string, fret, midi: openMidi + fret };
  }
  function chooseTarget(previous) {
    const note = previous === null
      ? Math.floor(Math.random() * symbols.length)
      : (previous.note + 1 + Math.floor(Math.random() * (symbols.length - 1))) % symbols.length;
    return placeOnRandomString(note);
  }
  function targetStringText() {
    return nextTarget ? stringOrdinals[nextTarget.string] + " string" : "";
  }
  function nextPrompt() {
    return "Next note: " + symbols[nextTarget.note] + ", " + targetStringText() + ".";
  }
  function drawBoard() {
    const target = currentTarget && selected.has(currentTarget.string) ? currentTarget : null;
    const symbol = target ? symbols[target.note] : "";
    if (fretCard.open) graphics.board(board, strings, selected, target, symbol);
    board.setAttribute("aria-label", target
      ? symbol + ". String " + (target.string + 1) + ", fret " + target.fret
      : "Guitar fretboard");
  }
  function renderSession() {
    const running = phase === "running";
    byId("next-note-label").textContent = nextTarget ? "Next note" : "";
    if (nextTarget) byId("note-name").textContent = symbols[nextTarget.note];
    byId("note-string").textContent = targetStringText();
    byId("play-label").textContent = running ? "Pause" : "Start";
    graphics.icon(play.querySelector("[data-icon]"), running ? "pause" : "play");
    drawBoard();
  }
  function updateTempo() {
    tempo.value = bpm;
    byId("tempo-value").textContent = bpm + " BPM";
    tempo.setAttribute("aria-valuetext", bpm + " beats per minute");
    tempo.style.setProperty("--fill", (100 * (bpm - minBpm) / (maxBpm - minBpm)) + "%");
  }
  function updateStrings() {
    [...byId("strings").children].forEach((button, i) => {
      button.setAttribute("aria-pressed", String(selected.has(i)));
      const last = selected.has(i) && selected.size === 1;
      button.setAttribute("aria-disabled", String(last));
      button.title = last ? "Keep at least one string selected" : button.getAttribute("aria-label");
    });
  }
  function advance(now) {
    if (nextBeatAt === null) return;
    const canPlay = useAudioClock;
    const interval = beatLengthMs();
    let lastBeat = 0;
    let revealed = false;

    // Advance on the original beat grid. Only the newest, still timely beat can sound.
    while (nextBeatAt <= now) {
      if (canPlay && scheduledVoices === null && now - nextBeatAt < schedulerIntervalMs) {
        scheduleBeat(audioContext.currentTime, beatsPlayed);
      }
      if (isNoteBeat(beatsPlayed)) {
        currentTarget = nextTarget;
        nextTarget = chooseTarget(currentTarget);
        revealed = true;
      }
      lastBeat = beatsPlayed % beatsPerBar + 1;
      beatsPlayed++;
      nextBeatAt += interval;
      scheduledVoices = null;
      warmupVoice = null;
    }
    if (canPlay) {
      const at = nextBeatAt / 1000;
      if (beatsPlayed === 0 && !warmupVoice) {
        const gain = audioContext.createGain();
        gain.gain.value = .0001; // -80 dBFS during the empty warm-up beat.
        warmupVoice = startOscillator(audioContext.currentTime, 180, gain);
        warmupVoice.stop(at);
      }
      if (scheduledVoices === null && nextBeatAt - now <= 100) {
        scheduledVoices = scheduleBeat(at, beatsPlayed);
      }
    }
    if (lastBeat) {
      for (let i = 0; i < beatDots.children.length; i++) {
        beatDots.children[i].classList.toggle("active", i + 1 === lastBeat);
      }
      beatDots.setAttribute("aria-label", "Beat " + lastBeat + " of " + beatsPerBar);
    }
    if (revealed) {
      renderSession();
      const answer = fretCard.open ? board.getAttribute("aria-label") + ". " : "";
      announcement.textContent = answer + nextPrompt();
    }
  }
  function stopAudio() {
    for (const oscillator of sounding) oscillator.stop();
    scheduledVoices = null;
    warmupVoice = null;
  }
  function pause() {
    if (phase !== "running") return;
    const now = clockMs();
    advance(now);
    if (nextBeatAt !== null) remainingBeats = (nextBeatAt - now) / beatLengthMs();
    nextBeatAt = null;
    phase = "paused";
    clearInterval(timer);
    stopAudio();
    renderSession();
    announcement.textContent = "";
  }
  function toggleTraining() {
    if (phase === "running") { pause(); return; }
    if (nextTarget === null) nextTarget = chooseTarget(null);
    phase = "running";
    renderSession();
    announcement.textContent = nextPrompt();
    // Permission may stay pending. Keep the visual session running while audio is unavailable.
    enableAudio();
    const now = clockMs();
    nextBeatAt = now + remainingBeats * beatLengthMs();
    advance(now);
    timer = setInterval(() => advance(clockMs()), schedulerIntervalMs);
  }

  document.querySelectorAll("[data-icon]").forEach(host => graphics.icon(host, host.dataset.icon));
  strings.forEach((s, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", "String " + (i + 1) + ", " + s.name);
    button.append(String(i + 1));
    const pitch = document.createElement("small");
    pitch.textContent = s.name;
    button.appendChild(pitch);
    button.addEventListener("click", () => {
      if (selected.has(i) && selected.size === 1) {
        announcement.textContent = "Keep at least one string selected.";
        return;
      }
      advance(clockMs());
      cancelScheduledBeat();
      if (selected.has(i)) selected.delete(i);
      else selected.add(i);
      if (nextTarget && !selected.has(nextTarget.string)) {
        nextTarget = placeOnRandomString(nextTarget.note);
        announcement.textContent = nextPrompt();
      }
      updateStrings();
      renderSession();
      saveSettings();
    });
    byId("strings").appendChild(button);
  });
  tempo.addEventListener("input", () => {
    const now = clockMs();
    advance(now);
    cancelScheduledBeat();
    const left = nextBeatAt === null ? remainingBeats : (nextBeatAt - now) / beatLengthMs();
    bpm = Number(tempo.value);
    if (nextBeatAt !== null) {
      nextBeatAt = now + left * beatLengthMs();
      if (warmupVoice) warmupVoice.stop(nextBeatAt / 1000);
    }
    updateTempo();
    saveSettings();
  });
  play.addEventListener("pointerdown", enableAudio, { once: true });
  play.addEventListener("click", toggleTraining);
  fretCard.addEventListener("toggle", () => { if (fretCard.open) drawBoard(); });
  document.addEventListener("keydown", event => {
    if (event.code !== "Space" || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest("button, a, input, summary, [contenteditable=true]")) return;
    event.preventDefault();
    if (!event.repeat) toggleTraining();
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  updateStrings();
  updateTempo();
  renderSession();
  new ResizeObserver(drawBoard).observe(board);
  const wave = byId("wave");
  new ResizeObserver(() => graphics.wave(wave)).observe(wave);
})();
