/*
 * Scene 5 [Action]: The gap
 * Return to full-bleed --yz-ink, no diagram. Two stacked lines,
 * --yz-font-display, ~68px. Line 1 --yz-muted: "The document you're
 * staring at is rarely the mistake." Line 2 --yz-fg: "The mistake is one
 * document upstream, and it's still there." — "upstream" carries
 * --yz-signal. Final beat: everything drops away except a single mono
 * line, bottom-left, --yz-muted — the Substack handle.
 *
 * Beat 1 (trigger "rarely the mistake"): line 1 fades up --yz-muted.
 * Beat 2 (trigger "one document upstream, and it's still there"): line 2
 *   fades up --yz-fg; "upstream" carries --yz-signal.
 * Beat 3 (trigger "I stopped fixing documents"): hold, no motion, 800ms
 *   (explicit design-brief hold — a deliberate absence of motion, not a
 *   timing derivation).
 * Beat 4 (trigger "every time"): lines fade, mono handle fades up
 *   bottom-left.
 */
(function (HF) {
  HF.scenes.scene5 = function (container, beats) {
    var wrap = document.createElement('div');
    wrap.style.cssText =
      'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;' +
      'justify-content:center;gap:24px;background:var(--yz-ink);padding:0 var(--yz-gutter);';
    container.appendChild(wrap);

    var line1 = document.createElement('div');
    line1.textContent = "The document you're staring at is rarely the mistake.";
    line1.style.cssText =
      'font-family:var(--yz-font-display);font-weight:' +
      HF.token('--yz-w-reg') +
      ';font-size:68px;line-height:1.2;color:var(--yz-muted);text-align:center;opacity:0;';

    var line2 = document.createElement('div');
    line2.style.cssText =
      'font-family:var(--yz-font-display);font-weight:' +
      HF.token('--yz-w-reg') +
      ';font-size:68px;line-height:1.2;color:var(--yz-fg);text-align:center;opacity:0;';
    line2.appendChild(document.createTextNode('The mistake is one document '));
    var signalWord = document.createElement('span');
    signalWord.textContent = 'upstream';
    signalWord.style.color = 'var(--yz-fg)';
    line2.appendChild(signalWord);
    line2.appendChild(document.createTextNode(", and it's still there."));

    wrap.appendChild(line1);
    wrap.appendChild(line2);

    var handle = document.createElement('div');
    handle.textContent = '[ substack handle ]';
    handle.style.cssText =
      'position:absolute;left:var(--yz-gutter);bottom:64px;' +
      'font-family:var(--yz-font-mono);font-size:16px;color:var(--yz-muted);opacity:0;';
    container.appendChild(handle);

    var durSlow = HF.tokenSeconds('--yz-dur-slow');

    var tl = gsap.timeline();

    // Beat 1 — line 1 fades up, --yz-muted.
    tl.to(line1, { opacity: 1, duration: durSlow, ease: 'yzEase' }, beats.b1.rel - durSlow);

    // Beat 2 — line 2 fades up, --yz-fg; "upstream" carries --yz-signal.
    tl.to(line2, { opacity: 1, duration: durSlow, ease: 'yzEase' }, beats.b2.rel - durSlow);
    tl.to(signalWord, { color: HF.token('--yz-signal'), duration: durSlow, ease: 'yzEase' }, beats.b2.rel - durSlow);

    // Beat 3 — hold, no motion, 800ms (explicit design-brief duration, a
    // deliberate absence of motion between Beats 2 and 3's settle points).
    // (No tween: this beat is the hold itself.)

    // Beat 4 — lines fade, mono handle fades up bottom-left.
    tl.to([line1, line2], { opacity: 0, duration: durSlow, ease: 'yzEase' }, beats.b4.rel - durSlow);
    tl.to(handle, { opacity: 1, duration: durSlow, ease: 'yzEase' }, beats.b4.rel - durSlow);

    return { timeline: tl, duration: beats.b4.rel };
  };
})(window.HF);
