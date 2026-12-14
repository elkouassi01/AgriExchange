import React, { useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Check, Search, KeyRound, Phone } from "lucide-react";
import "./OffersPage.css";
import Footer from "./Footer";

// Valeurs affichées : à garder alignées sur PRICE_VISITOR (client/src/config/constants.js)
// et server/routes/productPayments.js.
const PLANS = [
  {
    id: "BLEU",
    tone: "blue",
    features: ["1 mois d'accès", "Jusqu'à 2 denrées publiées", "Même catégorie", "Statistiques de base"],
    oldPrice: "500 FCFA",
    period: "/mois",
  },
  {
    id: "GOLD",
    tone: "gold",
    popular: true,
    features: ["3 mois d'accès", "Jusqu'à 5 denrées publiées", "Catégories multiples", "Statistiques avancées"],
    oldPrice: "1 500 FCFA",
    period: "/3 mois",
  },
  {
    id: "PLATINUM",
    tone: "platinum",
    features: ["6 mois d'accès", "Denrées illimitées", "Toutes catégories", "Analyses complètes"],
    oldPrice: "3 000 FCFA",
    period: "/6 mois",
  },
];

const OffersPage = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const handleSubscription = (type, formule) => {
    navigate(`/inscription?type=${type}&formule=${formule}`);
  };

  // Arrivée depuis "Créer un compte Agriculteur" (LoginPage) : va directement
  // aux formules plutôt que de faire défiler l'utilisateur depuis le haut.
  useEffect(() => {
    if (location.hash === '#offres-agriculteurs') {
      document.getElementById('offres-agriculteurs')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [location.hash]);

  return (
    <div className="offers-container">
      <div className="offers-page">
        {/* En-tête */}
        <header className="offers-header">
          <h1>Comment fonctionne VivriMarket ?</h1>
          <p className="subtitle">
            Une plateforme simple, directe et sans abonnement pour les acheteurs.
          </p>
        </header>

        {/* ---- Comment ça marche : une vraie séquence, donc numérotée ---- */}
        <section className="how-it-works" aria-labelledby="hiw-title">
          <h2 id="hiw-title" className="sr-only">Comment ça marche</h2>
          <ol className="hiw-list">
            <li className="hiw-step">
              <span className="hiw-stamp" aria-hidden="true">1</span>
              <Search className="hiw-icon" size={26} aria-hidden="true" />
              <h3>Parcourez gratuitement</h3>
              <p>Accédez à toutes nos denrées, photos, prix et descriptions sans créer de compte.</p>
            </li>
            <li className="hiw-step">
              <span className="hiw-stamp" aria-hidden="true">2</span>
              <KeyRound className="hiw-icon" size={26} aria-hidden="true" />
              <h3>Débloquez les coordonnées</h3>
              <p>Payez <strong>300&nbsp;FCFA</strong> pour obtenir les contacts complets d'un vendeur.</p>
            </li>
            <li className="hiw-step">
              <span className="hiw-stamp" aria-hidden="true">3</span>
              <Phone className="hiw-icon" size={26} aria-hidden="true" />
              <h3>Contactez directement</h3>
              <p>Appelez ou écrivez au vendeur sans intermédiaire. Négociez librement.</p>
            </li>
          </ol>
        </section>

        {/* ---- Tarif acheteur ---- */}
        <section className="buyer-section" aria-labelledby="buyer-title">
          <h2 id="buyer-title" className="offers-section-title">Pour les acheteurs et visiteurs</h2>
          <div className="buyer-card">
            <div className="buyer-price-block">
              <span className="buyer-price">300&nbsp;FCFA</span>
              <span className="buyer-per">par vendeur contacté</span>
            </div>
            <ul className="buyer-features">
              <li><Check size={18} aria-hidden="true" />Sans création de compte</li>
              <li><Check size={18} aria-hidden="true" />Paiement sécurisé via CinetPay</li>
              <li><Check size={18} aria-hidden="true" />Mobile Money (Orange, MTN, Wave…)</li>
              <li><Check size={18} aria-hidden="true" />Accès immédiat après paiement</li>
              <li><Check size={18} aria-hidden="true" />Valable sur la denrée consultée</li>
            </ul>
            <button className="browse-button" onClick={() => navigate("/produits")}>
              Parcourir les denrées
            </button>
          </div>
        </section>

        {/* ---- Section Agriculteurs ---- */}
        <section id="offres-agriculteurs" className="farmer-section" aria-labelledby="farmer-title">
          <h2 id="farmer-title" className="offers-section-title">Agriculteurs : publiez vos denrées</h2>
          <p className="farmer-lead">
            Inscription gratuite jusqu'au 31 décembre 2026, quelle que soit la formule.
          </p>

          <div className="offer-cards">
            {PLANS.map((plan) => (
              <article key={plan.id} className={`offer-card ${plan.tone}${plan.popular ? " is-popular" : ""}`}>
                {plan.popular && <span className="popular-stamp">Populaire</span>}
                <h3 className="offer-badge">{plan.id}</h3>
                <ul className="offer-features">
                  {plan.features.map((f) => (
                    <li key={f}><Check size={16} aria-hidden="true" />{f}</li>
                  ))}
                </ul>
                <div className="offer-price">
                  <span className="price-old">
                    <span className="sr-only">Prix habituel : </span>
                    {plan.oldPrice}
                    <span className="period-old">{plan.period}</span>
                  </span>
                  <span className="price-free">Gratuit</span>
                </div>
                <button
                  className="subscribe-button"
                  onClick={() => handleSubscription("agriculteur", plan.id)}
                >
                  S'inscrire gratuitement
                  <span className="sr-only"> à la formule {plan.id}</span>
                </button>
              </article>
            ))}
          </div>
        </section>
      </div>

      <Footer />
    </div>
  );
};

export default OffersPage;
