import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import api from '../services/axiosConfig';
import './ForgotPassword.css';

const ForgotPassword = () => {
  const [step, setStep] = useState('phone'); // 'phone' | 'otp' | 'success'
  const [telephone, setTelephone] = useState('');
  const [otp, setOtp] = useState('');
  const [nouveauMotDePasse, setNouveauMotDePasse] = useState('');
  const [confirmMotDePasse, setConfirmMotDePasse] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/auth/forgot-password', { telephone });
      const delivery = res.data?.otpDelivery;
      if (delivery && !delivery.whatsapp && !delivery.email) {
        // Le serveur n'a réussi à envoyer le code sur aucun canal : ne pas faire croire qu'il arrive
        setError(res.data.message);
      } else {
        setStep('otp');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Erreur serveur. Réessayez.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    if (nouveauMotDePasse !== confirmMotDePasse) {
      setError('Les mots de passe ne correspondent pas.');
      return;
    }
    if (nouveauMotDePasse.length < 6) {
      setError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    setLoading(true);
    try {
      await api.post('/auth/reset-password', { telephone, otp, nouveauMotDePasse });
      setStep('success');
    } catch (err) {
      setError(err.response?.data?.message || 'Code incorrect ou expiré.');
    } finally {
      setLoading(false);
    }
  };

  const errorBox = error && (
    <p className="fp-error" role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      <span>{error}</span>
    </p>
  );

  return (
    <div className="fp-container">
      <div className="fp-card">
        <KeyRound className="fp-icon" size={36} aria-hidden="true" />
        <h1>Mot de passe oublié</h1>

        {step === 'phone' && (
          <>
            <p className="fp-subtitle">
              Entrez votre numéro WhatsApp. Vous recevrez un code de vérification.
            </p>
            <form onSubmit={handleRequestOtp} className="fp-form">
              <div className="fp-field">
                <label htmlFor="telephone">Numéro WhatsApp</label>
                <input
                  id="telephone"
                  type="tel"
                  value={telephone}
                  onChange={(e) => setTelephone(e.target.value)}
                  placeholder="ex : +2250700000000"
                  required
                  disabled={loading}
                  autoComplete="tel"
                />
              </div>
              {errorBox}
              <button type="submit" className="fp-submit" disabled={loading}>
                {loading ? 'Envoi en cours…' : 'Recevoir le code'}
              </button>
              <Link to="/connexion" className="fp-back">
                <ArrowLeft size={16} aria-hidden="true" /> Retour à la connexion
              </Link>
            </form>
          </>
        )}

        {step === 'otp' && (
          <>
            <p className="fp-subtitle">
              Un code a été envoyé sur WhatsApp au <strong>{telephone}</strong>.
              Saisissez-le ci-dessous avec votre nouveau mot de passe.
            </p>
            <form onSubmit={handleResetPassword} className="fp-form">
              <div className="fp-field">
                <label htmlFor="otp">Code reçu sur WhatsApp</label>
                <input
                  id="otp"
                  type="text"
                  inputMode="numeric"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="123456"
                  required
                  disabled={loading}
                  maxLength={6}
                  autoComplete="one-time-code"
                />
              </div>
              <div className="fp-field">
                <label htmlFor="nouveau-mdp">Nouveau mot de passe</label>
                <div className="fp-password">
                  <input
                    id="nouveau-mdp"
                    type={showPassword ? 'text' : 'password'}
                    value={nouveauMotDePasse}
                    onChange={(e) => setNouveauMotDePasse(e.target.value)}
                    placeholder="Minimum 6 caractères"
                    required
                    disabled={loading}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="fp-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Masquer les mots de passe' : 'Afficher les mots de passe'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
                  </button>
                </div>
              </div>
              <div className="fp-field">
                <label htmlFor="confirm-mdp">Confirmer le mot de passe</label>
                <input
                  id="confirm-mdp"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmMotDePasse}
                  onChange={(e) => setConfirmMotDePasse(e.target.value)}
                  placeholder="Répétez le mot de passe"
                  required
                  disabled={loading}
                  autoComplete="new-password"
                />
              </div>
              {errorBox}
              <button type="submit" className="fp-submit" disabled={loading}>
                {loading ? 'Mise à jour…' : 'Changer le mot de passe'}
              </button>
              <button
                type="button"
                className="fp-back"
                onClick={() => { setStep('phone'); setError(''); setOtp(''); }}
              >
                Renvoyer un code
              </button>
            </form>
          </>
        )}

        {step === 'success' && (
          <div className="fp-success" role="status">
            <CheckCircle2 size={44} aria-hidden="true" />
            <p>Votre mot de passe a été mis à jour avec succès.</p>
            <Link to="/connexion" className="fp-submit fp-submit--link">
              Se connecter
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default ForgotPassword;
