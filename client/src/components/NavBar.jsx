import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useUser } from '../contexts/UserContext';
import { useSocket } from '../contexts/SocketContext';
import { useCart } from '../contexts/CartContext';
import { Menu, X, HandCoins, Home, Leaf, User, LogIn, LogOut, Sprout, Search, MessageSquare, Map, ShoppingBasket } from 'lucide-react';
import api from '../services/axiosConfig';
import './NavBar.css';

function NavBar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const { user, logout } = useUser();
  const { getSocket, unreadCount, setUnreadCount } = useSocket();
  const { count: cartCount, bump: cartBump } = useCart();
  const navigate = useNavigate();
  const location = useLocation();

  // Charger le nombre de messages non lus au montage
  useEffect(() => {
    if (!user) { setUnreadCount(0); return; }
    api.get('/chat/unread/count')
      .then(res => setUnreadCount(res.data.count || 0))
      .catch(() => {});
  }, [user, setUnreadCount]);

  // Écouter les nouveaux messages pour incrémenter le badge
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const handleNew = () => {
      // Ne pas incrémenter si l'utilisateur est déjà sur /messages (MessagesPage gère le décompte)
      if (location.pathname !== '/messages') {
        setUnreadCount(prev => prev + 1);
      }
    };
    socket.on('new_message', handleNew);
    return () => socket.off('new_message', handleNew);
  }, [getSocket, setUnreadCount, location.pathname]);

  const toggleMenu = () => setMenuOpen(!menuOpen);
  const closeMenu = () => setMenuOpen(false);

  // Échap referme le tiroir mobile
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const handleLogout = () => {
    logout();
    navigate('/');
    closeMenu();
  };

  const handleSearch = (e) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q) {
      navigate(`/recherche?q=${encodeURIComponent(q)}`);
      setSearchQuery('');
      closeMenu();
    }
  };

  // Déterminer le chemin du dashboard en fonction du rôle
  const getDashboardPath = () => {
    if (user?.role === 'admin') return '/admin/dashboard';
    if (user?.role === 'agriculteur') return '/profil-agriculteur';
    if (user?.role === 'consommateur') return '/profil-consommateur';
    return null;
  };

  const dashboardPath = getDashboardPath();

  // Calcul des initiales
  const fullName = `${user?.prenom || ''} ${user?.nom || ''}`.trim();
  const initials = fullName
    .split(' ')
    .filter(Boolean)
    .map(word => word[0].toUpperCase())
    .join('')
    .slice(0, 2);

  return (
    <nav className="navbar" aria-label="Navigation principale">
      {/* Logo principal */}
      <Link to="/" className="navbar-brand" aria-label="VivriMarket, accueil">
        <div className="navbar-logo-icon-wrapper">
          <Sprout size={30} className="navbar-logo-sprout" />
        </div>
        <span className="navbar-logo-text">
          <span className="logo-vivri">Vivri</span><span className="logo-market">Market</span>
        </span>
      </Link>

      {/* Bouton menu mobile */}
      <button
        className="menu-toggle"
        onClick={toggleMenu}
        aria-label={menuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
        aria-expanded={menuOpen}
        aria-controls="navbar-links"
      >
        {menuOpen ? <X size={24} /> : <Menu size={24} />}
      </button>

      {/* Voile derrière le tiroir mobile */}
      {menuOpen && <div className="navbar-overlay" onClick={closeMenu} aria-hidden="true" />}

      {/* Liens de navigation */}
      <div id="navbar-links" className={`navbar-links ${menuOpen ? 'active' : ''}`}>

        {/* Barre de recherche */}
        <form className="navbar-search" onSubmit={handleSearch}>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher une denrée..."
            className="navbar-search-input"
            aria-label="Rechercher"
          />
          <button type="submit" className="navbar-search-btn" aria-label="Lancer la recherche">
            <Search size={16} />
          </button>
        </form>

        <NavLink to="/" icon={<Home size={18} />} onClick={closeMenu}>
          Accueil
        </NavLink>

        <NavLink to="/produits" icon={<Leaf size={18} />} onClick={closeMenu}>
          Étals
        </NavLink>

        <Link
          to="/panier"
          className="navbar-link navbar-cart-link"
          onClick={closeMenu}
          aria-current={location.pathname === '/panier' ? 'page' : undefined}
          aria-label={`Panier, ${cartCount} article${cartCount > 1 ? 's' : ''}`}
        >
          <span className="navbar-messages-icon-wrap" data-cart-target>
            <ShoppingBasket size={18} aria-hidden="true" />
            {cartCount > 0 && (
              // key = bump : le badge est recréé à chaque ajout, ce qui rejoue son rebond
              <span key={cartBump} className="navbar-msg-badge navbar-cart-badge">
                {cartCount > 99 ? '99+' : cartCount}
              </span>
            )}
          </span>
          <span>Panier</span>
        </Link>

        <NavLink to="/offres" icon={<HandCoins size={18} />} onClick={closeMenu}>
          Forfaits
        </NavLink>

        {user?.role === 'consommateur' && (
          <NavLink to="/carte" icon={<Map size={18} />} onClick={closeMenu}>
            Carte
          </NavLink>
        )}

        {/* Messages — visible uniquement si connecté */}
        {user && (
          <Link
            to="/messages"
            className="navbar-link navbar-messages-link"
            onClick={closeMenu}
            aria-current={location.pathname === '/messages' ? 'page' : undefined}
          >
            <span className="navbar-messages-icon-wrap">
              <MessageSquare size={18} aria-hidden="true" />
              {unreadCount > 0 && (
                <span className="navbar-msg-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
              )}
            </span>
            <span>Messages</span>
          </Link>
        )}

        {/* Lien vers tableau de bord si connecté */}
        {dashboardPath && (
          <NavLink to={dashboardPath} icon={!user?.photo ? <User size={18} /> : null} onClick={closeMenu}>
            {user?.photo ? (
              <img
                src={user.photo}
                alt={fullName || 'Profil'}
                className="navbar-avatar"
                title={fullName}
              />
            ) : initials ? (
              <span className="initials-circle" title={fullName}>
                {initials}
              </span>
            ) : (
              <span>Tableau de bord</span>
            )}
          </NavLink>
        )}

        {/* Connexion ou Déconnexion */}
        {!user ? (
          <NavLink to="/connexion" icon={<LogIn size={18} />} onClick={closeMenu}>
            Connexion
          </NavLink>
        ) : (
          <button className="navbar-link logout-button" onClick={handleLogout}>
            <LogOut size={18} />
            <span>Déconnexion</span>
          </button>
        )}
      </div>
    </nav>
  );
}

// Composant réutilisable pour les liens
const NavLink = ({ to, icon, children, onClick }) => {
  const { pathname } = useLocation();
  const isActive = to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);
  return (
    <Link to={to} className="navbar-link" onClick={onClick} aria-current={isActive ? 'page' : undefined}>
      {icon}
      <span>{children}</span>
    </Link>
  );
};

export default NavBar;