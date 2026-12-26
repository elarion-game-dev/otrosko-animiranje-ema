// The birthday card's story: tap the envelope, the card slides out and the lights go down; blow out the candles, and
// the card opens on the message and the gift. card.css knows how each data-state looks at rest; the animations here
// only lead from one to the next, so a visitor who prefers less motion gets the same card without them.
(() => {
  const root = document.documentElement;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || !Element.prototype.animate;
  const EASE = 'cubic-bezier(.2, .7, .2, 1)';
  const card = $('.card');
  const cover = $('.cover');
  const go = $('.go');
  const gift = $('.gift');
  history.scrollRestoration = 'manual';

  // Animations hold their last frame until the next state's styles take over (release).
  let held = [];
  const play = (el, frames, options) => {
    if (reduce) return Promise.resolve();
    const animation = el.animate(frames, { fill: 'both', easing: EASE, ...options });
    held.push(animation);
    return animation.finished.catch(() => {});
  };
  const release = () => {
    for (const animation of held) animation.cancel();
    held = [];
  };
  const wait = (ms) => (reduce ? Promise.resolve() : new Promise((done) => setTimeout(done, ms)));

  function setState(state) {
    root.dataset.state = state;
    if (go.dataset[state]) go.textContent = go.dataset[state];
  }

  async function openEnvelope() {
    const onButton = document.activeElement === go; // hidden while the envelope opens, it loses the focus
    if (!reduce) await slideOut();
    setState('cover');
    release();
    if (onButton) go.focus({ preventScroll: true });
  }

  async function slideOut() {
    setState('opening');
    const [inside, pocket, flap, front] = ['.env-inside', '.env-pocket', '.env-flap', '.env-front'].map($);
    const back = [inside, pocket, flap];
    const w = card.offsetWidth;
    const eh = pocket.offsetHeight;
    const turn = (deg) => `perspective(1100px) rotateY(${deg}deg)`;

    // Turn the envelope over
    for (const el of back) el.style.visibility = 'hidden';
    await play(front, [{ transform: turn(0) }, { transform: turn(-90) }], { duration: 280, easing: 'ease-in' });
    front.style.visibility = 'hidden';
    for (const el of back) el.style.visibility = '';
    await Promise.all(back.map((el) => play(el, [{ transform: turn(90) }, { transform: 'perspective(1100px) rotateY(0deg)' }], { duration: 420 })));

    // Break the seal
    await play($('.seal'), [{ transform: 'scale(1)' }, { transform: 'scale(1.14)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-in-out' });
    const fall = (dx, deg) => [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx / 2}px, -10px) rotate(${deg / 2}deg)`, opacity: 1, offset: 0.35 }, { transform: `translate(${dx}px, 110px) rotate(${deg}deg)`, opacity: 0 }];
    play($('.half.l'), fall(-34, -50), { duration: 620, easing: 'ease-in' });
    play($('.half.r'), fall(34, 50), { duration: 620, easing: 'ease-in' });
    await wait(240);

    // Lift the flap: the outside up to edge-on, then the lined inside
    const lift = (deg) => `perspective(1100px) rotateX(${deg}deg)`;
    await play($('.flap-closed'), [{ transform: lift(0) }, { transform: lift(90) }], { duration: 260, easing: 'ease-in' });
    $('.flap-closed').style.visibility = 'hidden';
    $('.flap-open').style.visibility = 'visible';
    await play($('.flap-open'), [{ transform: lift(-90) }, { transform: lift(0) }], { duration: 320 });

    // The card lies on its side in the envelope. It slides up, then turns upright and comes closer.
    card.style.visibility = 'visible';
    const lying = 'rotate(-90deg) scale(.744)';
    const drop = eh * 0.5;
    for (const el of back) play(el, [{ transform: 'none' }, { transform: `translateY(${drop}px)` }], { duration: 850, easing: 'ease-in-out' });
    await play(card, [{ transform: `translateY(0px) ${lying}` }, { transform: `translateY(${-eh * 0.56}px) ${lying}` }], { duration: 850, easing: 'ease-in-out' });
    card.style.zIndex = 6;
    for (const el of back) play(el, [{ transform: `translateY(${drop}px)`, opacity: 1 }, { transform: `translateY(${drop + innerHeight * 0.7}px) rotate(5deg)`, opacity: 0 }], { duration: 750, easing: 'ease-in' });
    await play(card, [{ transform: `translateY(${-eh * 0.56}px) ${lying}` }, { transform: `translateY(${-w * 0.06}px) rotate(3deg) scale(1.03)`, offset: 0.7 }, { transform: 'translateY(0px) rotate(0deg) scale(1)' }], { duration: 950, easing: 'ease-in-out' });
    card.style.visibility = card.style.zIndex = '';
  }

  async function blowOut() {
    setState('blowing');
    const flames = $$('.flame');
    const smoke = $$('.smoke');
    flames.forEach((flame, i) => {
      play(flame, [{ transform: 'none', opacity: 1 }, { transform: 'skewX(-32deg) scale(1.1, .8)', opacity: 1, offset: 0.55 }, { transform: 'skewX(-55deg) scale(.2, .1)', opacity: 0 }], { duration: 420, delay: i * 85, easing: 'ease-in' });
      play(smoke[i], [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 0.9, offset: 0.25 }, { opacity: 0, transform: 'translateY(-26px)' }], { duration: 1300, delay: 360 + i * 85, easing: 'ease-out' });
    });
    await wait(1150);
    await openCard();
  }

  async function openCard() {
    const before = card.getBoundingClientRect();
    const words = splitWords();
    setState('open');
    scrollTo(0, 0);
    const after = card.getBoundingClientRect();
    if (!reduce) {
      confetti(before.left + before.width / 2, before.top + before.height * 0.5, 150);
      balloons();
      cover.style.display = 'grid';
      const wide = getComputedStyle($('.leaf')).display !== 'none';
      const leaf = wide ? $('.leaf') : null;
      if (leaf) leaf.style.visibility = 'hidden';
      const swing = (deg) => `perspective(1600px) rotateY(${deg}deg)`;
      for (const word of words) word.style.opacity = 0;
      // From where the closed card stood to where the open one lies, growing to the length of the message
      play(card, [{ transform: `translate(${before.left - after.left}px, ${before.top - after.top}px)` }, { transform: 'none' }], { duration: 1100, easing: 'ease-in-out' });
      play(card, [{ height: `${before.height}px` }, { height: `${after.height}px` }], { duration: 1100, easing: 'ease-in-out' });
      play(card, [{ width: `${before.width}px` }, { width: `${after.width}px` }], { duration: 560, easing: 'ease-in-out' });
      play($('.inside'), [{ clipPath: `inset(0 0 ${Math.max(0, after.height - before.height)}px 0)` }, { clipPath: 'inset(0 0 0px 0)' }], { duration: 1100, easing: 'ease-in-out' });
      await play(cover, [{ transform: swing(0) }, { transform: swing(-90) }], { duration: 620, easing: 'ease-in' });
      cover.style.display = '';
      if (leaf) {
        leaf.style.visibility = '';
        play(leaf, [{ transform: swing(90) }, { transform: swing(0) }], { duration: 560 });
      }
      // The message appears word by word, as if it were being written: a long one faster, never over 5 seconds
      const step = Math.min(60, 5000 / Math.max(1, words.length));
      words.forEach((word, i) => {
        play(word, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: i * step, easing: 'ease-out' });
        word.style.opacity = '';
      });
    }
    const message = $('.message');
    message.tabIndex = -1;
    message.focus({ preventScroll: true });
    watchGift();
  }

  /** Every word of the message in a span of its own. */
  function splitWords() {
    if (reduce) return [];
    const words = [];
    const walker = document.createTreeWalker($('.message'), NodeFilter.SHOW_TEXT);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (const text of texts) {
      const parts = text.data.split(/(\s+)/).map((part) => {
        if (!part.trim()) return part;
        const span = document.createElement('span');
        span.textContent = part;
        words.push(span);
        return span;
      });
      text.replaceWith(...parts);
    }
    return words;
  }

  /** The box stays closed while she reads. It opens once she has scrolled down to it: all of it in view, clear of the bottom edge. */
  function watchGift() {
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        seen.disconnect();
        openGift();
      },
      { threshold: 0.95, rootMargin: `0px 0px ${-Math.round(Math.min(120, innerHeight * 0.2))}px 0px` }
    );
    seen.observe($('.gift-art'));
  }

  async function openGift() {
    const lid = $('.lid');
    const mini = $('.mini');
    const box = $('.gift-art');
    await play(box, [0, -3, 3, -3, 3, -2, 0].map((deg) => ({ transform: `rotate(${deg}deg)` })), { duration: 700, easing: 'ease-in-out' });
    const from = [getComputedStyle(lid).transform, getComputedStyle(mini).transform];
    gift.classList.add('is-open');
    const to = [getComputedStyle(lid).transform, getComputedStyle(mini).transform];
    play(lid, [{ transform: from[0] }, { transform: 'translate(40px, -120px) rotate(-30deg)', offset: 0.45, easing: 'ease-in' }, { transform: to[0] }], { duration: 900, easing: 'ease-out' });
    play(mini, [{ transform: from[1] }, { transform: 'translateY(-12px) scale(1.04)', offset: 0.75 }, { transform: to[1] }], { duration: 900, delay: 120, easing: 'ease-out' });
    if (reduce) return;
    const r = box.getBoundingClientRect();
    confetti(r.left + r.width / 2, r.top + r.height * 0.6, 60);
  }

  /** Balloons float up behind the card, once. */
  function balloons() {
    $$('.balloon').forEach((el, i, all) => {
      const x = ((i + 0.5) / all.length) * innerWidth - el.clientWidth / 2;
      const sway = i % 2 ? 26 : -26;
      const rise = innerHeight + el.clientHeight * 1.2;
      const at = (t) => `translate(${x + Math.sin(t * 7 + i) * sway}px, ${-rise * t}px) rotate(${Math.cos(t * 7 + i) * 4}deg)`;
      const frames = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((t) => ({ transform: at(t), visibility: 'visible' }));
      el.animate(frames, { duration: 5200 + (i % 3) * 1300, delay: (i * 370) % 1500, easing: 'linear' });
    });
  }

  /** Paper confetti thrown up from a point on the screen; it tumbles, slows down in the air and falls out of view. */
  function confetti(x, y, count) {
    const canvas = $('.confetti');
    const ctx = canvas.getContext('2d');
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.style.display = 'block';
    canvas.width = innerWidth * ratio;
    canvas.height = innerHeight * ratio;
    const colors = ['#e39a86', '#ebc66f', '#9cc29a', '#8fb0d6', '#b9a3d6', '#3f5a8a'];
    const power = Math.min(1.25, Math.max(0.8, innerHeight / 800));
    const pieces = Array.from({ length: count }, (_, i) => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.5;
      const speed = (380 + Math.random() * 900) * power;
      return { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 12, flip: 4 + Math.random() * 8, size: 6 + Math.random() * 6, kind: i % 4, color: colors[i % 6] };
    });
    let last = performance.now();
    const started = last;
    const run = (confetti.run = (confetti.run || 0) + 1); // a newer burst takes the canvas over
    const frame = (now) => {
      if (run !== confetti.run) return;
      const dt = Math.min(0.04, Math.max(0, now - last) / 1000);
      last = now;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      let flying = 0;
      for (const p of pieces) {
        p.vx *= 1 - 1.5 * dt;
        p.vy += (760 - p.vy * 2.6) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.turn += p.spin * dt;
        if (p.y > innerHeight + 20) continue;
        flying++;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.turn);
        ctx.scale(1, Math.cos(((now - started) / 1000) * p.flip + p.size));
        ctx.fillStyle = p.color;
        if (p.kind === 0) {
          ctx.beginPath();
          ctx.arc(0, 0, p.size / 2, 0, 7);
          ctx.fill();
        } else ctx.fillRect(-p.size / 2, -p.size / (p.kind === 1 ? 5 : 1.6), p.size, p.size / (p.kind === 1 ? 2.5 : 0.8));
        ctx.restore();
      }
      if (flying && now - started < 9000) requestAnimationFrame(frame);
      else canvas.style.display = 'none';
    };
    requestAnimationFrame(frame);
  }

  // A tap anywhere takes the story on. The listener is on <main> because iPhones send no taps on plain areas to document.
  const next = () => {
    if (root.dataset.state === 'sealed') openEnvelope();
    else if (root.dataset.state === 'cover') blowOut();
  };
  $('main').addEventListener('click', next);
  // The gift itself leads to the site too, like its button. Tapped while still closed, it comes into view and opens first.
  $('.gift-link').addEventListener('click', (event) => {
    if (gift.classList.contains('is-open')) return;
    event.preventDefault();
    gift.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  });
  $('.again').addEventListener('click', () => location.reload());
})();
