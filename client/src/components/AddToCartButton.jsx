import React, { useEffect, useRef, useState } from 'react';
import { Check, ShoppingBasket } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { flyToCart } from '../utils/flyToCart';
import './AddToCartButton.css';

// `imageSelector` : sélecteur de l'image à envoyer dans le panier, cherché
// depuis l'ancêtre `scopeSelector` (la carte ou la fiche qui contient le bouton).
function AddToCartButton({
  produit,
  quantity = 1,
  scopeSelector = '.pp-card',
  imageSelector = 'img',
  className = '',
  compact = false,
}) {
  const { addToCart } = useCart();
  const [added, setAdded] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const stock = produit?.stock;
  const outOfStock = stock !== undefined && stock !== null && stock !== '' && Number(stock) <= 0;

  const handleClick = (e) => {
    e.stopPropagation();
    if (outOfStock) return;
    const scope = e.currentTarget.closest(scopeSelector);
    flyToCart(scope?.querySelector(imageSelector));
    addToCart(produit, quantity);
    setAdded(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setAdded(false), 1600);
  };

  return (
    <button
      type="button"
      className={`atc-btn${added ? ' atc-btn--added' : ''}${compact ? ' atc-btn--compact' : ''} ${className}`.trim()}
      onClick={handleClick}
      disabled={outOfStock}
      aria-live="polite"
    >
      {added ? <Check size={16} aria-hidden="true" /> : <ShoppingBasket size={16} aria-hidden="true" />}
      <span>{outOfStock ? 'Épuisé' : added ? 'Dans le panier' : 'Ajouter au panier'}</span>
    </button>
  );
}

export default AddToCartButton;
