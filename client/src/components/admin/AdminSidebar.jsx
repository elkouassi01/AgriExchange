// src/components/admin/AdminSidebar.jsx
import React, { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useUser } from '../../contexts/UserContext';
import {
  HiChartPie,
  HiUserGroup,
  HiCurrencyDollar,
  HiChatAlt2,
  HiCreditCard,
  HiCog,
  HiLogout,
  HiChevronLeft,
  HiChevronRight,
  HiShieldCheck,
  HiClipboardList,
  HiTag
} from 'react-icons/hi';
import './AdminSidebar.css'; 

const TABLET_QUERY = '(min-width: 769px) and (max-width: 1024px)';
const MOBILE_QUERY = '(max-width: 768px)';

function useMediaQuery(query) {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = (e) => setMatches(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return [matches, setMatches];
}

const AdminSidebar = () => {
  const { logout } = useUser();
  useLocation(); // Required for NavLink to work properly
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);

  // Tablette (769–1024 px) : la barre est étroite (80 px), on n'affiche que les icônes
  const [isTablet] = useMediaQuery(TABLET_QUERY);
  const [isMobile] = useMediaQuery(MOBILE_QUERY);
  // Le tiroir mobile affiche toujours les libellés, quel que soit l'état « replié » choisi sur bureau
  const collapsed = !isMobile && (isCollapsed || isTablet);

  // Échap ferme le tiroir mobile
  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setMobileMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const navItems = [
    { path: '/admin', label: 'Tableau de bord', icon: <HiChartPie /> },
    { path: '/admin/users', label: 'Utilisateurs', icon: <HiUserGroup /> },
    { path: '/admin/moderation', label: 'Modération', icon: <HiShieldCheck /> },
    { path: '/admin/transactions', label: 'Transactions', icon: <HiCurrencyDollar /> },
    { path: '/admin/contacts', label: 'Contacts & ventes', icon: <HiChatAlt2 /> },
    { path: '/admin/subscriptions', label: 'Abonnements', icon: <HiCreditCard /> },
    { path: '/admin/categories', label: 'Catégories', icon: <HiTag /> },
    { path: '/admin/audit', label: 'Audit', icon: <HiClipboardList /> },
    { path: '/admin/settings', label: 'Paramètres', icon: <HiCog /> },
  ];

  return (
    <div className={`admin-sidebar-container ${isCollapsed ? 'is-collapsed' : ''}`}>
      <button 
        className="mobile-menu-button"
        onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
        aria-label={mobileMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
        aria-expanded={mobileMenuOpen}
      >
        <svg aria-hidden="true" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      {/* Voile derrière le tiroir mobile */}
      {mobileMenuOpen && (
        <div className="admin-sidebar-overlay" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />
      )}

      <aside 
        className={`admin-sidebar ${mobileMenuOpen ? 'mobile-open' : ''} ${collapsed ? 'collapsed' : ''}`}
        aria-label="Navigation principale"
      >
        <div className="admin-sidebar-header">
          <div className="brand-icon">
            <HiChartPie className="w-6 h-6" />
          </div>
          {!collapsed && <h1 className="brand-text"> Admin</h1>}
          <button 
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="collapse-button"
            aria-label={collapsed ? "Développer" : "Replier"}
          >
            {collapsed ? <HiChevronRight /> : <HiChevronLeft />}
          </button>
        </div>

        <nav className="admin-nav">
          <ul className="nav-list">
            {navItems.map((item) => (
              <li key={item.path}>
                <NavLink
                  to={item.path}
                  className={({ isActive }) => 
                    `nav-link ${isActive ? 'active' : ''} ${collapsed ? 'collapsed' : ''}`
                  }
                  onClick={() => setMobileMenuOpen(false)}
                  title={collapsed ? item.label : undefined}
                  aria-label={collapsed ? item.label : undefined}
                >
                  <span className="nav-icon">{item.icon}</span>
                  {!collapsed && <span>{item.label}</span>}
                  {/* Ajout du tooltip pour l'état replié */}
                  {collapsed && (
                    <span className="tooltip">{item.label}</span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-auto">
          <button
            onClick={() => { setMobileMenuOpen(false); logout(); }}
            className={`logout-button ${collapsed ? 'collapsed' : ''}`}
            aria-label="Déconnexion"
            title={collapsed ? 'Déconnexion' : undefined}
          >
            <HiLogout className="w-5 h-5" />
            {!collapsed && <span>Déconnexion</span>}
            {/* Ajout du tooltip pour le bouton de déconnexion en état replié */}
            {collapsed && (
              <span className="tooltip">Déconnexion</span>
            )}
          </button>
        </div>
      </aside>
    </div>
  );
};

export default AdminSidebar;