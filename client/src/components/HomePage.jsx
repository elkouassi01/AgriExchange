import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import './HomePage.css';
import Footer from './Footer';
import PromoBanner from './PromoBanner';
import api from '../services/axiosConfig';
import heroImg from '../assets/photos/marche-fruits.webp';
import ignamesImg from '../assets/photos/ignames.webp';
import panierImg from '../assets/photos/panier-legumes.webp';
import plantationImg from '../assets/photos/recolte-plantation.webp';

function HomePage() {
  const [sponsoredProducts, setSponsoredProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [indexGroupe, setIndexGroupe] = useState(0);

  // Récupérer les produits sponsorisés pour le carousel
  useEffect(() => {
    api.get('/products/sponsored?limit=8')
      .then(res => {
        const products = res.data.products || [];
        setSponsoredProducts(products);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  // Groupes de 3 produits pour le carousel
  const groupes = useMemo(() => {
    if (!sponsoredProducts.length) return [];
    const nextGroups = [];
    for (let i = 0; i < sponsoredProducts.length; i += 3) {
      nextGroups.push(sponsoredProducts.slice(i, i + 3));
    }
    return nextGroups;
  }, [sponsoredProducts]);

  useEffect(() => {
    const interval = setInterval(() => {
      setIndexGroupe((prevIndex) => (prevIndex + 1) % groupes.length);
    }, 30000);

    return () => clearInterval(interval);
  }, [groupes.length]);

  const allerAuSuivant = () => {
    setIndexGroupe((prevIndex) => (prevIndex + 1) % groupes.length);
  };

  const allerAuPrecedent = () => {
    setIndexGroupe((prevIndex) => (prevIndex === 0 ? groupes.length - 1 : prevIndex - 1));
  };

  return (
    <div className="hp-container">
      <PromoBanner />

      <section className="hp-hero">
        <div className="hp-hero__media" aria-hidden="true">
          <img className="hp-hero__img" src={heroImg} alt="" fetchPriority="high" decoding="async" />
        </div>
        <div className="hp-hero__text">
          <h1>Bienvenue sur VivriMarket</h1>
          <p>Votre marché ivoirien de vivriers et d'élevage, où le client rencontre les agriculteurs.</p>
        </div>
      </section>

      <section className="hp-featured">
        <h2>Denrées à la une</h2>
        {loading ? (
          <div className="hp-carousel-loading">Chargement des denrées...</div>
        ) : groupes.length ? (
          <div className="hp-carousel-wrap">
            <button className="hp-carousel-btn" onClick={allerAuPrecedent} aria-label="Précédent">&#8249;</button>
            <div className="hp-carousel-group">
              {groupes[indexGroupe]?.map((produit, index) => (
                <div key={produit.id || index} className="hp-card hp-card-enter">
                  <Link to={`/produits/${produit.id}`}>
                    <img src={produit.imageUrl || produit.image} alt={produit.nom} />
                  </Link>
                  <p>{produit.nom}</p>
                  <span className="hp-price">{produit.prix?.toLocaleString('fr-FR')} FCFA / {produit.unite || 'kg'}</span>
                </div>
              ))}
            </div>
            <button className="hp-carousel-btn" onClick={allerAuSuivant} aria-label="Suivant">&#8250;</button>
          </div>
        ) : (
          <p className="hp-empty">Aucune denrée à la une pour le moment.</p>
        )}
        <Link to="/produits" className="hp-cta">Voir toutes les denrées</Link>
        <p className="hp-cta-subtext">Découvrez notre large catalogue et trouvez vos aliments préférés.</p>
      </section>

      <section className="hp-journey" aria-labelledby="hp-journey-title">
        <h2 id="hp-journey-title">Du champ au panier</h2>
        <div className="hp-journey__grid">
          <figure className="hp-photo hp-photo--tall">
            <div className="hp-photo__frame"><img src={plantationImg} alt="Allée d'une plantation de bananiers plantains" loading="lazy" decoding="async" /></div>
            <figcaption><span>01</span> La récolte</figcaption>
          </figure>
          <figure className="hp-photo">
            <div className="hp-photo__frame"><img src={ignamesImg} alt="Ignames chargées dans une brouette sur un marché" loading="lazy" decoding="async" /></div>
            <figcaption><span>02</span> Le marché</figcaption>
          </figure>
          <figure className="hp-photo">
            <div className="hp-photo__frame"><img src={panierImg} alt="Panier tressé rempli de légumes frais" loading="lazy" decoding="async" /></div>
            <figcaption><span>03</span> Le panier</figcaption>
          </figure>
        </div>
      </section>

      <section className="hp-notice">
        <div className="hp-notice-card">
          <div className="hp-notice-stamp">Promo</div>
          <h2>Offre spéciale de lancement</h2>
          <p className="hp-notice-highlight">
            6 mois d'inscription 100% gratuite pour les agriculteurs
          </p>
          <p>Valable jusqu'au 31 décembre 2026</p>
          <Link to="/inscription?type=agriculteur&formule=BLEU" className="hp-notice-button">
            Profiter de l'offre
          </Link>
        </div>
      </section>

      <section className="hp-about">
        <div className="hp-about-content">
          <h2>Pourquoi choisir VivriMarket ?</h2>
          <ul className="hp-benefits">
            <li>Denrées fraîches directement des agriculteurs locaux</li>
            <li>Prix de gros sans intermédiaire</li>
            <li>Livraison rapide dans toute la Côte d'Ivoire</li>
            <li>Paiements sécurisés et multiples options</li>
            <li>Support client 7j/7</li>
          </ul>
        </div>
      </section>

      <a
        href="https://wa.me/212614225951?text=Bonjour%20AgriExchange%2C%20j%27ai%20besoin%20d%27aide%20"
        className="whatsapp-float"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Contacter le support WhatsApp"
      >
        <div className="whatsapp-content">
          <img src="https://img.icons8.com/color/48/000000/whatsapp--v1.png" alt="WhatsApp Chat" />
          <span className="whatsapp-label">Support</span>
        </div>
      </a>

      <Footer />
    </div>
  );
}

export default HomePage;
