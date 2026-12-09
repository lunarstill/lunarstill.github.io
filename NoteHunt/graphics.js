"use strict";

const graphics = (() => {
  function surface(canvas) {
    const { width, height } = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const pixelsWide = Math.round(width * ratio);
    const pixelsHigh = Math.round(height * ratio);
    if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
  }

  const paths = {
    play: "M6 3.8Q6 2.7 7.3 3.4l13 7.7q1.6.9 0 1.8l-13 7.7q-1.3.8-1.3-.5z",
    pause: "M5 4h5v16H5z M14 4h5v16h-5z",
    strings: "M3 5h18 M3 12h18 M3 19h18 M7 3v4 M16 10v4 M10 17v4",
    tempo: "M5 20l5.2-16h3.5L19 20z M8.7 16h6.7 M12 14l6.3-8 M18 6l1.2-1.4"
  };
  function icon(host, name) {
    const canvas = host.querySelector("canvas") || document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    if (!canvas.parentNode) host.appendChild(canvas);
    canvas.width = canvas.height = 72;
    const ctx = canvas.getContext("2d");
    ctx.scale(3, 3);
    ctx.fillStyle = ctx.strokeStyle = getComputedStyle(host).color;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.lineWidth = 1.55;
    const shape = new Path2D(paths[name]);
    if (name === "play" || name === "pause") ctx.fill(shape);
    else ctx.stroke(shape);
  }

  function wave(canvas) {
    const { ctx, width, height } = surface(canvas);
    if (!width || !height) return;
    const left = width * .12;
    const span = width * .76;
    const center = height * .53;
    function point(t, strand) {
      const envelope = Math.sin(Math.PI * t) ** 1.5;
      const angle = t * Math.PI * 3.65 - .8;
      const curve = Math.sin(angle + strand * 2.05) * .79
        + Math.sin(angle * 1.85 - strand * 2.5) * .18 + strand * .48;
      const leftLift = t < .5 ? height * .07 * (1 + Math.cos(2 * Math.PI * t)) : 0;
      return center - leftLift - height * .34 * curve * envelope;
    }

    const glow = ctx.createRadialGradient(width * .53, center, 0, width * .53, center, span / 2);
    glow.addColorStop(0, "#47624c");
    glow.addColorStop(1, "#20372b");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "rgba(201,215,179,.12)";
    ctx.lineWidth = .65;
    ctx.beginPath();
    for (let x = left; x < left + span; x += 23) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = center % 23; y < height; y += 23) {
      ctx.moveTo(left, y);
      ctx.lineTo(left + span, y);
    }
    ctx.stroke();

    for (let i = 0; i <= 28; i++) {
      const strand = i / 28;
      ctx.beginPath();
      ctx.moveTo(left, point(0, strand));
      for (let j = 1; j <= 270; j++) {
        const t = j / 270;
        ctx.lineTo(left + span * t, point(t, strand));
      }
      ctx.lineWidth = i === 28 ? 1.55 : .8;
      ctx.strokeStyle = i === 28 ? "#efb076" : i > 18 ? "rgba(226,181,125,.78)" : "rgba(187,207,168,.64)";
      ctx.stroke();
    }
    const cursorX = left + span * .6;
    ctx.setLineDash([2, 4]);
    ctx.strokeStyle = "rgba(248,191,134,.4)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cursorX, 10);
    ctx.lineTo(cursorX, height - 10);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#f4b77a";
    ctx.beginPath();
    ctx.arc(cursorX, point(.6, 1), 3.5, 0, Math.PI * 2);
    ctx.fill();

    const fade = ctx.createLinearGradient(0, 0, width, 0);
    fade.addColorStop(.12, "#20372b");
    fade.addColorStop(.32, "#20372b00");
    fade.addColorStop(.68, "#20372b00");
    fade.addColorStop(.88, "#20372b");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, height);
  }

  function woodTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 150;
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(canvas.width, canvas.height);
    let seed = 921;
    function noise() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const fiber = y + 1.3 * Math.sin(x / 130 + y / 12) + 1.7 * Math.sin(x / 252 - y / 20);
        const grain = 4 * Math.sin(fiber * 2.4) + 4 * Math.sin(fiber * .79) + 5 * Math.sin(fiber * .31)
          + 6 * Math.sin(fiber * .12 + x / 180) + noise() * 8;
        const light = 5 * Math.sin(y / 150 * Math.PI) - x / 190;
        const index = (y * canvas.width + x) * 4;
        pixels.data[index] = 106 + grain + light;
        pixels.data[index + 1] = 73 + grain * .76 + light;
        pixels.data[index + 2] = 51 + grain * .59 + light;
        pixels.data[index + 3] = 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }
  const texture = woodTexture();

  function board(canvas, strings, selected, target, symbol) {
    const { ctx, width, height: canvasHeight } = surface(canvas);
    const compact = width < 570;
    const x0 = compact ? 15 : 25;
    const nut = x0 + (compact ? 7 : 12);
    const edge = width - 2;
    const top = 5, height = canvasHeight - 2 * top;
    const stringY = i => top + 14 + i * (height - 28) / 5;
    const fretOffset = fret => 1 - 2 ** (-fret / 12);
    // The board ends halfway between the 12th and 13th fret wires.
    const scaleLength = (edge - nut) / ((fretOffset(12) + fretOffset(13)) / 2);
    const fretX = fret => nut + scaleLength * fretOffset(fret);
    const midX = fret => (fretX(fret - 1) + fretX(fret)) / 2;
    ctx.save();
    ctx.beginPath();
    const bottom = top + height;
    ctx.moveTo(x0 + 5, top);
    ctx.arcTo(edge, top, edge, bottom, 5);
    ctx.arcTo(edge, bottom, x0, bottom, 5);
    ctx.arcTo(x0, bottom, x0, top, 5);
    ctx.arcTo(x0, top, edge, top, 5);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(texture, x0, top, edge - x0, height);
    const bevel = ctx.createLinearGradient(0, top, 0, top + height);
    bevel.addColorStop(0, "#20160dc2");
    bevel.addColorStop(.045, "#1e170e11");
    bevel.addColorStop(.50, "#ffd8a20d");
    bevel.addColorStop(.95, "#1e170e15");
    bevel.addColorStop(1, "#1d170eca");
    ctx.fillStyle = bevel;
    ctx.fillRect(x0, top, edge - x0, height);
    ctx.fillStyle = "#211c1748";
    ctx.fillRect(x0, top, nut - x0, height);

    const markerRadius = compact ? 5.4 : 8.5;
    function inlay(x, y) {
      ctx.beginPath();
      ctx.arc(x, y, markerRadius, 0, Math.PI * 2);
      ctx.fillStyle = "#cabda4";
      ctx.fill();
      ctx.strokeStyle = "#4a3e3099";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (const fret of [3, 5, 7, 9]) inlay(midX(fret), top + height / 2);
    inlay(midX(12), (stringY(1) + stringY(2)) / 2);
    inlay(midX(12), (stringY(3) + stringY(4)) / 2);

    for (let fret = 0; fret <= 12; fret++) {
      const x = fretX(fret);
      const size = fret === 0 ? (compact ? 3.5 : 6) : (compact ? 2.3 : 4.1);
      const metal = ctx.createLinearGradient(x - size / 2, 0, x + size / 2, 0);
      metal.addColorStop(0, fret === 0 ? "#a49b85" : "#726f62");
      metal.addColorStop(.34, fret === 0 ? "#f5ebcd" : "#e4e0ca");
      metal.addColorStop(.68, fret === 0 ? "#d9ceb2" : "#b9b6a8");
      metal.addColorStop(1, "#847f6d");
      ctx.fillStyle = "#211a1666";
      ctx.fillRect(x + 1, top, size, height);
      ctx.fillStyle = metal;
      ctx.fillRect(x - size / 2, top, size, height);
    }
    for (let i = 0; i < strings.length; i++) {
      const y = stringY(i);
      const gauge = [1.35, 1.55, 1.85, 2.45, 3, 3.75][i];
      ctx.globalAlpha = selected.has(i) ? 1 : .24;
      ctx.fillStyle = "#211910a8";
      ctx.fillRect(x0, y + 1.3, edge - x0, gauge);
      ctx.fillStyle = i < 3 ? "#cdd1d3" : "#aeb3b6";
      ctx.fillRect(x0, y - gauge / 2, edge - x0, gauge);
      ctx.fillStyle = i < 3 ? "#f3f5f5" : "#e4e8e9";
      ctx.fillRect(x0, y - gauge / 2, edge - x0, .7);
      if (i > 2) {
        ctx.strokeStyle = "#535a5e7d";
        ctx.lineWidth = .6;
        ctx.beginPath();
        for (let x = x0; x < edge; x += 2.7) {
          ctx.moveTo(x + 1, y - gauge / 2);
          ctx.lineTo(x, y + gauge / 2);
        }
        ctx.stroke();
      }
    }
    ctx.restore();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = compact ? "600 10px Menlo, monospace" : "600 12px Menlo, monospace";
    strings.forEach((s, i) => {
      ctx.fillStyle = selected.has(i) ? "#515c4e" : "#a5a89e";
      ctx.fillText(s.name, compact ? 5 : 9, stringY(i));
    });

    if (target) {
      const { string, fret } = target;
      const x = midX(fret), y = stringY(string);
      const noteRadius = compact ? 10 : 13;
      ctx.beginPath();
      ctx.arc(x, y, noteRadius, 0, 2 * Math.PI);
      ctx.fillStyle = "#f2ac6c";
      ctx.shadowColor = "#1f170fbf";
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 1;
      ctx.fill();
      ctx.shadowBlur = ctx.shadowOffsetY = 0;
      ctx.strokeStyle = "#593b27";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = "#372a1d";
      const size = symbol.length > 1 ? noteRadius : noteRadius + 3;
      ctx.font = "bold " + size + "px Arial, sans-serif";
      ctx.fillText(symbol, x, y + .5);
    }
  }
  return { icon, board, wave };
})();
