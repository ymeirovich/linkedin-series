/*
 * Scene 4 [Concept]: The subtitle file drives it
 * Same timeline, same four markers, held from Scene 3 (rule fully drawn, all
 * four markers signal-lit, all four "beat N" labels visible, circle resting
 * at marker 4). A subtitle strip of real SRT timecodes fades up beneath it;
 * leader lines connect each timecode to its marker. On the final beats the
 * narration "changes": timecodes update, markers reposition, and the circle
 * re-steps the whole timeline in one continuous, unsnapped pass — the
 * deliberate opposite of Scene 2's repair motion.
 *
 * The four timecodes shown are the real settle timestamps this build derived
 * for Scene 3's own four marker-lighting events (marker 1 @ Scene 3 Beat 6 /
 * 37.753s, marker 2 @ Beat 3 / 31.761s, marker 3 @ Beat 4 / 32.866s, marker 4
 * @ Beat 5 / 35.155s) — genuine values, not placeholders. The "re-recorded"
 * values shown after Beat 4 are illustrative only: no second SRT export
 * exists for this build, so they are not claimed as derived timing (see
 * TIMING-MANIFEST.md).
 *
 * Beat 1 (interpolated, cue 16): SRT timecode strip fades up, --yz-font-mono.
 * Beat 2 (cue 16 end): leader lines draw to each marker, --yz-signal-dim.
 * Beat 3 (cue 17 end): circle replays all four steps, landing on timecodes.
 * Beat 4 (interpolated, cue 18): timecode values change in place, --yz-signal flash.
 * Beat 5 (cue 18 end): markers reposition, circle re-steps in one smooth pass.
 * Beat 6 (cue 19 end): hold, everything settled and lit.
 */
(function (HF) {
  HF.scenes.scene4 = function (container, beats) {
    var GUTTER = 96;
    var TIMELINE_Y = 1080 / 2 - 60; // shifted up to make room for the timecode strip
    var X0 = GUTTER;
    var X1 = 1920 - GUTTER;
    var markerX = [X0, X0 + (X1 - X0) / 3, X0 + (2 * (X1 - X0)) / 3, X1];
    var newMarkerOffset = [-24, 12, -12, 24];

    // Real Scene 3 settle timestamps, indexed by marker (see header note).
    var oldSeconds = [37.753, 31.761, 32.866, 35.155];
    var newSecondsIllustrative = [37.219, 31.298, 32.312, 34.617];

    function fmt(s) {
      var m = Math.floor(s / 60);
      var rem = (s - m * 60).toFixed(3);
      return (m < 10 ? '0' + m : m) + ':' + (rem < 10 ? '0' + rem : rem);
    }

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
    svg.appendChild(rule);

    var markers = markerX.map(function (x) {
      var m = document.createElementNS(svgNS, 'circle');
      m.setAttribute('cx', x);
      m.setAttribute('cy', TIMELINE_Y);
      m.setAttribute('r', '8');
      m.setAttribute('fill', HF.token('--yz-signal'));
      svg.appendChild(m);
      return m;
    });

    var labels = markerX.map(function (x, i) {
      var l = document.createElement('div');
      l.textContent = 'beat ' + (i === 0 ? 4 : i);
      l.style.cssText =
        'position:absolute;left:' +
        (x - 40) +
        'px;top:' +
        (TIMELINE_Y + 24) +
        'px;width:80px;text-align:center;' +
        'font-family:var(--yz-font-mono);font-size:12px;color:var(--yz-signal);';
      wrap.appendChild(l);
      return l;
    });

    var circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cy', TIMELINE_Y);
    circle.setAttribute('cx', markerX[3]);
    circle.setAttribute('r', '14');
    circle.setAttribute('fill', HF.token('--yz-fg'));
    svg.appendChild(circle);

    var strip = document.createElement('div');
    strip.style.cssText = 'position:absolute;inset:0;opacity:0;';
    wrap.appendChild(strip);

    // Two stacked text nodes per marker (old / re-recorded value) so the
    // Beat 4 value-change is a plain opacity + color crossfade — seek-safe
    // at any scrub position, unlike an imperative textContent swap (which
    // depends on a callback firing during forward playback and is skipped
    // when GSAP's timeline.seek() suppresses events, as it does by default).
    var oldTimecodeEls = markerX.map(function (x, i) {
      var t = document.createElement('div');
      t.textContent = fmt(oldSeconds[i]);
      t.style.cssText =
        'position:absolute;left:' +
        (x - 50) +
        'px;top:' +
        (TIMELINE_Y + 64) +
        'px;width:100px;text-align:center;' +
        'font-family:var(--yz-font-mono);font-size:12px;color:var(--yz-muted);';
      strip.appendChild(t);
      return t;
    });
    var newTimecodeEls = markerX.map(function (x, i) {
      var t = document.createElement('div');
      t.textContent = fmt(newSecondsIllustrative[i]);
      t.style.cssText =
        'position:absolute;left:' +
        (x - 50) +
        'px;top:' +
        (TIMELINE_Y + 64) +
        'px;width:100px;text-align:center;opacity:0;' +
        'font-family:var(--yz-font-mono);font-size:12px;color:var(--yz-signal);';
      strip.appendChild(t);
      return t;
    });

    var leaders = markerX.map(function (x) {
      var l = document.createElementNS(svgNS, 'line');
      l.setAttribute('x1', x);
      l.setAttribute('y1', TIMELINE_Y + 12);
      l.setAttribute('x2', x);
      l.setAttribute('y2', TIMELINE_Y + 58);
      l.setAttribute('stroke', HF.token('--yz-signal-dim'));
      l.setAttribute('stroke-width', '1');
      var len = 46;
      l.setAttribute('stroke-dasharray', String(len));
      l.setAttribute('stroke-dashoffset', String(len));
      svg.appendChild(l);
      return l;
    });

    var durFast = HF.tokenSeconds('--yz-dur-fast');
    var durSlow = HF.tokenSeconds('--yz-dur-slow');

    var tl = gsap.timeline();

    // Beat 1 — SRT timecode strip fades up beneath the timeline.
    tl.to(strip, { opacity: 1, duration: durSlow, ease: 'yzEase' }, beats.b1.rel - durSlow);

    // Beat 2 — leader lines draw from each timecode to its marker.
    tl.to(leaders, { strokeDashoffset: 0, duration: durSlow, stagger: durFast / 4, ease: 'yzEase' }, beats.b2.rel - durSlow);

    // Beat 3 — circle replays all four steps, landing on the displayed timecodes.
    var replaySteps = 3;
    var replayStart = beats.b3.rel - replaySteps * durFast;
    tl.set(circle, { attr: { cx: markerX[0] } }, replayStart);
    for (var i = 1; i < markerX.length; i++) {
      tl.to(circle, { attr: { cx: markerX[i] }, duration: durFast, ease: 'yzEase' }, replayStart + (i - 1) * durFast);
    }

    // Beat 4 — timecode values change in place, --yz-signal flash.
    tl.to(oldTimecodeEls, { color: HF.token('--yz-signal'), duration: durFast / 2, ease: 'yzEase' }, beats.b4.rel - durFast);
    tl.to(oldTimecodeEls, { opacity: 0, duration: durFast / 2, ease: 'yzEase' }, beats.b4.rel - durFast / 2);
    tl.to(newTimecodeEls, { opacity: 1, duration: durFast / 2, ease: 'yzEase' }, beats.b4.rel - durFast / 2);
    tl.to(newTimecodeEls, { color: HF.token('--yz-muted'), duration: durFast / 2, ease: 'yzEase' }, beats.b4.rel);

    // Beat 5 — markers reposition, circle re-steps the full timeline in one
    // continuous, unsnapped pass (deliberately the opposite of Scene 2's snap).
    var newMarkerX = markerX.map(function (x, i) {
      return x + newMarkerOffset[i];
    });
    markers.forEach(function (m, i) {
      tl.to(m, { attr: { cx: newMarkerX[i] }, duration: durSlow, ease: 'yzEase' }, beats.b5.rel - durSlow);
    });
    leaders.forEach(function (l, i) {
      tl.to(l, { attr: { x1: newMarkerX[i], x2: newMarkerX[i] }, duration: durSlow, ease: 'yzEase' }, beats.b5.rel - durSlow);
    });
    labels.forEach(function (l, i) {
      tl.to(l, { left: newMarkerX[i] - 40, duration: durSlow, ease: 'yzEase' }, beats.b5.rel - durSlow);
    });
    oldTimecodeEls.concat(newTimecodeEls).forEach(function (t, i) {
      tl.to(t, { left: newMarkerX[i % 4] - 50, duration: durSlow, ease: 'yzEase' }, beats.b5.rel - durSlow);
    });
    tl.fromTo(
      circle,
      { attr: { cx: newMarkerX[0] } },
      { attr: { cx: newMarkerX[3] }, duration: durSlow, ease: 'yzEase' },
      beats.b5.rel - durSlow
    );

    // Beat 6 — hold, everything settled and lit. No further motion.

    return { timeline: tl, duration: 14.523 };
  };
})(window.HF);
