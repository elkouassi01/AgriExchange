import AddToCartButton from './AddToCartButton';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './ProductsPage.css';
import { useNavigate } from 'react-router-dom';
import { API_BASE_URL, buildUploadUrl } from '../config/api';
import SponsoredProducts from './SponsoredProducts';

const DEFAULT_IMAGE = 'https://images.unsplash.com/photo-1594282486555-88f2f92b9a68';

// Trouve un nœud par id dans un arbre de profondeur quelconque
const findNode = (id, nodes) => {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children?.length) {
      const found = findNode(id, n.children);
      if (found) return found;
    }
  }
  return null;
};

// Collecte récursivement toutes les valeurs categorie d'un nœud et ses descendants
const collectValues = (node) => {
  const vals = node.categorieValue ? [node.categorieValue] : [];
  for (const child of node.children || []) vals.push(...collectValues(child));
  return vals;
};

const getCategoriesForId = (id, tree) => {
  if (!id || !tree.length) return null;
  const node = findNode(id, tree);
  if (!node) return null;
  const vals = collectValues(node);
  return vals.length > 0 ? vals : null;
};

const getLabelForId = (id, tree) => {
  if (!id) return 'Tous les étals';
  const node = findNode(id, tree);
  return node ? node.nom : '';
};

// Composant récursif pour un nœud de l'arbre (sidebar)
const TreeNode = ({ node, depth, selectedId, openGroups, onSelect, onToggle }) => {
  const activeChildren = (node.children || []).filter((c) => c.actif);
  const hasChildren = activeChildren.length > 0;
  const isActive = selectedId === node.id;
  // Profondeur 0 = style groupe, profondeur 1+ = style enfant avec indentation progressive
  const extraPad = depth > 1 ? { paddingLeft: `${1.75 + (depth - 1) * 0.9}rem` } : {};

  if (depth === 0) {
    return (
      <li className="pp-tree-group">
        <div
          className={`pp-tree-group-header${isActive ? ' pp-active' : ''}`}
          onClick={() => onSelect(node.id)}
        >
          <span>{node.nom}</span>
          {hasChildren && (
            <button className="pp-tree-arrow" onClick={(e) => onToggle(node.id, e)}>
              {openGroups[node.id] ? '▾' : '▸'}
            </button>
          )}
        </div>
        {hasChildren && openGroups[node.id] && (
          <ul className="pp-tree-children">
            {activeChildren.map((child) => (
              <TreeNode
                key={child.id}
                node={child}
                depth={1}
                selectedId={selectedId}
                openGroups={openGroups}
                onSelect={onSelect}
                onToggle={onToggle}
              />
            ))}
          </ul>
        )}
      </li>
    );
  }

  // depth >= 1
  const subChildren = activeChildren;
  return (
    <>
      <li
        className={`pp-tree-child${isActive ? ' pp-active' : ''}`}
        style={extraPad}
        onClick={(e) => { e.stopPropagation(); onSelect(node.id); }}
      >
        <span style={{ flex: 1 }}>{node.nom}</span>
        {hasChildren && (
          <button className="pp-tree-arrow" onClick={(e) => onToggle(node.id, e)}>
            {openGroups[node.id] ? '▾' : '▸'}
          </button>
        )}
      </li>
      {hasChildren && openGroups[node.id] && subChildren.map((child) => (
        <TreeNode
          key={child.id}
          node={child}
          depth={depth + 1}
          selectedId={selectedId}
          openGroups={openGroups}
          onSelect={onSelect}
          onToggle={onToggle}
        />
      ))}
    </>
  );
};

const ProductImage = ({ src, alt }) => {
  const [imgSrc, setImgSrc] = useState(DEFAULT_IMAGE);
  useEffect(() => {
    setImgSrc(src ? buildUploadUrl(src) : DEFAULT_IMAGE);
  }, [src]);
  return (
    <img
      src={imgSrc}
      alt={alt}
      className="pp-image"
      loading="lazy"
      onError={() => setImgSrc(DEFAULT_IMAGE)}
    />
  );
};

export default function ProductsPage() {
  const navigate = useNavigate();
  const [allProducts, setAllProducts]   = useState([]);
  const [categoryTree, setCategoryTree] = useState([]);
  const [loading, setLoading]           = useState(true);
  const [error, setError]               = useState(null);
  const [selectedId, setSelectedId]     = useState(null);
  const [openGroups, setOpenGroups]     = useState({});
  const [sidebarOpen, setSidebarOpen]   = useState(false);

  const controllerRef = useRef(null);
  const mountedRef = useRef(true);

  const fetchProduits = useCallback(async () => {
    // Annule toute requête précédente encore en vol (retry rapide, ou fetch initial
    // encore en cours) avant d'en démarrer une nouvelle.
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      setLoading(true);
      setError(null);

      const [prodRes, catRes] = await Promise.all([
        fetch(`${API_BASE_URL}/products?limit=100&sortBy=createdAt&sortOrder=desc`, { signal: controller.signal }),
        fetch(`${API_BASE_URL}/categories`, { signal: controller.signal }),
      ]);

      const prodData = await prodRes.json();
      if (!prodRes.ok) throw new Error(prodData.message || `Erreur ${prodRes.status}`);

      let list = [];
      if (Array.isArray(prodData))                         list = prodData;
      else if (Array.isArray(prodData.products))            list = prodData.products;
      else if (prodData.success && prodData.data?.products) list = prodData.data.products;
      else if (prodData.success && Array.isArray(prodData.data)) list = prodData.data;

      list.sort((a, b) =>
        new Date(b.createdAt || b.created_at || 0) -
        new Date(a.createdAt || a.created_at || 0)
      );
      setAllProducts(list);

      if (catRes.ok) {
        const catData = await catRes.json();
        const tree = catData.success ? catData.data : [];
        setCategoryTree(tree);
        const defaults = {};
        tree.forEach((g) => { defaults[g.id] = true; });
        setOpenGroups(defaults);
      }
    } catch (err) {
      // Une requête supplantée par une plus récente (double montage StrictMode,
      // navigation rapide...) ne doit pas écraser l'état posé par celle qui a pris le relais.
      if (!mountedRef.current || controller !== controllerRef.current) return;
      if (err.name === 'AbortError') {
        setError('Le serveur met trop de temps à répondre. Vérifiez votre connexion.');
      } else {
        setError(err.message.includes('Failed to fetch')
          ? 'Impossible de joindre le serveur.'
          : err.message);
      }
    } finally {
      clearTimeout(timeout);
      if (mountedRef.current && controller === controllerRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    fetchProduits();
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, [fetchProduits]);

  const filteredProducts = useMemo(() => {
    const cats = getCategoriesForId(selectedId, categoryTree);
    if (!cats) return allProducts;
    return allProducts.filter((p) => {
      const cat = (p.categorie || p.category || '').toLowerCase();
      return cats.some((c) => cat === c.toLowerCase());
    });
  }, [allProducts, selectedId, categoryTree]);

  const toggleGroup = (groupId, e) => {
    e.stopPropagation();
    setOpenGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleSelect = (id) => {
    setSelectedId((prev) => (prev === id ? null : id));
    setSidebarOpen(false);
  };

  if (loading) {
    return (
      <div className="pp-container">
        <div className="pp-skeleton-grid" role="status" aria-label="Chargement des étals">
          {Array.from({ length: 8 }, (_, i) => (
            <div className="pp-skeleton" key={i} aria-hidden="true">
              <div className="pp-skeleton__img" />
              <div className="pp-skeleton__line pp-skeleton__line--short" />
              <div className="pp-skeleton__line" />
              <div className="pp-skeleton__line pp-skeleton__line--price" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="pp-container">
      {/* Denrées sponsorisées en tête de liste — masqué automatiquement si aucune */}
      {!selectedId && <SponsoredProducts />}

      {/* En-tête */}
      <div className="pp-header">
        <div className="pp-header-left">
          <div>
            <h2>Étals</h2>
            <span className="pp-count">
              {filteredProducts.length} denrée{filteredProducts.length !== 1 ? 's' : ''}
              {selectedId ? ` · ${getLabelForId(selectedId, categoryTree)}` : ''}
            </span>
          </div>
        </div>
        <button className="pp-sidebar-toggle" onClick={() => setSidebarOpen(true)}>
          Filtres
        </button>
      </div>

      <div className="pp-layout">

        {/* Sidebar filtre */}
        <aside className={`pp-sidebar${sidebarOpen ? ' pp-sidebar-open' : ''}`}>
          <div className="pp-sidebar-header">
            <span className="pp-sidebar-title">Catégories</span>
            <button className="pp-sidebar-close" onClick={() => setSidebarOpen(false)}>×</button>
          </div>

          <ul className="pp-tree">
            <li
              className={`pp-tree-all${!selectedId ? ' pp-active' : ''}`}
              onClick={() => handleSelect(null)}
            >
              Tous les étals
            </li>

            {categoryTree.filter((g) => g.actif).map((group) => (
              <TreeNode
                key={group.id}
                node={group}
                depth={0}
                selectedId={selectedId}
                openGroups={openGroups}
                onSelect={handleSelect}
                onToggle={toggleGroup}
              />
            ))}
          </ul>
        </aside>

        {/* Overlay mobile */}
        {sidebarOpen && (
          <div className="pp-overlay-mobile" onClick={() => setSidebarOpen(false)} />
        )}

        {/* Contenu principal */}
        <main className="pp-main">
          {error ? (
            <div className="pp-error">
              <p>{error}</p>
              <button className="pp-button" onClick={fetchProduits}>Réessayer</button>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="pp-empty">
              <p>Aucune denrée pour cette catégorie.</p>
              <button className="pp-button" onClick={() => setSelectedId(null)}>
                Voir toutes les denrées
              </button>
            </div>
          ) : (
            <div className="pp-grid">
              {filteredProducts.map((produit) => {
                const id = produit._id || produit.id;
                const prix = `${Number(produit.prix || 0).toLocaleString('fr-FR')} FCFA / ${produit.unite || 'kg'}`;
                return (
                  <div
                    key={id}
                    className={`pp-card${produit.isFeatured || produit.is_featured ? ' pp-card--sponsored' : ''}`}
                    onClick={() => navigate(`/produits/${id}`)}
                  >
                    <div className="pp-image-wrap">
                      <ProductImage src={produit.imageUrl} alt={produit.nom} />
                      {(produit.isFeatured || produit.is_featured) && (
                        <span className="pp-sponsored-badge">Sponsorisé</span>
                      )}
                    </div>
                    <div className="pp-info">
                      {produit.categorie && (
                        <span className="pp-category-badge">{produit.categorie}</span>
                      )}
                      <h3>{produit.nom || produit.name || 'Denrée'}</h3>
                      {produit.description && (
                        <p className="pp-description">{produit.description}</p>
                      )}
                      <p className="pp-price">{prix}</p>
                    </div>
                    <button
                      className="pp-button"
                      onClick={(e) => { e.stopPropagation(); navigate(`/produits/${id}`); }}
                    >
                      Voir l'étal
                    </button>
                    <AddToCartButton produit={produit} compact />
                  </div>
                );
              })}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
