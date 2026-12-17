import React, { useCallback, useEffect, useState } from 'react';
import { Chip, CircularProgress } from '@mui/material';
import './TransactionsPage.css';
import './ContactsSalesPage.css';
import {
  fetchContactStats, fetchContactsToRefund, fetchSuspendedSellers,
  markContactRefunded, reactivateSeller,
} from '../../services/adminService';

const fmt = (n) => Number(n || 0).toLocaleString('fr-FR');
const fmtDate = (d) => (d
  ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '—');

const StatCard = ({ label, value, sub, color }) => (
  <div className="tx-stat-card" style={{ borderTop: `3px solid ${color}` }}>
    <div>
      <div className="tx-stat-value" style={{ color }}>{value}</div>
      <div className="tx-stat-label">{label}</div>
      {sub && <div className="tx-stat-sub">{sub}</div>}
    </div>
  </div>
);

const ContactsSalesPage = () => {
  const [stats, setStats] = useState(null);
  const [refunds, setRefunds] = useState([]);
  const [sellers, setSellers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [s, r, v] = await Promise.all([fetchContactStats(), fetchContactsToRefund(), fetchSuspendedSellers()]);
      setStats(s.data);
      setRefunds(r.data || []);
      setSellers(v.data || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleRefund = async (c) => {
    const montant = fmt(c.montant_paye);
    if (!window.confirm(`Confirmez-vous avoir remboursé ${montant} FCFA à ${c.buyer_nom || "l'acheteur"} (${c.buyer_phone || 'numéro inconnu'}) ?`)) return;
    setBusyId(c.id);
    setNotice('');
    try {
      await markContactRefunded(c.id);
      setNotice('Remboursement enregistré.');
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleReactivate = async (s) => {
    if (!window.confirm(`Confirmez-vous que ${s.ferme_nom || s.nom} a réglé sa pénalité de ${fmt(s.penalty_amount)} FCFA ?`)) return;
    setBusyId(s.id);
    setNotice('');
    try {
      await reactivateSeller(s.id);
      setNotice('Vendeur réactivé.');
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page-transactions">
      <div className="tx-header">
        <div>
          <h1 className="tx-title">Contacts & ventes</h1>
          <p className="tx-sub">
            Un contact payé devient une vente dès que le vendeur répond. Sans réponse en 72 h, l'acheteur est à rembourser
            et le vendeur reçoit une pénalité de 110 %.
          </p>
        </div>
      </div>

      {stats && (
        <div className="tx-stats-row">
          <StatCard label="Ventes (contacts établis)" value={fmt(stats.established)} color="#15803d" />
          <StatCard label="Chiffre d'affaires" value={`${fmt(stats.revenue)} FCFA`} color="#15803d" />
          <StatCard label="En attente du vendeur" value={fmt(stats.pending)} color="#b45309" />
          <StatCard label="À rembourser" value={fmt(stats.toRefund)} color="#b91c1c" />
          <StatCard label="Remboursés" value={fmt(stats.refunded)} color="#0369a1" />
        </div>
      )}

      {error && <div className="tx-error" role="alert">{error}</div>}
      {notice && <div className="cs-notice" role="status">{notice}</div>}

      {loading ? (
        <div className="tx-loading"><CircularProgress color="success" size={32} /><span>Chargement…</span></div>
      ) : (
        <>
          <h2 className="cs-section-title">À rembourser</h2>
          <p className="cs-section-help">Remboursez l'acheteur en Mobile Money, puis enregistrez-le ici.</p>
          <div className="tx-table-wrap">
            <table className="tx-table">
              <thead>
                <tr>
                  <th>Denrée</th><th>Acheteur</th><th>Montant</th><th>Vendeur</th><th>Pénalité</th><th>Échéance</th><th aria-label="Action" />
                </tr>
              </thead>
              <tbody>
                {refunds.length === 0 && (
                  <tr><td colSpan={7} className="tx-empty">Aucun remboursement à faire</td></tr>
                )}
                {refunds.map((c) => (
                  <tr key={c.id} className="tx-row">
                    <td className="tx-cell">{c.product_nom || '—'}</td>
                    <td className="tx-cell">
                      <div className="tx-user-nom">{c.buyer_nom || '—'}</div>
                      <div className="tx-user-email">{c.buyer_phone || '—'}</div>
                    </td>
                    <td className="tx-cell"><span className="tx-montant">{fmt(c.montant_paye)} <span className="tx-devise">FCFA</span></span></td>
                    <td className="tx-cell">
                      <div className="tx-user-nom">{c.seller_ferme_nom || c.seller_nom || '—'}</div>
                      {c.seller_replied_late === 1 && (
                        <Chip label="A répondu en retard" size="small" sx={{ mt: 0.5, fontSize: '0.7rem', backgroundColor: '#fef3c7', color: '#92400e' }} />
                      )}
                    </td>
                    <td className="tx-cell">{c.penalty_amount ? `${fmt(c.penalty_amount)} FCFA` : '—'}</td>
                    <td className="tx-cell">{fmtDate(c.expires_at)}</td>
                    <td className="tx-cell">
                      <button type="button" className="cs-btn" disabled={busyId === c.id} onClick={() => handleRefund(c)}>
                        {busyId === c.id ? 'Enregistrement…' : 'Marquer remboursé'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className="cs-section-title">Vendeurs suspendus</h2>
          <p className="cs-section-help">Réactivez un vendeur une fois sa pénalité réglée.</p>
          <div className="tx-table-wrap">
            <table className="tx-table">
              <thead>
                <tr><th>Vendeur</th><th>Téléphone</th><th>Pénalité due</th><th>Suspendu le</th><th aria-label="Action" /></tr>
              </thead>
              <tbody>
                {sellers.length === 0 && (
                  <tr><td colSpan={5} className="tx-empty">Aucun vendeur suspendu</td></tr>
                )}
                {sellers.map((s) => (
                  <tr key={s.id} className="tx-row">
                    <td className="tx-cell">
                      <div className="tx-user-nom">{s.ferme_nom || s.nom}</div>
                      {s.ferme_nom && <div className="tx-user-email">{s.nom}</div>}
                    </td>
                    <td className="tx-cell">{s.contact || '—'}</td>
                    <td className="tx-cell"><span className="tx-montant">{fmt(s.penalty_amount)} <span className="tx-devise">FCFA</span></span></td>
                    <td className="tx-cell">{fmtDate(s.suspended_at)}</td>
                    <td className="tx-cell">
                      <button type="button" className="cs-btn" disabled={busyId === s.id} onClick={() => handleReactivate(s)}>
                        {busyId === s.id ? 'Réactivation…' : 'Réactiver'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

export default ContactsSalesPage;
