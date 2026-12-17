/*
 * Scene 3 [Concept]: What upstream means
 * Same tree geometry as Scene 2, cleared to unlit. Root labelled
 * `reference` (--yz-font-mono, small caps). Three leaves labelled `brief`,
 * `outline`, `script`, left to right — matching the narration's own leaf
 * order. On the root mention it pulses --yz-signal; branches light in
 * sequence root-to-leaf, --yz-signal-dim, as each leaf is named "grown from
 * it."
 *
 * Beat 1 (trigger "the same small set of references"): root node appears,
 *   labelled `reference`.
 * Beat 2 (trigger "Picture it as a tree"): three branches draw down from
 *   root, unlit.
 * Beat 3 (trigger "The reference is the root"): root pulses --yz-signal.
 * Beat 4 (trigger "a leaf grown from that root"): leaves appear one at a
 *   time — brief, outline, script — branches light --yz-signal-dim as each
 *   appears. Staggered across the window between Beat 3 and Beat 4's
 *   settle time (the Beat Sheet's own text spans that whole window).
 * Beat 5 (trigger "every leaf grown from it follows"): all three branches
 *   lit simultaneously, hold — no further motion; by this point Beat 4's
 *   stagger has already lit every branch, so this beat is a deliberate
 *   hold, matching the series' convention for beats whose text names a
 *   settled state rather than new motion.
 */
(function (HF) {
  var ROOT_X = 960;
  var ROOT_Y = 300;
  var ROOT_R = 32;
  var LEAF_Y = 780;
  var LEAF_X = [600, 960, 1320];
  var LEAF_R = 28;
  var LEAF_LABELS = ['brief', 'outline', 'script'];

  HF.scenes.scene3 = function (container, beats) {
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:absolute;inset:0;background:var(--yz-ink);';
    container.appendChild(wrap);

    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '1920');
    svg.setAttribute('height', '1080');
    svg.style.cssText = 'position:absolute;inset:0;';
    wrap.appendChild(svg);

    var unlitStroke = HF.token('--yz-rule');

    function makeLabel(x, y, text) {
      var l = document.createElement('div');
      l.textContent = text;
      l.style.cssText =
        'position:absolute;left:' +
        (x - 60) +
        'px;top:' +
        y +
        'px;width:120px;text-align:center;text-transform:uppercase;letter-spacing:0.08em;' +
        'font-family:var(--yz-font-mono);font-size:12px;color:var(--yz-fg);opacity:0;';
      wrap.appendChild(l);
      return l;
    }

    var branches = LEAF_X.map(function (x) {
      var line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', ROOT_X);
      line.setAttribute('y1', ROOT_Y);
      line.setAttribute('x2', x);
      line.setAttribute('y2', LEAF_Y);
      line.setAttribute('stroke', unlitStroke);
      line.setAttribute('stroke-width', '2');
      var len = Math.hypot(x - ROOT_X, LEAF_Y - ROOT_Y);
      line.setAttribute('stroke-dasharray', String(len));
      line.setAttribute('stroke-dashoffset', String(len));
      svg.appendChild(line);
      return line;
    });

    var rootNode = document.createElementNS(svgNS, 'circle');
    rootNode.setAttribute('cx', ROOT_X);
    rootNode.setAttribute('cy', ROOT_Y);
    rootNode.setAttribute('r', ROOT_R);
    rootNode.setAttribute('fill', HF.token('--yz-panel'));
    rootNode.setAttribute('stroke', unlitStroke);
    rootNode.setAttribute('stroke-width', '2');
    gsap.set(rootNode, { opacity: 0 });
    svg.appendChild(rootNode);
    var rootLabel = makeLabel(ROOT_X, ROOT_Y - ROOT_R - 34, 'reference');

    var leafNodes = LEAF_X.map(function (x) {
      var n = document.createElementNS(svgNS, 'circle');
      n.setAttribute('cx', x);
      n.setAttribute('cy', LEAF_Y);
      n.setAttribute('r', LEAF_R);
      n.setAttribute('fill', HF.token('--yz-panel'));
      n.setAttribute('stroke', unlitStroke);
      n.setAttribute('stroke-width', '2');
      gsap.set(n, { opacity: 0 });
      svg.appendChild(n);
      return n;
    });
    var leafLabels = LEAF_X.map(function (x, i) {
      return makeLabel(x, LEAF_Y + LEAF_R + 20, LEAF_LABELS[i]);
    });

    var durFast = HF.tokenSeconds('--yz-dur-fast'); // 160ms — travel, per Token Spec

    var tl = gsap.timeline();

    // Beat 1 — root node appears, labelled `reference`.
    tl.to(rootNode, { opacity: 1, duration: durFast, ease: 'yzEase' }, beats.b1.rel - durFast);
    tl.to(rootLabel, { opacity: 1, duration: durFast, ease: 'yzEase' }, beats.b1.rel - durFast);

    // Beat 2 — three branches draw down from root, unlit.
    tl.to(
      branches,
      { strokeDashoffset: 0, duration: durFast, stagger: durFast / 3, ease: 'yzEase' },
      beats.b2.rel - durFast
    );

    // Beat 3 — root pulses --yz-signal: a brief flash, then settles to
    // --yz-fg (a pulse reads as momentary, not a permanent recolor).
    tl.to(
      rootNode,
      { attr: { fill: HF.token('--yz-signal'), stroke: HF.token('--yz-signal') }, duration: durFast, ease: 'yzEase' },
      beats.b3.rel - durFast
    );
    tl.to(
      rootNode,
      { attr: { fill: HF.token('--yz-fg'), stroke: HF.token('--yz-fg') }, duration: durFast, ease: 'yzEase' },
      beats.b3.rel + durFast
    );

    // Beat 4 — leaves appear one at a time (brief, outline, script);
    // branches light --yz-signal-dim as each appears. Staggered across the
    // window from Beat 3's settle to Beat 4's settle.
    var window4 = Math.max(beats.b4.rel - beats.b3.rel, durFast * 3);
    var step = window4 / 3;
    for (var i = 0; i < 3; i++) {
      var t = beats.b3.rel + step * (i + 1) - durFast;
      tl.to(branches[i], { attr: { stroke: HF.token('--yz-signal-dim') }, duration: durFast, ease: 'yzEase' }, t);
      tl.to(leafNodes[i], { opacity: 1, duration: durFast, ease: 'yzEase' }, t);
      tl.to(leafLabels[i], { opacity: 1, duration: durFast, ease: 'yzEase' }, t);
    }

    // Beat 5 — all three branches lit simultaneously, hold. Beat 4's
    // stagger already lit every branch; this beat holds, deliberately no
    // additional tween.

    return { timeline: tl, duration: beats.b5.rel };
  };
})(window.HF);
