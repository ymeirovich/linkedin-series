/*
 * Scene 2 [Concept]: The wrong direction
 * Two labelled --yz-panel nodes on a horizontal axis, hairline --yz-rule
 * borders, --yz-radius. Left node "animation", right node "voice track".
 * An arrow runs right-to-left (animation fitted TO the voice). Final beat:
 * voice node shifts, arrow snaps and redraws in --yz-break.
 *
 * Beat 1 (cue 5 end): both nodes draw in, hairline then fill.
 * Beat 2 (cue 6 end, Avatar-Script wording): arrow draws right-to-left, muted.
 * Beat 3 (cue 7 end): arrow endpoints nudge to meet, 3 small corrections.
 * Beat 4 (cue 8 end, Avatar-Script wording): voice node jumps 120px, arrow
 *   snaps + redraws in --yz-break, --yz-ease-in.
 */
(function (HF) {
  HF.scenes.scene2 = function (container, beats) {
    var NODE_W = 360;
    var NODE_H = 180;
    var Y = 1080 / 2 - NODE_H / 2;
    var LEFT_X = 96;
    var RIGHT_X = 1920 - 96 - NODE_W;
    var AXIS_Y = 1080 / 2;

    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:absolute;inset:0;background:var(--yz-ink);';
    container.appendChild(wrap);

    function makeNode(x, label) {
      var el = document.createElement('div');
      el.style.cssText =
        'position:absolute;left:' +
        x +
        'px;top:' +
        Y +
        'px;width:' +
        NODE_W +
        'px;height:' +
        NODE_H +
        'px;border-radius:var(--yz-radius);' +
        'border:1px solid var(--yz-rule);background:transparent;' +
        'display:flex;align-items:center;justify-content:center;' +
        'opacity:0;';
      var text = document.createElement('span');
      text.textContent = label;
      text.style.cssText = 'font-family:var(--yz-font-mono);font-size:20px;color:var(--yz-fg);';
      el.appendChild(text);
      wrap.appendChild(el);
      return el;
    }

    var leftNode = makeNode(LEFT_X, 'animation');
    var rightNode = makeNode(RIGHT_X, 'voice track');

    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '1920');
    svg.setAttribute('height', '1080');
    svg.style.cssText = 'position:absolute;inset:0;';
    wrap.appendChild(svg);

    var arrowStartX = RIGHT_X; // right node's left edge
    var arrowEndX = LEFT_X + NODE_W; // left node's right edge

    var line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', arrowStartX);
    line.setAttribute('y1', AXIS_Y);
    line.setAttribute('x2', arrowEndX);
    line.setAttribute('y2', AXIS_Y);
    line.setAttribute('stroke', HF.token('--yz-muted'));
    line.setAttribute('stroke-width', '2');
    svg.appendChild(line);

    var head = document.createElementNS(svgNS, 'polygon');
    var headSize = 10;
    head.setAttribute(
      'points',
      arrowEndX +
        ',' +
        AXIS_Y +
        ' ' +
        (arrowEndX + headSize) +
        ',' +
        (AXIS_Y - headSize) +
        ' ' +
        (arrowEndX + headSize) +
        ',' +
        (AXIS_Y + headSize)
    );
    head.setAttribute('fill', HF.token('--yz-muted'));
    svg.appendChild(head);

    var arrowLen = arrowStartX - arrowEndX;
    line.setAttribute('stroke-dasharray', String(arrowLen));
    line.setAttribute('stroke-dashoffset', String(arrowLen));
    gsap.set([line, head], { opacity: 0 });

    var durBase = HF.tokenSeconds('--yz-dur-base');
    var durSlow = HF.tokenSeconds('--yz-dur-slow');
    var durFast = HF.tokenSeconds('--yz-dur-fast');

    var tl = gsap.timeline();

    // Beat 1 — both nodes draw in: hairline first, then fill.
    tl.to(
      [leftNode, rightNode],
      { opacity: 1, duration: durBase, ease: 'yzEase' },
      beats.b1.rel - 2 * durBase
    );
    tl.to(
      [leftNode, rightNode],
      { backgroundColor: HF.token('--yz-panel'), duration: durBase, ease: 'yzEase' },
      beats.b1.rel - durBase
    );

    // Beat 2 — arrow draws right-to-left, muted.
    tl.to(
      [line, head],
      { opacity: 1, duration: 0.01 },
      beats.b2.rel - durSlow
    );
    tl.to(
      line,
      { strokeDashoffset: 0, duration: durSlow, ease: 'yzEase' },
      beats.b2.rel - durSlow
    );

    // Beat 3 — arrow endpoint nudges to meet, 3 small corrections.
    var nudge = durFast / 3;
    var b3Start = beats.b3.rel - nudge * 3;
    [4, -4, 0].forEach(function (dx, i) {
      tl.to([line, head], { x: dx, duration: nudge, ease: 'yzEase' }, b3Start + i * nudge);
    });

    // Beat 4 — voice node jumps 120px, arrow snaps + redraws in --yz-break.
    tl.to(
      rightNode,
      { x: -120, duration: durFast, ease: 'yzEaseIn' },
      beats.b4.rel - durFast
    );
    tl.to(
      [line, head],
      { opacity: 0, duration: durFast / 2, ease: 'yzEaseIn' },
      beats.b4.rel - durFast
    );
    tl.set(line, {
      attr: {
        x1: RIGHT_X - 120,
        x2: arrowEndX,
        stroke: HF.token('--yz-break'),
      },
    }, beats.b4.rel - durFast / 2);
    tl.set(head, {
      attr: {
        points:
          arrowEndX +
          ',' +
          AXIS_Y +
          ' ' +
          (arrowEndX + headSize) +
          ',' +
          (AXIS_Y - headSize) +
          ' ' +
          (arrowEndX + headSize) +
          ',' +
          (AXIS_Y + headSize),
        fill: HF.token('--yz-break'),
      },
    }, beats.b4.rel - durFast / 2);
    tl.to(
      [line, head],
      { opacity: 1, duration: durFast / 2, ease: 'yzEaseIn' },
      beats.b4.rel - durFast / 2
    );

    return { timeline: tl, duration: 12.131 };
  };
})(window.HF);
