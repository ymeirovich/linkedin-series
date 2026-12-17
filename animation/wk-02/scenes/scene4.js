/*
 * Scene 4 [Concept]: Fix the root, and it propagates
 * Same labelled tree held from Scene 3 (identical geometry to Scene 2, per
 * its own production note), all four nodes opening --yz-break (the
 * mistake, restored) and branches opening unlit. On the fix action the
 * root patches to --yz-fg in one clean beat, then the fix travels down
 * each branch in sequence — no snapping, all three leaves landing on
 * --yz-fg in one continuous pass. The opposite of Scene 2's single-leaf
 * false fix.
 *
 * Beat 1 (trigger "Fix the reference once"): root patches --yz-break to
 *   --yz-fg, --yz-dur-base (explicit).
 * Beat 2 (trigger "regenerate everything under it"): fix travels down the
 *   first branch (brief), that leaf patches to --yz-fg.
 * Beat 3 (trigger "Slower, the first time"): fix continues down the
 *   remaining two branches (outline, script) in sequence, staggered across
 *   the window from Beat 2 to Beat 3.
 * Beat 4 (trigger "correct because of how it was made"): all three leaves
 *   lit, branches glow --yz-signal-dim, hold.
 * Beat 5 (trigger "someone remembered to go check it by hand"): full tree
 *   settles, no further motion.
 *
 * The Token Spec's "no --yz-break remaining after beat 1" is read here as
 * "once the propagation finishes," not literally after Beat 1 — see
 * TIMING-MANIFEST.md build notes; the Beat Sheet's explicit root-then-leaf
 * staging is ground truth.
 */
(function (HF) {
  var ROOT_X = 960;
  var ROOT_Y = 300;
  var ROOT_R = 32;
  var LEAF_Y = 780;
  var LEAF_X = [600, 960, 1320];
  var LEAF_R = 28;
  var LEAF_LABELS = ['brief', 'outline', 'script'];

  HF.scenes.scene4 = function (container, beats) {
    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:absolute;inset:0;background:var(--yz-ink);';
    container.appendChild(wrap);

    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '1920');
    svg.setAttribute('height', '1080');
    svg.style.cssText = 'position:absolute;inset:0;';
    wrap.appendChild(svg);

    function makeLabel(x, y, text) {
      var l = document.createElement('div');
      l.textContent = text;
      l.style.cssText =
        'position:absolute;left:' +
        (x - 60) +
        'px;top:' +
        y +
        'px;width:120px;text-align:center;text-transform:uppercase;letter-spacing:0.08em;' +
        'font-family:var(--yz-font-mono);font-size:12px;color:var(--yz-fg);opacity:1;';
      wrap.appendChild(l);
      return l;
    }

    var unlitStroke = HF.token('--yz-rule');
    var breakColor = HF.token('--yz-break');

    // Branches: fully drawn from the start (the structure is already
    // established, held from Scene 3), opening unlit; only their color
    // state changes as the fix propagates.
    var branches = LEAF_X.map(function (x) {
      var line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', ROOT_X);
      line.setAttribute('y1', ROOT_Y);
      line.setAttribute('x2', x);
      line.setAttribute('y2', LEAF_Y);
      line.setAttribute('stroke', unlitStroke);
      line.setAttribute('stroke-width', '2');
      svg.appendChild(line);
      return line;
    });

    // Root and leaves open --yz-break (the mistake, restored).
    var rootNode = document.createElementNS(svgNS, 'circle');
    rootNode.setAttribute('cx', ROOT_X);
    rootNode.setAttribute('cy', ROOT_Y);
    rootNode.setAttribute('r', ROOT_R);
    rootNode.setAttribute('fill', breakColor);
    rootNode.setAttribute('stroke', breakColor);
    rootNode.setAttribute('stroke-width', '2');
    svg.appendChild(rootNode);
    makeLabel(ROOT_X, ROOT_Y - ROOT_R - 34, 'reference');

    var leafNodes = LEAF_X.map(function (x) {
      var n = document.createElementNS(svgNS, 'circle');
      n.setAttribute('cx', x);
      n.setAttribute('cy', LEAF_Y);
      n.setAttribute('r', LEAF_R);
      n.setAttribute('fill', breakColor);
      n.setAttribute('stroke', breakColor);
      n.setAttribute('stroke-width', '2');
      svg.appendChild(n);
      return n;
    });
    LEAF_X.forEach(function (x, i) {
      makeLabel(x, LEAF_Y + LEAF_R + 20, LEAF_LABELS[i]);
    });

    var durBase = HF.tokenSeconds('--yz-dur-base'); // 240ms — root patch, explicit
    var durSlow = HF.tokenSeconds('--yz-dur-slow'); // 420ms — re-flow, per Token Spec

    var tl = gsap.timeline();

    // Beat 1 — root patches --yz-break to --yz-fg, one clean beat.
    tl.to(
      rootNode,
      { attr: { fill: HF.token('--yz-fg'), stroke: HF.token('--yz-fg') }, duration: durBase, ease: 'yzEase' },
      beats.b1.rel - durBase
    );

    // Beat 2 — fix travels down the first branch; that leaf patches to fg.
    tl.to(
      branches[0],
      { attr: { stroke: HF.token('--yz-signal-dim') }, duration: durSlow, ease: 'yzEase' },
      beats.b2.rel - durSlow
    );
    tl.to(
      leafNodes[0],
      { attr: { fill: HF.token('--yz-fg'), stroke: HF.token('--yz-fg') }, duration: durSlow, ease: 'yzEase' },
      beats.b2.rel - durSlow
    );

    // Beat 3 — fix continues down branches 2 and 3 in sequence (not
    // simultaneous), staggered across the window from Beat 2 to Beat 3.
    var window3 = Math.max(beats.b3.rel - beats.b2.rel, durSlow * 2);
    var step = window3 / 2;
    for (var i = 1; i < 3; i++) {
      var t = beats.b2.rel + step * i - durSlow;
      tl.to(branches[i], { attr: { stroke: HF.token('--yz-signal-dim') }, duration: durSlow, ease: 'yzEase' }, t);
      tl.to(
        leafNodes[i],
        { attr: { fill: HF.token('--yz-fg'), stroke: HF.token('--yz-fg') }, duration: durSlow, ease: 'yzEase' },
        t
      );
    }

    // Beat 4 — all three leaves lit, branches glow --yz-signal-dim, hold.
    // Beat 3's propagation already completed this state; deliberately no
    // additional tween.

    // Beat 5 — full tree settles, no further motion.

    return { timeline: tl, duration: beats.b5.rel };
  };
})(window.HF);
