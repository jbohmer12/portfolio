import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
const root = document.documentElement;
root.classList.add('js', 'anim-ready'); // anim-ready tells the head watchdog the script loaded

// ── Signal background ──────────────────────────────────────
// Three.js is loaded lazily so text and layout paint first.
type Signal = { setPalette: (p: [string, string, string]) => void; setIntensity: (v: number) => void };
let signal: Signal | null = null;
const queued: { palette?: [string, string, string]; intensity?: number } = {};
// A still frame of the patch (.signal-still) sits behind the canvas. It shows while
// Three.js loads and stays if WebGL can't run, so the hero is never a black screen.
const still = document.querySelector<HTMLElement>('.signal-still');
let glFailed = false;
const signalProxy: Signal = {
  setPalette: (p) => { signal ? signal.setPalette(p) : (queued.palette = p); },
  setIntensity: (v) => {
    signal ? signal.setIntensity(v) : (queued.intensity = v);
    if (glFailed && still) still.style.opacity = String(Math.max(0.3, Math.min(1, v)));
  },
};
const markNoGl = () => {
  glFailed = true;
  signal = null;
  root.classList.add('no-gl');
  if (still && queued.intensity !== undefined) still.style.opacity = String(Math.max(0.3, Math.min(1, queued.intensity)));
};
const canvas = document.getElementById('gl') as HTMLCanvasElement | null;
const pagePalette = document.body.dataset.palette?.split(',') as [string, string, string] | undefined;
// Home and About use the default palette; project pages keep their own colors in both themes.
const isDefaultPage = !pagePalette || document.body.dataset.defaultPalette === 'true';
const INK: [string, string, string] = ['#ffffff', '#ffffff', '#08080a']; // white lines, inverted to black in light mode
const isLight = () => root.dataset.theme === 'light';
const basePaletteFor = (): [string, string, string] =>
  isDefaultPage && isLight() ? INK : ((pagePalette ?? ['#ff3b1f', '#ff8a00', '#0d0606']) as [string, string, string]);
signalProxy.setPalette(basePaletteFor());
if (!fine) signalProxy.setIntensity(0.8);
if (canvas) {
  import('./signal')
    .then(({ initSignal }) => {
      signal = initSignal(canvas, queued.palette, markNoGl);
      if (!signal) return markNoGl();
      if (queued.intensity !== undefined) signal.setIntensity(queued.intensity);
    })
    .catch(markNoGl);
}
let atBase = true;
window.addEventListener('themechange', () => { if (atBase) signalProxy.setPalette(basePaletteFor()); });

// ── Smooth scroll ──────────────────────────────────────────
let lenis: Lenis | null = null;
if (!reduce) {
  lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 1 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis!.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

// ── Split text into masked lines ───────────────────────────
function splitLines(el: HTMLElement) {
  // Wrap words, measure line breaks, regroup into masked lines.
  const text = el.innerHTML.replace(/<br[^>]*>/gi, ' \n ');
  const tokens = text.split(/\s+/).filter(Boolean);
  el.innerHTML = tokens.map((w) => (w === '\n' ? '<br data-br>' : `<span class="w" style="display:inline-block">${w}</span>`)).join(' ');
  const lines: string[][] = [];
  let lastTop: number | null = null;
  el.querySelectorAll<HTMLElement>('.w, [data-br]').forEach((node) => {
    if (node.hasAttribute('data-br')) { lastTop = null; return; }
    const top = node.offsetTop;
    if (lastTop === null || Math.abs(top - lastTop) > 4) { lines.push([]); lastTop = top; }
    lines[lines.length - 1].push(node.innerHTML);
  });
  el.innerHTML = lines.map((l) => `<span class="line-mask"><span class="line-inner">${l.join(' ')}</span></span>`).join('');
}

// Don't let a slow font load hold the headings back: split after 1.5 s at most.
Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]).then(() => {
  document.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
    if (el.classList.contains('is-split')) return;
    splitLines(el);
    const inners = el.querySelectorAll('.line-inner');
    if (!reduce) gsap.set(inners, { yPercent: 105 });
    el.classList.add('is-split');
    if (reduce) return;
    const immediate = el.hasAttribute('data-split-now');
    gsap.fromTo(inners, { yPercent: 105 }, {
      yPercent: 0, duration: 1.2, ease: 'expo.out', stagger: 0.08,
      delay: immediate ? 0.45 : 0,
      scrollTrigger: immediate ? undefined : { trigger: el, start: 'top 88%' },
    });
  });
  ScrollTrigger.refresh();
});

// ── Generic reveals ────────────────────────────────────────
if (!reduce) {
  ScrollTrigger.batch('[data-reveal]', {
    start: 'top 90%',
    onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 1.1, ease: 'expo.out', stagger: 0.08 }),
  });
  gsap.utils.toArray<HTMLElement>('.rule[data-draw]').forEach((r) => {
    gsap.fromTo(r, { scaleX: 0 }, { scaleX: 1, duration: 1.4, ease: 'expo.inOut', scrollTrigger: { trigger: r, start: 'top 92%' } });
  });
  // parallax
  gsap.utils.toArray<HTMLElement>('[data-parallax]').forEach((el) => {
    const amt = parseFloat(el.dataset.parallax || '0.15');
    gsap.fromTo(el, { yPercent: -amt * 100 }, { yPercent: amt * 100, ease: 'none', scrollTrigger: { trigger: el.parentElement, scrub: true } });
  });
  // dim the signal as you scroll past the hero
  const hero = document.querySelector('[data-hero]');
  if (hero) {
    ScrollTrigger.create({
      trigger: hero, start: 'top top', end: 'bottom top',
      onUpdate: (st) => signalProxy.setIntensity(fine ? 1 - st.progress * 0.65 : 0.8 - st.progress * 0.68),
    });
  }
} else {
  document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => { el.style.opacity = '1'; el.style.transform = 'none'; });
}

// ── Project index: hover re-tints the signal ───────────────
// Every row shows its image all the time; hover is the bonus on desktop.
const rows = document.querySelectorAll<HTMLElement>('[data-project]');
if (rows.length && fine) {
  rows.forEach((row) => {
    const pal = row.dataset.palette!.split(',') as [string, string, string];
    row.addEventListener('pointerenter', () => {
      atBase = false;
      signalProxy.setPalette(pal);
      signalProxy.setIntensity(1);
    });
    row.addEventListener('pointerleave', () => {
      atBase = true;
      signalProxy.setPalette(basePaletteFor());
    });
  });
}

// ── Masonry gallery: size each item's row span to its real height ─
const gallery = document.querySelector<HTMLElement>('.gallery');
if (gallery) {
  const ROW = 4;
  const layout = () => {
    gallery.querySelectorAll<HTMLElement>('.gallery__item').forEach((it) => {
      it.style.gridRowEnd = `span ${Math.ceil(it.getBoundingClientRect().height / ROW)}`;
    });
    ScrollTrigger.refresh();
  };
  layout();
  new ResizeObserver(() => requestAnimationFrame(layout)).observe(gallery);
  document.fonts.ready.then(layout);
}

// ── Lightbox ───────────────────────────────────────────────
// Each trigger opens its own set (data-lb-set, a JSON list of {src, caption}).
// A grouped gallery tile opens every image of that project; a single image opens alone.
type Slide = { src: string; caption: string };
const lb = document.querySelector<HTMLElement>('[data-lightbox-root]');
const lbLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-lightbox]'));
if (lb && lbLinks.length) {
  const img = lb.querySelector('img')!;
  const cap = lb.querySelector<HTMLElement>('.lightbox__cap')!;
  const closeBtn = lb.querySelector<HTMLButtonElement>('[data-lb-close]')!;
  const navBtns = lb.querySelectorAll<HTMLElement>('.lightbox__nav');
  let set: Slide[] = [];
  let idx = 0;
  let opener: HTMLElement | null = null;
  const show = (i: number) => {
    idx = (i + set.length) % set.length;
    const s = set[idx];
    img.src = s.src; img.alt = s.caption;
    cap.textContent = set.length > 1 ? `${s.caption}  ·  ${idx + 1}/${set.length}` : s.caption;
  };
  const open = (a: HTMLAnchorElement) => {
    try { set = JSON.parse(a.dataset.lbSet || '[]'); } catch { set = []; }
    if (!set.length) set = [{ src: a.href, caption: a.dataset.caption ?? '' }];
    navBtns.forEach((b) => { b.hidden = set.length < 2; });
    opener = a;
    show(0);
    lb.classList.add('is-open'); lb.setAttribute('aria-hidden', 'false');
    root.classList.add('lb-open'); // the viewer lives inside <main>, so the header is hidden while it's open
    lenis?.stop();
    closeBtn.focus();
  };
  const close = () => {
    lb.classList.remove('is-open'); lb.setAttribute('aria-hidden', 'true');
    root.classList.remove('lb-open');
    lenis?.start();
    opener?.focus();
  };
  lbLinks.forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); open(a); }));
  closeBtn.addEventListener('click', close);
  lb.querySelector('[data-lb-prev]')!.addEventListener('click', (e) => { e.stopPropagation(); show(idx - 1); });
  lb.querySelector('[data-lb-next]')!.addEventListener('click', (e) => { e.stopPropagation(); show(idx + 1); });
  lb.addEventListener('click', (e) => { if (e.target === lb) close(); });
  window.addEventListener('keydown', (e) => {
    if (!lb.classList.contains('is-open')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft' && set.length > 1) show(idx - 1);
    if (e.key === 'ArrowRight' && set.length > 1) show(idx + 1);
  });
  // swipe on touch
  let sx = 0;
  lb.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - sx; if (set.length > 1 && Math.abs(dx) > 50) show(idx + (dx < 0 ? 1 : -1)); }, { passive: true });
}

// ── Mobile menu ────────────────────────────────────────────
const menuBtn = document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
const menu = document.querySelector<HTMLElement>('[data-menu]');
if (menuBtn && menu) {
  const setMenu = (open: boolean) => {
    root.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-hidden', String(!open));
    menuBtn.querySelector('.nav__menu-label')!.textContent = open ? 'Close' : 'Menu';
    open ? lenis?.stop() : lenis?.start();
  };
  menuBtn.addEventListener('click', () => setMenu(!root.classList.contains('menu-open')));
  menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setMenu(false)));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
}

// ── Touch: the project crossing the middle of the screen is highlighted ─
if (rows.length && !fine) {
  const list = document.querySelector<HTMLElement>('.work__list');
  const pals = [...rows].map((r) => r.dataset.palette!.split(',') as [string, string, string]);
  let active = -1;
  const setActive = (i: number) => {
    if (i === active) return;
    if (active >= 0) rows[active].classList.remove('is-active');
    active = i;
    list?.classList.toggle('has-active', i >= 0);
    if (i >= 0) {
      rows[i].classList.add('is-active');
      atBase = false; signalProxy.setPalette(pals[i]); signalProxy.setIntensity(0.3);
    } else {
      atBase = true; signalProxy.setPalette(basePaletteFor()); signalProxy.setIntensity(0.12);
    }
  };
  let queued = false;
  const pick = () => {
    queued = false;
    const mid = window.innerHeight * 0.5;
    const first = rows[0].getBoundingClientRect(), last = rows[rows.length - 1].getBoundingClientRect();
    // outside the list (above the first row or past the last one): nothing lit
    if (first.top > mid || last.bottom < mid) return setActive(-1);
    let best = -1, bestD = Infinity, curD = Infinity;
    rows.forEach((r, i) => {
      const box = r.getBoundingClientRect();
      const d = box.top <= mid && box.bottom >= mid ? 0 : Math.min(Math.abs(box.top - mid), Math.abs(box.bottom - mid));
      if (d < bestD) { bestD = d; best = i; }
      if (i === active) curD = d;
    });
    // hysteresis: only hand over once the new row clearly owns the middle
    if (active >= 0 && best !== active && curD - bestD < 24) return;
    setActive(best);
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(pick); } };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  lenis?.on('scroll', onScroll);
  pick();
}

// ── Header: solid once the page scrolls ────────────────────
// At the top it stays see-through over the hero; once content moves under it,
// it gets a blurred backdrop so text never collides with the name and links.
const nav = document.querySelector<HTMLElement>('.nav');
if (nav) {
  let navQueued = false;
  const paintNav = () => { navQueued = false; nav.classList.toggle('is-scrolled', window.scrollY > 24); };
  const onNavScroll = () => { if (!navQueued) { navQueued = true; requestAnimationFrame(paintNav); } };
  window.addEventListener('scroll', onNavScroll, { passive: true });
  lenis?.on('scroll', onNavScroll);
  paintNav();
}

// ── Page transitions: a quick fade ─────────────────────────
// Leaving: fade to the page color for 0.2 s. Arriving: the head script adds
// .pt-in and CSS fades back in, so a failed script can't leave it covered.
// Back/forward and reduced motion skip it entirely.
const curtain = document.querySelector<HTMLElement>('.curtain');
if (curtain && !reduce) {
  document.querySelectorAll<HTMLAnchorElement>('a[href^="/"]').forEach((a) => {
    a.addEventListener('click', (e) => {
      if (e.defaultPrevented) return;
      const url = new URL(a.href);
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank') return;
      if (url.pathname === location.pathname) {
        if (url.hash) { e.preventDefault(); lenis ? lenis.scrollTo(url.hash) : document.querySelector(url.hash)?.scrollIntoView(); }
        return;
      }
      if (/\.(pdf|jpe?g|png|webp|zip)$/i.test(url.pathname)) return;
      e.preventDefault();
      try { sessionStorage.setItem('pt', '1'); } catch {}
      root.classList.remove('pt-in');
      curtain.classList.add('is-leaving');
      setTimeout(() => { location.href = a.href; }, 200);
    });
  });
  // back/forward cache: make sure the page isn't left covered
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) { curtain.classList.remove('is-leaving'); root.classList.remove('pt-in'); }
  });
}
