/*
 * Scene 3 [Concept]: What a beat is
 * A horizontal --yz-rule timeline across the safe width, four evenly spaced
 * tick markers, a filled --yz-fg circle that steps marker to marker. Motion
 * between markers is fast; the hold at each marker is long enough to read
 * as a stop. On settle, the marker lights --yz-signal and a mono "beat N"
 * label appears beneath it.
 *
 * Beat 1 (cue 10 end): rule draws left-to-right, 4 markers appear unlit.
 * Beat 2 (cue 11 end): circle appears at marker 1.
 * Beat 3 (cue 12 end): circle steps 1→2, holds; marker 2 lights, "beat 1".
 * Beat 4 (cue 13 end): circle steps 2→3, holds; marker 3 lights, "beat 2".
 * Beat 5 (interpolated, cue 14): circle steps 3→4, holds; marker 4 lights, "beat 3".
 * Beat 6 (cue 15 end): "beat 4" label completes the set (under marker 1,
 *   the only marker left unlabelled); all four labels hold lit.
 */
(function (HF) {
  HF.scenes.scene3 = function (container, beats) {
    var GUTTER = 96;
    var TIMELINE_Y = 1080 / 2;
    var X0 = GUTTER;
    var X1 = 1920 - GUTTER;
    var markerX = [X0, X0 + (X1 - X0) / 3, X0 + (2 * (X1 - X0)) / 3, X1];

    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:absolute;inset:0;background:var(--yz-ink);';
    container.appendChild(wrap);

    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '1920');
    svg.setAttribute('height', '1080');
    svg.style.cssText = 'position:absolute;inset:0;';
    wrap.appendChild(svg);

    var rule = document.createElementNS(svgNS, 'line');
    rule.setAttribute('x1', X0);
    rule.setAttribute('y1', TIMELINE_Y);
    rule.setAttribute('x2', X1);
    rule.setAttribute('y2', TIMELINE_Y);
    rule.setAttribute('stroke', HF.token('--yz-rule'));
    rule.setAttribute('stroke-width', '2');
    var ruleLen = X1 - X0;
    rule.setAttribute('stroke-dasharray', String(ruleLen));
    rule.setAttribute('stroke-dashoffset', String(ruleLen));
    svg.appendChild(rule);

    var markers = markerX.map(function (x) {
      var m = document.createElementNS(svgNS, 'circle');
      m.setAttribute('cx', x);
      m.setAttribute('cy', TIMELINE_Y);
      m.setAttribute('r', '8');
      m.setAttribute('fill', HF.token('--yz-rule'));
      gsap.set(m, { opacity: 0 });
      svg.appendChild(m);
      return m;
    });

    var labels = markerX.map(function (x, i) {
      var l = document.createElement('div');
      l.textContent = 'beat ' + (i + 1);
      l.style.cssText =
        'position:absolute;left:' +
        (x - 40) +
        'px;top:' +
        (TIMELINE_Y + 24) +
        'px;width:80px;text-align:center;' +
        'font-family:var(--yz-font-mono);font-size:12px;color:var(--yz-signal);opacity:0;';
      wrap.appendChild(l);
      return l;
    });

    var circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cy', TIMELINE_Y);
    circle.setAttribute('r', '14');
    circle.setAttribute('fill', HF.token('--yz-fg'));
    gsap.set(circle, { opacity: 0 });
    svg.appendChild(circle);

    var durFast = HF.tokenSeconds('--yz-dur-fast');
    var HOLD = 0.4; // "hold at each marker is long enough to read as a stop"

    var tl = gsap.timeline();

    // Beat 1 — rule draws left-to-right, 4 markers appear unlit.
    tl.to(rule, { strokeDashoffset: 0, duration: HF.tokenSeconds('--yz-dur-slow'), ease: 'yzEase' }, beats.b1.rel - HF.tokenSeconds('--yz-dur-slow'));
    tl.to(markers, { opacity: 1, duration: durFast, stagger: durFast / 4, ease: 'yzEase' }, beats.b1.rel - durFast);

    // Beat 2 — circle appears at marker 1.
    tl.set(circle, { attr: { cx: markerX[0] } }, beats.b2.rel - 0.01);
    tl.to(circle, { opacity: 1, duration: durFast, ease: 'yzEase' }, beats.b2.rel - durFast);

    // Beat 3 — circle steps 1→2, holds; marker 2 lights + "beat 1".
    tl.to(circle, { attr: { cx: markerX[1] }, duration: durFast, ease: 'yzEase' }, beats.b3.rel - durFast);
    tl.set(markers[1], { attr: { fill: HF.token('--yz-signal') } }, beats.b3.rel - 0.01);
    tl.to(labels[0], { opacity: 1, duration: durFast, ease: 'yzEase' }, beats.b3.rel - durFast);

    // Beat 4 — circle steps 2→3, holds; marker 3 lights + "beat 2".
    tl.to(circle, { attr: { cx: markerX[2] }, duration: durFast, ease: 'yzEase' }, beats.b4.rel - durFast);
    tl.set(markers[2], { attr: { fill: HF.token('--yz-signal') } }, beats.b4.rel - 0.01);
    tl.to(labels[1], { opacity: 1, duration: durFast, ease: 'yzEase' }, beats.b4.rel - durFast);

    // Beat 5 — circle steps 3→4, holds; marker 4 lights + "beat 3".
    tl.to(circle, { attr: { cx: markerX[3] }, duration: durFast, ease: 'yzEase' }, beats.b5.rel - durFast);
    tl.set(markers[3], { attr: { fill: HF.token('--yz-signal') } }, beats.b5.rel - 0.01);
    tl.to(labels[2], { opacity: 1, duration: durFast, ease: 'yzEase' }, beats.b5.rel - durFast);

    // Beat 6 — "beat 4" completes the set under marker 1; all four hold lit.
    tl.set(markers[0], { attr: { fill: HF.token('--yz-signal') } }, beats.b6.rel - 0.01);
    tl.to(labels[3], { opacity: 1, duration: durFast, ease: 'yzEase' }, beats.b6.rel - durFast);

    return {
      timeline: tl,
      duration: 14.151,
      state: { markerX: markerX, TIMELINE_Y: TIMELINE_Y, markers: markers, labels: labels, circle: circle, rule: rule },
    };
  };
})(window.HF);
