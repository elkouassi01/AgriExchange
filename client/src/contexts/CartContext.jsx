import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const CartContext = createContext(null);
const STORAGE_KEY = 'vivrimarket_panier';

export const useCart = () => useContext(CartContext);

const idOf = (p) => String(p._id ?? p.id);

// On ne garde qu'un instantané léger du produit : le prix et le stock sont
// revérifiés sur la fiche quand on contacte le vendeur.
const snapshot = (p) => ({
  id: idOf(p),
  nom: p.nom || p.name || 'Denrée',
  prix: Number(p.prix) || 0,
  unite: p.unite || 'kg',
  stock: Number(p.stock) || 0,
  categorie: p.categorie || '',
  imageUrl: p.imageUrl || p.image || '',
});

const load = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(raw) ? raw.filter((i) => i && i.id && i.quantity > 0) : [];
  } catch {
    return [];
  }
};

const clamp = (qty, stock) => {
  const q = Math.max(1, Math.floor(Number(qty) || 1));
  return stock > 0 ? Math.min(q, stock) : q;
};

export const CartProvider = ({ children }) => {
  const [cartItems, setCartItems] = useState(load);
  // Incrémenté à chaque ajout : le badge de la barre de navigation s'en sert pour rebondir.
  const [bump, setBump] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      /* stockage plein ou désactivé : le panier reste valable pour la session */
    }
  }, [cartItems]);

  const addToCart = useCallback((product, quantity = 1) => {
    if (!product || quantity <= 0) return;
    const snap = snapshot(product);
    setCartItems((prev) => {
      const found = prev.find((i) => i.id === snap.id);
      if (found) {
        return prev.map((i) =>
          i.id === snap.id ? { ...i, ...snap, quantity: clamp(i.quantity + quantity, snap.stock) } : i
        );
      }
      return [...prev, { ...snap, quantity: clamp(quantity, snap.stock) }];
    });
    setBump((b) => b + 1);
  }, []);

  const setQuantity = useCallback((id, quantity) => {
    setCartItems((prev) =>
      prev.map((i) => (i.id === String(id) ? { ...i, quantity: clamp(quantity, i.stock) } : i))
    );
  }, []);

  const removeFromCart = useCallback((id) => {
    setCartItems((prev) => prev.filter((i) => i.id !== String(id)));
  }, []);

  const clearCart = useCallback(() => setCartItems([]), []);

  const isInCart = useCallback((id) => cartItems.some((i) => i.id === String(id)), [cartItems]);

  const value = useMemo(
    () => ({
      cartItems,
      count: cartItems.reduce((n, i) => n + i.quantity, 0),
      total: cartItems.reduce((n, i) => n + i.quantity * i.prix, 0),
      bump,
      addToCart,
      setQuantity,
      removeFromCart,
      clearCart,
      isInCart,
    }),
    [cartItems, bump, addToCart, setQuantity, removeFromCart, clearCart, isInCart]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};
