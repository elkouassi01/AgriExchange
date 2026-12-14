import React from 'react';
import { Link } from 'react-router-dom';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import panierImg from '../assets/photos/panier-legumes.webp';
import './CartPage.css';

const fcfa = (n) => `${Number(n || 0).toLocaleString('fr-FR')} FCFA`;

function CartPage() {
  const { cartItems, count, total, setQuantity, removeFromCart, clearCart } = useCart();

  if (!cartItems.length) {
    return (
      <div className="cart-container cart-empty">
        <img className="cart-empty__img" src={panierImg} alt="Panier tressé rempli de légumes frais" width="320" height="213" decoding="async" />
        <h1>Votre panier est vide</h1>
        <p>Parcourez les étals et ajoutez les denrées qui vous intéressent.</p>
        <Link to="/produits" className="cart-cta">Voir les étals</Link>
      </div>
    );
  }

  return (
    <div className="cart-container">
      <header className="cart-header">
        <h1>Mon panier</h1>
        <span className="cart-count">{count} article{count > 1 ? 's' : ''}</span>
      </header>

      <ul className="cart-list">
        {cartItems.map((item) => (
          <li key={item.id} className="cart-row">
            <Link to={`/produits/${item.id}`} className="cart-row__img-wrap">
              {item.imageUrl ? (
                <img src={item.imageUrl} alt={item.nom} className="cart-row__img" />
              ) : (
                <span className="cart-row__img cart-row__img--none" aria-hidden="true" />
              )}
            </Link>

            <div className="cart-row__info">
              <Link to={`/produits/${item.id}`} className="cart-row__name">{item.nom}</Link>
              {item.categorie && <span className="cart-row__cat">{item.categorie}</span>}
              <span className="cart-row__price">{fcfa(item.prix)} / {item.unite}</span>
            </div>

            <div className="cart-qty" role="group" aria-label={`Quantité de ${item.nom}`}>
              <button
                type="button"
                onClick={() => setQuantity(item.id, item.quantity - 1)}
                disabled={item.quantity <= 1}
                aria-label="Diminuer la quantité"
              >
                <Minus size={14} aria-hidden="true" />
              </button>
              <span className="cart-qty__value" aria-live="polite">{item.quantity}</span>
              <button
                type="button"
                onClick={() => setQuantity(item.id, item.quantity + 1)}
                disabled={item.stock > 0 && item.quantity >= item.stock}
                aria-label="Augmenter la quantité"
              >
                <Plus size={14} aria-hidden="true" />
              </button>
            </div>

            <strong className="cart-row__subtotal">{fcfa(item.prix * item.quantity)}</strong>

            <button
              type="button"
              className="cart-row__remove"
              onClick={() => removeFromCart(item.id)}
              aria-label={`Retirer ${item.nom} du panier`}
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>

      <aside className="cart-summary">
        <div className="cart-summary__line">
          <span>Total estimé</span>
          <strong>{fcfa(total)}</strong>
        </div>
        <p className="cart-summary__note">
          Le paiement ne se fait pas sur VivriMarket : ouvrez chaque fiche pour obtenir les
          coordonnées du vendeur, puis convenez du prix et de la livraison avec lui. Prix indicatifs.
        </p>
        <div className="cart-summary__actions">
          <Link to="/produits" className="cart-cta cart-cta--ghost">Continuer mes achats</Link>
          <button type="button" className="cart-clear" onClick={clearCart}>Vider le panier</button>
        </div>
      </aside>
    </div>
  );
}

export default CartPage;
