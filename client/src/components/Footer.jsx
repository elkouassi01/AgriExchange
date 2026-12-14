// src/components/Footer.jsx
import React from 'react';
import { Link } from 'react-router-dom';
import { FaFacebook, FaInstagram, FaWhatsapp } from 'react-icons/fa';
import { Mail } from 'lucide-react';
import './Footer.css';

// Réseaux sociaux : renseigner les vraies adresses ici. Une entrée vide n'est pas
// affichée (avant : liens factices "URL_OF_YOUR_FACEBOOK_PAGE" et "tel:" vide).
const SOCIAL = {
  facebook: '',
  instagram: '',
  whatsapp: 'https://wa.me/212614225951', // même numéro que le bouton Support de l'accueil
  email: 'mailto:information@vivrimarket.com',
};

function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <nav className="site-footer__cols" aria-label="Liens du pied de page">
          <div className="site-footer__col">
            <h3>Entreprise</h3>
            <ul>
              <li><Link to="/Appropos">À propos de nous</Link></li>
              <li><Link to="/noservice">Nos services</Link></li>
            </ul>
          </div>

          <div className="site-footer__col">
            <h3>Obtenir de l'aide</h3>
            <ul>
              <li><Link to="/offres">Tarifs et paiement</Link></li>
              <li><Link to="/condition">Termes et conditions</Link></li>
            </ul>
          </div>

          <div className="site-footer__col">
            <h3>Acheter en ligne</h3>
            <ul>
              <li><Link to="/produits">Toutes les denrées</Link></li>
              <li><Link to="/recherche">Rechercher une denrée</Link></li>
            </ul>
          </div>

          <div className="site-footer__col">
            <h3>Nous contacter</h3>
            <ul className="site-footer__social">
              {SOCIAL.facebook && (
                <li>
                  <a href={SOCIAL.facebook} aria-label="Facebook" target="_blank" rel="noopener noreferrer">
                    <FaFacebook aria-hidden="true" />
                  </a>
                </li>
              )}
              {SOCIAL.instagram && (
                <li>
                  <a href={SOCIAL.instagram} aria-label="Instagram" target="_blank" rel="noopener noreferrer">
                    <FaInstagram aria-hidden="true" />
                  </a>
                </li>
              )}
              <li>
                <a href={SOCIAL.whatsapp} aria-label="WhatsApp" target="_blank" rel="noopener noreferrer">
                  <FaWhatsapp aria-hidden="true" />
                </a>
              </li>
              <li>
                <a href={SOCIAL.email} aria-label="Écrire un e-mail">
                  <Mail size={18} aria-hidden="true" />
                </a>
              </li>
            </ul>
          </div>
        </nav>

        <p className="site-footer__legal">
          © {new Date().getFullYear()} VivriMarket CI. Tous droits réservés.
        </p>
      </div>
    </footer>
  );
}

export default Footer;
