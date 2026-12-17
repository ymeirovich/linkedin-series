/*
 * Scene 2 [Concept]: The wrong direction
 * A simple tree: one root node top-center, three leaf nodes below it
 * connected by hairline --yz-rule branches. All four nodes glow --yz-break
 * (wrong) by the end of the scene. On the final beat, only one leaf node
 * has patched to --yz-fg (fixed) — the root and the other two leaves stay
 * lit --yz-break. The false relief (one leaf "fixed") must read before the
 * reveal that it's false, so the single-leaf fix (Beat 3) happens before
 * the root/siblings turn --yz-break (Beat 4).
 *
 * Geometry is reused verbatim by Scene 4 ("Reuse Scene 2's tree geometry so
 * the contrast reads as direction, not pacing").
 *
 * Beat 1 (trigger "fix the one that's open"): tree draws in — hairline
 *   branches first, all four nodes unlit.
 * Beat 2 (trigger "It's right there"): one leaf node highlights --yz-muted.
 * Beat 3 (trigger "The fix takes ten seconds"): that leaf patches to
 *   --yz-fg, quick snap, --yz-dur-fast, --yz-ease-in (the token spec's
 *   "false-fix snap" — deliberately harsher than --yz-ease).
 * Beat 4 (trigger "everything else it fed"): root and remaining two leaves
 *   pulse --yz-break, unresolved.
 *
 * Which leaf is "the one that's open" is not named in the Beat Sheet — this
 * build uses the leftmost leaf; see TIMING-MANIFEST.md build notes.
 */
(function (HF) {
  var ROOT_X = 960;
  var ROOT_Y = 300;
  var ROOT_R = 32;
  var LEAF_Y = 780;
  var LEAF_X = [600, 960, 1320];
  var LEAF_R = 28;
  var FIXED_LEAF_INDEX = 0; // leftmost leaf carries the single false fix

  HF.scenes.scene2 = function (container, beats) {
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

    var durBase = HF.tokenSeconds('--yz-dur-base');
    var durFast = HF.tokenSeconds('--yz-dur-fast');

    var tl = gsap.timeline();

    // Beat 1 — hairline branches draw in, then all four nodes fade in unlit.
    tl.to(
      branches,
      { strokeDashoffset: 0, duration: durBase, stagger: durBase / 4, ease: 'yzEase' },
      beats.b1.rel - 2 * durBase
    );
    tl.to(
      [rootNode].concat(leafNodes),
      { opacity: 1, duration: durBase, ease: 'yzEase' },
      beats.b1.rel - durBase
    );

    // Beat 2 — one leaf node highlights --yz-muted.
    var targetLeaf = leafNodes[FIXED_LEAF_INDEX];
    tl.to(
      targetLeaf,
      { attr: { fill: HF.token('--yz-muted'), stroke: HF.token('--yz-muted') }, duration: durBase, ease: 'yzEase' },
      beats.b2.rel - durBase
    );

    // Beat 3 — that leaf patches to --yz-fg, quick snap, harsher ease-in.
    tl.to(
      targetLeaf,
      { attr: { fill: HF.token('--yz-fg'), stroke: HF.token('--yz-fg') }, duration: durFast, ease: 'yzEaseIn' },
      beats.b3.rel - durFast
    );

    // Beat 4 — root and remaining two leaves pulse --yz-break, unresolved.
    var unresolvedNodes = [rootNode].concat(
      leafNodes.filter(function (_, i) {
        return i !== FIXED_LEAF_INDEX;
      })
    );
    tl.to(
      unresolvedNodes,
      { attr: { fill: HF.token('--yz-break'), stroke: HF.token('--yz-break') }, duration: durBase, ease: 'yzEase' },
      beats.b4.rel - durBase
    );
    tl.to(
      unresolvedNodes,
      { scale: 1.12, transformOrigin: '50% 50%', duration: durBase / 2, yoyo: true, repeat: 1, ease: 'yzEase' },
      beats.b4.rel - durBase / 2
    );

    return { timeline: tl, duration: beats.b4.rel };
  };
})(window.HF);
