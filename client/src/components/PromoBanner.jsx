// src/components/PromoBanner.jsx
import { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import './PromoBanner.css';

const STORAGE_KEY = 'vm_promo_banner_closed';
const ROTATE_MS = 7000;

// Une annonce = une phrase utile. Les prix doivent rester alignés sur
// client/src/config/constants.js et server/routes/productPayments.js.
const promotions = [
  "Agriculteurs : inscription 100 % gratuite jusqu'au 31 décembre 2026, quelle que soit la formule.",
  'Légumes, céréales, fruits, élevage et dérivés : des denrées fraîches publiées chaque jour par les agriculteurs.',
  "Obtenez les coordonnées d'un vendeur dès 150 FCFA avec un compte, 300 FCFA sans compte.",
  'Paiement sécurisé via CinetPay : Mobile Money, carte bancaire, Orange Money.',
  "Discutez directement avec l'agriculteur pour organiser la livraison.",
  'Formule Platinum agriculteur : visibilité maximale, denrées illimitées et support prioritaire.',
];

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const PromoBanner = () => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [closed, setClosed] = useState(() => {
    try {
      return sessionStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Rotation automatique : en pause au survol/focus, et jamais si l'utilisateur
  // a demandé de réduire les animations (WCAG 2.2.2 : contenu qui bouge).
  useEffect(() => {
    if (closed || paused || prefersReducedMotion()) return undefined;
    const id = setInterval(() => setIndex((i) => (i + 1) % promotions.length), ROTATE_MS);
    return () => clearInterval(id);
  }, [closed, paused]);

  const close = () => {
    setClosed(true);
    try {
      sessionStorage.setItem(STORAGE_KEY, '1');
    } catch {
      /* stockage indisponible : la bannière reste simplement fermée pour cette page */
    }
  };

  if (closed) return null;

  return (
    <section
      className="promo-banner"
      aria-label="Annonces"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="promo-container">
        <p className="promo-text" key={index}>
          {promotions[index]}
        </p>
        <button type="button" className="close-btn" onClick={close} aria-label="Fermer les annonces">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
};

export default PromoBanner;
