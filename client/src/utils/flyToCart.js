// Fait voler une copie de l'image du produit jusqu'à l'icône du panier
// (élément portant data-cart-target). Sans animation possible
// (« réduire les animations », API absente, icône invisible), ne fait rien.
export function flyToCart(sourceImg) {
  if (typeof document === 'undefined' || !sourceImg) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const targets = [...document.querySelectorAll('[data-cart-target]')];
  const target = targets.find((el) => el.getClientRects().length > 0);
  if (!target || !sourceImg.animate) return;

  const from = sourceImg.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  if (!from.width || !to.width) return;

  const size = 72;
  const startX = from.left + from.width / 2 - size / 2;
  const startY = from.top + from.height / 2 - size / 2;
  const dx = to.left + to.width / 2 - size / 2 - startX;
  const dy = to.top + to.height / 2 - size / 2 - startY;

  const ghost = document.createElement('img');
  ghost.src = sourceImg.currentSrc || sourceImg.src;
  ghost.alt = '';
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${startX}px`,
    top: `${startY}px`,
    width: `${size}px`,
    height: `${size}px`,
    objectFit: 'cover',
    borderRadius: '50%',
    border: '3px solid #f5f0e1',
    boxShadow: '0 6px 18px rgba(42, 32, 21, 0.35)',
    pointerEvents: 'none',
    zIndex: 9999,
    willChange: 'transform, opacity',
  });
  document.body.appendChild(ghost);

  // Trajectoire en arc : on monte un peu avant de plonger dans le panier.
  const lift = Math.min(120, Math.abs(dy) * 0.4 + 40);
  const anim = ghost.animate(
    [
      { transform: 'translate(0, 0) scale(1.4)', opacity: 0.95, offset: 0 },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - lift}px) scale(0.9)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.25) rotate(25deg)`, opacity: 0.2, offset: 1 },
    ],
    { duration: 750, easing: 'cubic-bezier(0.45, 0.05, 0.4, 1)' }
  );
  const done = () => {
    ghost.remove();
    target.classList.remove('cart-landed');
    void target.offsetWidth; // relance l'animation si plusieurs ajouts d'affilée
    target.classList.add('cart-landed');
    setTimeout(() => target.classList.remove('cart-landed'), 600);
  };
  anim.onfinish = done;
  anim.oncancel = done;
}
