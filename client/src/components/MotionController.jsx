import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';

// Éléments qui apparaissent au défilement (classe mo-rise) et tampons (classe mo-stamp).
// Les styles vivent dans styles/motion.css ; ce composant ne fait que poser les classes
// au bon moment. Sans IntersectionObserver ou avec « réduire les animations »,
// il ne fait rien : tout reste visible et statique.
const RISE = [
  '.hp-featured',
  '.hp-notice-card',
  '.hp-about-content h2',
  '.hp-benefits li',
  '.hiw-step',
  '.buyer-card',
  '.offer-card',
  '.paywall-card',
  '.pp-card',
  '.sp-card',
  '.fd-stat',
  '.stat-card',
  '.tx-stat-card',
  '.sub-stat-card',
  '.product-card',
  '.product-detail-card',
  '.fd-section-label',
  '.fd-action-card',
  '.cd-stat',
  '.cd-action-card',
  '.cd-section-label',
  '.profil-wrap',
  '.apf-section',
  '.set-panel',
  '.form-section',
  '.mod-card',
  '.fd-perf-card',
  '.abonne-card',
  '.produit-card',
  '.dash-shortcut',
  '.eup-card',
  '.profil-card',
  '.transactions-card',
  '.subscriptions-card',
  '.site-footer__col',
];

const STAMP = ['.pay-seal', '.hp-notice-stamp', '.hiw-stamp', '.popular-stamp', '.formule-badge'];

// Le masque (clip-path) est porté par le cadre enfant : l'élément observé reste donc visible
// pour l'IntersectionObserver (un clip-path sur la cible elle-même la rendrait « invisible »).
const WIPE = ['.hp-photo'];

// Photos qui « se développent » : invisibles tant qu'elles ne sont pas chargées, puis nettes.
const DEVELOP = ['.pp-image-wrap img', 'img.product-image', '.product-image img', '.hp-card img', '.sp-card__img', '.pg-main__img', '.cart-row__img', '.produit-card img', '.mod-card__img', '.profil-avatar__img'];

const MAX_STEP = 6;

function MotionController() {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (!('IntersectionObserver' in window)) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;

    const seen = new WeakSet();

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('mo-in');
          io.unobserve(entry.target);
        });
      },
      { threshold: 0.15, rootMargin: '0px 0px -8% 0px' }
    );

    const prepare = (selector, cls, delayFor) => {
      document.querySelectorAll(selector).forEach((el, index) => {
        if (seen.has(el)) return;
        seen.add(el);
        el.style.setProperty('--mo-delay', `${delayFor(index)}ms`);
        el.classList.add(cls);
        io.observe(el);
      });
    };

    const develop = (img) => {
      if (seen.has(img) || img.complete) return; // déjà en cache : rien à animer
      seen.add(img);
      img.classList.add('mo-develop');
      const done = () => {
        img.classList.remove('mo-develop');
        img.classList.add('mo-developed');
      };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', () => img.classList.remove('mo-develop'), { once: true });
    };

    const scan = () => {
      DEVELOP.forEach((sel) => document.querySelectorAll(sel).forEach(develop));
      RISE.forEach((sel) => prepare(sel, 'mo-rise', (i) => (i % MAX_STEP) * 90));
      WIPE.forEach((sel) => prepare(sel, 'mo-wipe', (i) => (i % MAX_STEP) * 140));
      STAMP.forEach((sel) => prepare(sel, 'mo-stamp', (i) => 180 + Math.min(i, MAX_STEP) * 110));
    };

    scan(); // synchrone : avant la première peinture, donc sans clignotement

    const root = document.getElementById('contenu') || document.body;
    const mutations = new MutationObserver(scan); // contenus chargés en asynchrone
    mutations.observe(root, { childList: true, subtree: true });

    return () => {
      io.disconnect();
      mutations.disconnect();
    };
  }, [pathname]);

  return null;
}

export default MotionController;
