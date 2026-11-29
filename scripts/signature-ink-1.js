/* Signature animée (or) - fond transparent, départ immédiat, rotation de la grille conservée.
 * Charger ce fichier avec une balise script, puis :
 *   var sig = SignatureInk.create(unCanvasOuUnConteneur, { sound: false, loop: false });
 *   sig.play();      // lance l'animation (le son exige un geste : clic, toucher)
 *   sig.showFinal(); // affiche directement la signature terminée
 * Options : sound (true/false ou { dots, strokes }), loop, speed (1 = normal),
 *           rotation (degrés, par défaut -45), onEnd, data.
 */
(function (root) {
  var factory = function signatureRuntimeFactory() {
  var EDGE_COLOR = '#3d2604';
  var BODY = ['#a9740f', '#d4a22a', '#f1cf63', '#fbe7a1', '#eac257', '#c8921c', '#dcae3a', '#f6dc85', '#e8bd4e', '#b8821a'];
  var DARK = ['#6b4507', '#7d520b', '#6f4708', '#7a500a', '#6b4507'];
  var LIGHT = ['#fff2c4', '#ffeaa8', '#fff6d6', '#ffe9a0', '#fff1c0'];

  // Grain de métal brossé : tuile générée une seule fois
  var grainTile = null;
  function getGrainTile() {
    if (grainTile) return grainTile;
    var tile = document.createElement('canvas');
    tile.width = 512;
    tile.height = 512;
    var t = tile.getContext('2d');
    var seed = 20240611;
    var rand = function () {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    t.lineWidth = 1;
    for (var i = 0; i < 2200; i++) {
      var a = 0.04 + rand() * 0.12;
      t.strokeStyle = rand() > 0.5
        ? 'rgba(255, 246, 200, ' + a.toFixed(3) + ')'
        : 'rgba(90, 55, 0, ' + a.toFixed(3) + ')';
      var x = rand() * 512;
      var y = rand() * 512;
      t.beginPath();
      t.moveTo(x, y);
      t.lineTo(x + 40 + rand() * 160, y + (rand() - 0.5) * 4);
      t.stroke();
    }
    grainTile = tile;
    return tile;
  }

  // Rotation d'un point (en unités de carreaux) autour du centre du dessin : même sens que la grille (horaire pour un angle positif)
  function rotatePoint(data, deg, c) {
    var rad = deg * Math.PI / 180;
    var dx = c[0] - (data.w - 1) / 2;
    var dy = c[1] - (data.h - 1) / 2;
    return {
      x: dx * Math.cos(rad) - dy * Math.sin(rad),
      y: dx * Math.sin(rad) + dy * Math.cos(rad)
    };
  }

  // Boîte englobante des centres de carreaux après rotation (en unités de carreaux)
  function measure(data, deg) {
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    data.items.forEach(function (it) {
      [it.to].concat(it.f).forEach(function (c) {
        var p = rotatePoint(data, deg, c);
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      });
    });
    return { minX: minX, minY: minY, w: maxX - minX, h: maxY - minY };
  }

  // Sons : goutte grave pour les points, note douce continue pour les tracés
  function makeAudio() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    var ctx = new AC();

    var master = ctx.createGain();
    master.gain.value = 0.85;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 24;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    master.connect(comp);
    comp.connect(ctx.destination);

    var len = Math.floor(ctx.sampleRate * 1.6);
    var impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = impulse.getChannelData(ch);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    var reverb = ctx.createConvolver();
    reverb.buffer = impulse;
    var wet = ctx.createGain();
    wet.gain.value = 0.28;
    reverb.connect(wet);
    wet.connect(master);

    var noiseLen = ctx.sampleRate * 2;
    var noise = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    var nd = noise.getChannelData(0);
    var last = 0;
    for (var n = 0; n < noiseLen; n++) {
      last = last * 0.35 + (Math.random() * 2 - 1) * 0.65;
      nd[n] = last;
    }

    function route(node, send) {
      node.connect(master);
      var g = ctx.createGain();
      g.gain.value = send;
      node.connect(g);
      g.connect(reverb);
    }

    function dot() {
      var t = ctx.currentTime + 0.005;
      var shaper = ctx.createWaveShaper();
      var curve = new Float32Array(1024);
      for (var k = 0; k < curve.length; k++) {
        curve[k] = Math.tanh(((k / (curve.length - 1)) * 2 - 1) * 2.2);
      }
      shaper.curve = curve;

      var kick = ctx.createOscillator();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(190, t);
      kick.frequency.exponentialRampToValueAtTime(58, t + 0.22);
      var kg = ctx.createGain();
      kg.gain.setValueAtTime(0.0001, t);
      kg.gain.exponentialRampToValueAtTime(0.8, t + 0.004);
      kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      kick.connect(kg);
      kg.connect(shaper);
      route(shaper, 0.08);
      kick.start(t);
      kick.stop(t + 0.6);

      var click = ctx.createBufferSource();
      click.buffer = noise;
      var cf = ctx.createBiquadFilter();
      cf.type = 'lowpass';
      cf.frequency.value = 2500;
      var cg = ctx.createGain();
      cg.gain.setValueAtTime(0.25, t);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
      click.connect(cf);
      cf.connect(cg);
      route(cg, 0.05);
      click.start(t, Math.random() * 1.5, 0.03);
    }

    var soft = null;
    function stroke(hold) {
      var now = ctx.currentTime;
      if (!soft) {
        var o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = 220;
        var lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 600;
        lp.Q.value = 0.3;
        soft = ctx.createGain();
        soft.gain.value = 0;
        o.connect(lp);
        lp.connect(soft);
        route(soft, 0.25);
        o.start();
      }
      soft.gain.cancelScheduledValues(now);
      soft.gain.setTargetAtTime(0.035, now, 0.08);
      soft.gain.setTargetAtTime(0, now + hold, 0.2);
    }

    return { ctx: ctx, dot: dot, stroke: stroke };
  }

  // Moteur de dessin : data = { w, h, rot, items: [{ to:[c,r], f:[[c,r]], t, d, s }] }
  function make(canvas, data, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    var items = data.items;
    var end = 0;
    items.forEach(function (it) { end = Math.max(end, it.t + it.d); });

    // Rotation : celle de la grille à l'export, modifiable avec l'option rotation (en degrés)
    var rotDeg = typeof opts.rotation === 'number' ? opts.rotation : (data.rot || 0);
    var box = measure(data, rotDeg);

    // Un point = un début qu'aucun autre carreau ne prolonge
    var used = {};
    items.forEach(function (it) {
      if (!it.s) it.f.forEach(function (f) { used[f[0] + ',' + f[1]] = 1; });
    });

    var snd = opts.sound;
    if (snd === true) snd = { dots: true, strokes: true };
    if (data.snd === 0) snd = false;

    var speed = opts.speed || 1;
    var audio = null;
    var cell = 1, ox = 0, oy = 0;
    var gBody, gDark, gLight, grain, layers = null;
    var settled = 0, lastIdx = -1, clock = 0, prev = null;
    var running = false, raf = 0, drawnTT = null, ro = null;

    function makeLayer() {
      var c = document.createElement('canvas');
      c.width = canvas.width;
      c.height = canvas.height;
      var x = c.getContext('2d');
      x.lineCap = 'round';
      x.lineJoin = 'round';
      return { canvas: c, ctx: x };
    }

    // Le dessin tourné est ajusté et centré dans le canvas (marge de 3 %)
    function layout() {
      var W = canvas.width, H = canvas.height;
      var m = Math.min(W, H) * 0.03;
      cell = Math.min((W - 2 * m) / (box.w + 1.3), (H - 2 * m) / (box.h + 1.3));
      ox = (W - box.w * cell) / 2;
      oy = (H - box.h * cell) / 2;

      var bx = ox - cell * 0.65, by = oy - cell * 0.65;
      var bw = box.w * cell + cell * 1.3, bh = box.h * cell + cell * 1.3;
      var grad = function (colors) {
        var g = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
        colors.forEach(function (col, i) { g.addColorStop(i / (colors.length - 1), col); });
        return g;
      };
      gBody = grad(BODY);
      gDark = grad(DARK);
      gLight = grad(LIGHT);
      grain = ctx.createPattern(getGrainTile(), 'repeat');
      if (grain && grain.setTransform) grain.setTransform(new DOMMatrix().scale(cell / 90));

      layers = { edge: makeLayer(), shade: makeLayer(), light: makeLayer(), core: makeLayer() };
      settled = 0;
    }

    function pt(c) {
      var p = rotatePoint(data, rotDeg, c);
      return { x: ox + (p.x - box.minX) * cell, y: oy + (p.y - box.minY) * cell };
    }

    function line(c, a, e, w, style, off) {
      c.strokeStyle = style;
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(a.x + off, a.y + off);
      c.lineTo(e.x + off, e.y + off);
      c.stroke();
    }

    function paintShade(c, a, e, bw) { line(c, a, e, bw, gDark, bw * 0.06); }
    function paintLight(c, a, e, bw) { line(c, a, e, bw, gLight, -bw * 0.06); }
    function paintCore(c, a, e, bw) {
      line(c, a, e, bw * 0.84, gBody, 0);
      c.globalAlpha = 0.35;
      line(c, a, e, bw * 0.84, grain, 0);
      c.globalAlpha = 1;
    }

    function draw(tt) {
      drawnTT = tt;
      var W = canvas.width, H = canvas.height;
      var baseW = cell * 1.3;
      var edgeT = cell * 0.13;
      var clamp01 = function (v) { return Math.min(1, Math.max(0, v)); };

      // Carreaux terminés : peints une seule fois dans les couches de cache
      while (settled < items.length) {
        var it = items[settled];
        if (tt - it.t < it.d) break;
        var b = pt(it.to);
        it.f.forEach(function (fc) {
          var a = pt(fc);
          var same = fc[0] === it.to[0] && fc[1] === it.to[1];
          var e = { x: same ? a.x + 0.01 : b.x, y: b.y };
          var bw = baseW - edgeT * 2;
          line(layers.edge.ctx, a, e, baseW, EDGE_COLOR, 0);
          paintShade(layers.shade.ctx, a, e, bw);
          paintLight(layers.light.ctx, a, e, bw);
          paintCore(layers.core.ctx, a, e, bw);
        });
        settled++;
      }

      // Carreaux en cours de tracé
      var live = [];
      for (var i = settled; i < items.length; i++) {
        var li = items[i];
        if (li.t > tt) break;
        var p = clamp01((tt - li.t) / li.d);
        var ease = 1 - Math.pow(1 - p, 3);
        var to = pt(li.to);
        var segs = li.f.map(function (fc) {
          var a = pt(fc);
          var same = fc[0] === li.to[0] && fc[1] === li.to[1];
          return {
            a: a,
            tip: {
              x: a.x + (same ? 0.01 : (to.x - a.x) * ease),
              y: a.y + (same ? 0 : (to.y - a.y) * ease)
            }
          };
        });
        var w = baseW * (0.15 + 0.85 * (1 - Math.pow(1 - p, 4)));
        var edge = Math.min(edgeT, w * 0.2);
        live.push({ segs: segs, tip: segs[0].tip, p: p, w: w, bw: Math.max(w - edge * 2, 0.5) });
      }

      ctx.clearRect(0, 0, W, H);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.drawImage(layers.edge.canvas, 0, 0);
      live.forEach(function (g) { g.segs.forEach(function (s) { line(ctx, s.a, s.tip, g.w, EDGE_COLOR, 0); }); });
      ctx.drawImage(layers.shade.canvas, 0, 0);
      live.forEach(function (g) { g.segs.forEach(function (s) { paintShade(ctx, s.a, s.tip, g.bw); }); });
      ctx.drawImage(layers.light.canvas, 0, 0);
      live.forEach(function (g) { g.segs.forEach(function (s) { paintLight(ctx, s.a, s.tip, g.bw); }); });
      ctx.drawImage(layers.core.canvas, 0, 0);
      live.forEach(function (g) { g.segs.forEach(function (s) { paintCore(ctx, s.a, s.tip, g.bw); }); });

      // Reflet doré qui balaie la forme (uniquement là où il y a de l'or)
      var pos = ((Math.max(tt, 0) * 0.00035) % 1.5) - 0.25;
      var sweep = ctx.createLinearGradient(W * (pos - 0.22), 0, W * (pos + 0.22), H * 0.3);
      sweep.addColorStop(0, 'rgba(255, 255, 255, 0)');
      sweep.addColorStop(0.5, 'rgba(255, 246, 205, 0.3)');
      sweep.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = sweep;
      ctx.fillRect(0, 0, W, H);

      // Lueur chaude à la pointe du trait en cours
      ctx.globalCompositeOperation = 'lighter';
      live.forEach(function (g) {
        var k = 1 - g.p;
        var r = cell * (0.55 + 0.35 * k);
        var glow = ctx.createRadialGradient(g.tip.x, g.tip.y, 0, g.tip.x, g.tip.y, r);
        glow.addColorStop(0, 'rgba(255, 226, 170, ' + (0.15 + 0.6 * k).toFixed(3) + ')');
        glow.addColorStop(1, 'rgba(255, 160, 40, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(g.tip.x, g.tip.y, r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalCompositeOperation = 'source-over';
    }

    function playSound(i) {
      var it = items[i];
      if (it.s) {
        if (snd.dots && !used[it.to[0] + ',' + it.to[1]]) audio.dot();
        return;
      }
      if (!snd.strokes) return;
      var next = items[i + 1];
      var gap = next ? (next.t - it.t) / 1000 / speed : 0.25;
      audio.stroke(Math.min(gap, 0.35) + 0.04);
    }

    function reset() {
      settled = 0;
      lastIdx = -1;
      clock = 0;
      prev = null;
      if (layers) layout();
      canvas.style.filter = '';
    }

    function tick(now) {
      if (!running) return;
      if (prev === null) prev = now;
      clock += Math.min(now - prev, 34) * speed;
      prev = now;
      var tt = clock;

      var idx = -1;
      for (var i = 0; i < items.length; i++) {
        if (items[i].t <= tt) idx = i;
        else break;
      }
      if (idx > lastIdx) {
        if (audio) {
          for (var j = lastIdx + 1; j <= idx; j++) {
            if (tt - items[j].t < 250) playSound(j);
          }
        }
        lastIdx = idx;
      }

      draw(tt);

      if (tt > end) {
        // Halo doré autour de l'œuvre terminée
        canvas.style.transition = 'filter 0.9s ease';
        canvas.style.filter = 'drop-shadow(0 0 ' + Math.round(cell * 0.25) + 'px rgba(255, 180, 60, 0.35))';
        if (opts.loop && tt > end + 1500) {
          reset();
        } else if (!opts.loop) {
          running = false;
          if (opts.onEnd) opts.onEnd();
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    }

    function fit() {
      var r = canvas.getBoundingClientRect();
      var d = Math.min(window.devicePixelRatio || 1, 3);
      var w = Math.max(1, Math.round((r.width || opts.width || 300) * d));
      var h = Math.max(1, Math.round((r.height || opts.height || 150) * d));
      if (w !== canvas.width || h !== canvas.height) {
        canvas.width = w;
        canvas.height = h;
        layout();
        if (!running && drawnTT !== null) draw(drawnTT);
      }
    }

    if (opts.fixedSize) {
      layout();
    } else {
      fit();
      if (!layers) layout();
      if (window.ResizeObserver) {
        ro = new ResizeObserver(fit);
        ro.observe(canvas);
      }
    }

    return {
      play: function () {
        cancelAnimationFrame(raf);
        if (snd && !audio) audio = makeAudio();
        if (audio && audio.ctx.state === 'suspended') audio.ctx.resume();
        reset();
        running = true;
        raf = requestAnimationFrame(tick);
      },
      stop: function () {
        running = false;
        cancelAnimationFrame(raf);
      },
      showFinal: function () {
        running = false;
        cancelAnimationFrame(raf);
        draw(end + 100000);
      },
      draw: draw
    };
  }

  var api = {
    data: null,

    // target : un canvas, ou un conteneur (un canvas y est ajouté)
    create: function (target, opts) {
      opts = opts || {};
      var data = opts.data || api.data;
      var canvas = target;
      if (!target.getContext) {
        canvas = document.createElement('canvas');
        canvas.style.cssText = 'display:block;width:100%;height:100%';
        target.appendChild(canvas);
      }
      return make(canvas, data, opts);
    },

    // Image fixe de la signature terminée, fond transparent, rotation comprise (renvoie un canvas)
    still: function (data, maxSide) {
      var box = measure(data, data.rot || 0);
      var ratio = (box.w + 1.4) / (box.h + 1.4);
      var W = ratio >= 1 ? maxSide : Math.round(maxSide * ratio);
      var H = ratio >= 1 ? Math.round(maxSide / ratio) : maxSide;
      var canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      make(canvas, data, { fixedSize: true, sound: false }).showFinal();
      return canvas;
    }
  };

  return api;
};
  var api = factory();
  api.data = {"w":15,"h":15,"rot":-45,"items":[{"to":[14,0],"f":[[14,0]],"t":0,"d":156,"s":1},{"to":[14,1],"f":[[14,0]],"t":0,"d":520,"s":0},{"to":[14,2],"f":[[14,1]],"t":95,"d":520,"s":0},{"to":[14,3],"f":[[14,2]],"t":190,"d":520,"s":0},{"to":[14,4],"f":[[14,3]],"t":285,"d":520,"s":0},{"to":[14,5],"f":[[14,4]],"t":380,"d":520,"s":0},{"to":[14,6],"f":[[14,5]],"t":475,"d":520,"s":0},{"to":[14,7],"f":[[14,6]],"t":570,"d":520,"s":0},{"to":[14,8],"f":[[14,7]],"t":665,"d":520,"s":0},{"to":[14,9],"f":[[14,8]],"t":760,"d":520,"s":0},{"to":[14,10],"f":[[14,9]],"t":855,"d":520,"s":0},{"to":[14,11],"f":[[14,10]],"t":950,"d":520,"s":0},{"to":[14,12],"f":[[14,11]],"t":1045,"d":520,"s":0},{"to":[12,0],"f":[[12,0]],"t":1840,"d":156,"s":1},{"to":[12,1],"f":[[12,0]],"t":1840,"d":520,"s":0},{"to":[12,2],"f":[[12,1]],"t":1935,"d":520,"s":0},{"to":[12,3],"f":[[12,2]],"t":2030,"d":520,"s":0},{"to":[12,4],"f":[[12,3]],"t":2125,"d":520,"s":0},{"to":[12,5],"f":[[12,4]],"t":2220,"d":520,"s":0},{"to":[12,6],"f":[[12,5]],"t":2315,"d":520,"s":0},{"to":[12,7],"f":[[12,6]],"t":2410,"d":520,"s":0},{"to":[12,8],"f":[[12,7]],"t":2505,"d":520,"s":0},{"to":[12,9],"f":[[12,8]],"t":2600,"d":520,"s":0},{"to":[12,10],"f":[[12,9]],"t":2695,"d":520,"s":0},{"to":[12,11],"f":[[12,10]],"t":2790,"d":520,"s":0},{"to":[12,12],"f":[[12,11]],"t":2885,"d":520,"s":0},{"to":[11,12],"f":[[12,12]],"t":2980,"d":520,"s":0},{"to":[10,12],"f":[[11,12]],"t":3075,"d":520,"s":0},{"to":[10,11],"f":[[10,12]],"t":3170,"d":520,"s":0},{"to":[9,12],"f":[[10,12]],"t":3265,"d":520,"s":0},{"to":[10,10],"f":[[10,11]],"t":3360,"d":520,"s":0},{"to":[9,10],"f":[[10,10]],"t":3455,"d":520,"s":0},{"to":[8,12],"f":[[9,12]],"t":3550,"d":520,"s":0},{"to":[8,10],"f":[[9,10]],"t":3645,"d":520,"s":0},{"to":[8,6],"f":[[8,6]],"t":4440,"d":156,"s":1},{"to":[9,6],"f":[[8,6]],"t":4440,"d":520,"s":0},{"to":[10,6],"f":[[9,6]],"t":4535,"d":520,"s":0},{"to":[10,7],"f":[[10,6]],"t":4630,"d":520,"s":0},{"to":[10,8],"f":[[10,7]],"t":4725,"d":520,"s":0},{"to":[9,8],"f":[[10,8]],"t":4820,"d":520,"s":0},{"to":[8,8],"f":[[9,8]],"t":4915,"d":520,"s":0},{"to":[7,8],"f":[[8,8]],"t":5010,"d":520,"s":0},{"to":[6,8],"f":[[7,8]],"t":5105,"d":520,"s":0},{"to":[6,9],"f":[[6,8]],"t":5200,"d":520,"s":0},{"to":[6,10],"f":[[6,9]],"t":5295,"d":520,"s":0},{"to":[6,11],"f":[[6,10]],"t":5390,"d":520,"s":0},{"to":[6,12],"f":[[6,11]],"t":5485,"d":520,"s":0},{"to":[6,13],"f":[[6,12]],"t":5580,"d":520,"s":0},{"to":[6,14],"f":[[6,13]],"t":5675,"d":520,"s":0},{"to":[5,14],"f":[[6,14]],"t":5770,"d":520,"s":0},{"to":[4,14],"f":[[5,14]],"t":5865,"d":520,"s":0},{"to":[4,13],"f":[[4,14]],"t":5960,"d":520,"s":0},{"to":[4,12],"f":[[4,13]],"t":6055,"d":520,"s":0},{"to":[3,12],"f":[[4,12]],"t":6150,"d":520,"s":0},{"to":[4,11],"f":[[4,12]],"t":6245,"d":520,"s":0},{"to":[2,12],"f":[[3,12]],"t":6340,"d":520,"s":0},{"to":[2,11],"f":[[2,12]],"t":6435,"d":520,"s":0},{"to":[4,10],"f":[[4,11]],"t":6530,"d":520,"s":0},{"to":[3,10],"f":[[4,10]],"t":6625,"d":520,"s":0},{"to":[2,10],"f":[[3,10],[2,11]],"t":6720,"d":520,"s":0},{"to":[1,10],"f":[[2,10]],"t":6815,"d":520,"s":0},{"to":[0,10],"f":[[1,10]],"t":6910,"d":520,"s":0},{"to":[0,9],"f":[[0,10]],"t":7005,"d":520,"s":0},{"to":[0,8],"f":[[0,9]],"t":7100,"d":520,"s":0},{"to":[1,8],"f":[[0,8]],"t":7195,"d":520,"s":0},{"to":[2,8],"f":[[1,8]],"t":7290,"d":520,"s":0},{"to":[3,8],"f":[[2,8]],"t":7385,"d":520,"s":0},{"to":[4,8],"f":[[3,8]],"t":7480,"d":520,"s":0},{"to":[4,7],"f":[[4,8]],"t":7575,"d":520,"s":0},{"to":[4,6],"f":[[4,7]],"t":7670,"d":520,"s":0},{"to":[3,6],"f":[[4,6]],"t":7765,"d":520,"s":0},{"to":[5,6],"f":[[4,6]],"t":7860,"d":520,"s":0},{"to":[4,5],"f":[[4,6]],"t":7955,"d":520,"s":0},{"to":[2,6],"f":[[3,6]],"t":8050,"d":520,"s":0},{"to":[2,5],"f":[[2,6]],"t":8145,"d":520,"s":0},{"to":[6,6],"f":[[5,6]],"t":8240,"d":520,"s":0},{"to":[6,5],"f":[[6,6]],"t":8335,"d":520,"s":0},{"to":[4,4],"f":[[4,5]],"t":8430,"d":520,"s":0},{"to":[5,4],"f":[[4,4]],"t":8525,"d":520,"s":0},{"to":[2,4],"f":[[2,5]],"t":8620,"d":520,"s":0},{"to":[6,4],"f":[[5,4],[6,5]],"t":8715,"d":520,"s":0},{"to":[10,2],"f":[[10,2]],"t":9510,"d":156,"s":1},{"to":[10,3],"f":[[10,2]],"t":9510,"d":520,"s":0},{"to":[10,4],"f":[[10,3]],"t":9605,"d":520,"s":0},{"to":[9,4],"f":[[10,4]],"t":9700,"d":520,"s":0},{"to":[8,4],"f":[[9,4]],"t":9795,"d":520,"s":0},{"to":[8,3],"f":[[8,4]],"t":9890,"d":520,"s":0},{"to":[8,2],"f":[[8,3]],"t":9985,"d":520,"s":0},{"to":[8,1],"f":[[8,2]],"t":10080,"d":520,"s":0},{"to":[8,0],"f":[[8,1]],"t":10175,"d":520,"s":0},{"to":[7,0],"f":[[8,0]],"t":10270,"d":520,"s":0},{"to":[6,0],"f":[[7,0]],"t":10365,"d":520,"s":0},{"to":[5,0],"f":[[6,0]],"t":10460,"d":520,"s":0},{"to":[4,0],"f":[[5,0]],"t":10555,"d":520,"s":0},{"to":[3,0],"f":[[4,0]],"t":10650,"d":520,"s":0},{"to":[2,0],"f":[[3,0]],"t":10745,"d":520,"s":0},{"to":[2,1],"f":[[2,0]],"t":10840,"d":520,"s":0},{"to":[2,2],"f":[[2,1]],"t":10935,"d":520,"s":0},{"to":[10,0],"f":[[10,0]],"t":11730,"d":156,"s":1},{"to":[6,2],"f":[[6,2]],"t":12430,"d":156,"s":1},{"to":[4,2],"f":[[4,2]],"t":13130,"d":156,"s":1},{"to":[0,12],"f":[[0,12]],"t":13830,"d":156,"s":1},{"to":[0,13],"f":[[0,12]],"t":13830,"d":520,"s":0},{"to":[0,14],"f":[[0,13]],"t":13925,"d":520,"s":0},{"to":[1,14],"f":[[0,14]],"t":14020,"d":520,"s":0},{"to":[2,14],"f":[[1,14]],"t":14115,"d":520,"s":0}],"snd":0};
  root.SignatureInk = api;
})(typeof window !== "undefined" ? window : this);
