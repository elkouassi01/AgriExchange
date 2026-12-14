import { Link } from 'react-router-dom';
import { XCircle } from 'lucide-react';
import './PaiementEchec.css';

const PaiementEchec = () => (
  <div className="pf-wrap">
    <div className="pf-card" role="alert">
      <div className="pf-icon"><XCircle size={56} aria-hidden="true" /></div>
      <h2>Paiement échoué</h2>
      <p>Votre inscription n'a pas été prise en compte. Aucun montant ne devrait être débité.</p>
      <div className="pf-actions">
        <Link to="/offres" className="pf-btn">Réessayer</Link>
        <Link to="/" className="pf-link">Retour à l'accueil</Link>
      </div>
    </div>
  </div>
);

export default PaiementEchec;
