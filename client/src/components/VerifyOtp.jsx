import React, { useState } from "react";
import axios from "axios";
import { useNavigate, useLocation } from "react-router-dom";
import { buildApiUrl } from "../config/api";
import { useUser } from "../contexts/UserContext";
import { AlertCircle, AlertTriangle, CheckCircle2, MessageCircle } from "lucide-react";
import "./VerifyOtp.css";

const VerifyOtp = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useUser();

  const telephone =
    location.state?.telephone || localStorage.getItem("pendingPhone") || "";

  // Canaux ayant réellement livré le code ; inconnu (ex. page rechargée) = null
  const [delivery, setDelivery] = useState(location.state?.otpDelivery || null);
  const [otp, setOtp] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  const notify = (text, error) => {
    setMessage(text);
    setIsError(error);
  };
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const deliveryFailed = !!delivery && !delivery.whatsapp && !delivery.email;
  const channelText = !delivery
    ? "par WhatsApp ou par e-mail"
    : delivery.whatsapp && delivery.email
      ? "par WhatsApp et par e-mail"
      : delivery.whatsapp
        ? "par WhatsApp"
        : "par e-mail";

  const getRoleRedirect = (role) => {
    switch (role) {
      case "admin": return "/admin/dashboard";
      case "agriculteur": return "/profil-agriculteur";
      case "consommateur": return "/profil-consommateur";
      default: return "/";
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (!otp) return notify("Veuillez entrer le code OTP reçu.", true);

    setLoading(true);
    try {
      const res = await axios.post(
        buildApiUrl('/auth/verify-otp'),
        { telephone, otp }
      );

      notify(res.data.message || "Compte vérifié avec succès !", false);
      localStorage.removeItem("pendingPhone");

      if (res.data?.token && res.data?.utilisateur) {
        login(res.data.utilisateur, res.data.token);
        setTimeout(() => navigate(getRoleRedirect(res.data.utilisateur.role), { replace: true }), 1500);
      } else {
        setTimeout(() => navigate("/connexion"), 1500);
      }
    } catch (error) {
      notify(error.response?.data?.message || "Code OTP incorrect ou expiré.", true);
    } finally {
      setLoading(false);
    }
  };

  // Renvoyer un nouveau code OTP
  const handleResend = async () => {
    setResending(true);
    try {
      const res = await axios.post(
        buildApiUrl('/auth/resend-otp'),
        { telephone }
      );
      if (res.data?.otpDelivery) setDelivery(res.data.otpDelivery);
      const failed = res.data?.otpDelivery && !res.data.otpDelivery.whatsapp && !res.data.otpDelivery.email;
      notify(res.data.message || "Nouveau code envoyé !", !!failed);
    } catch (error) {
      if (error.response?.data?.otpDelivery) setDelivery(error.response.data.otpDelivery);
      notify(error.response?.data?.message || "Erreur lors du renvoi du code.", true);
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="vo-container">
      <form className="vo-card" onSubmit={handleVerify}>
        <div className="vo-icon" aria-hidden="true"><MessageCircle size={40} /></div>
        <h2>Vérification du code</h2>
        <p className="vo-lead">
          Entrez le code à 6 chiffres reçu <strong>{channelText}</strong>
          {telephone ? <> pour <strong>{telephone}</strong></> : null}.
        </p>

        {deliveryFailed && (
          <div className="vo-warning" role="alert">
            <AlertTriangle size={20} aria-hidden="true" />
            <span>
              Le code n'a pas pu être envoyé (ni par WhatsApp, ni par e-mail).
              Appuyez sur « Renvoyer le code » ou contactez le support si le problème continue.
            </span>
          </div>
        )}

        {message && (
          <div className={`vo-message ${isError ? "vo-message--error" : "vo-message--ok"}`} role={isError ? "alert" : "status"}>
            {isError ? <AlertCircle size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
            <span>{message}</span>
          </div>
        )}

        <div className="vo-field">
          <label htmlFor="otp">Code de vérification</label>
          <input
            id="otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            placeholder="······"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
            maxLength={6}
            autoFocus
          />
        </div>

        <button type="submit" disabled={loading} className="vo-submit">
          {loading ? "Vérification…" : "Valider le code"}
        </button>

        <button type="button" onClick={handleResend} disabled={resending} className={`vo-resend${deliveryFailed ? " vo-resend--primary" : ""}`}>
          {resending ? "Renvoi en cours…" : "Renvoyer le code"}
        </button>
      </form>
    </div>
  );
};

export default VerifyOtp;
