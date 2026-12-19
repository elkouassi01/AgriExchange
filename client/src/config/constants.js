// Prix d'acces aux coordonnees vendeur (doit correspondre au backend productPayments.js)
export const PRICE_CONSUMER = 150;
export const PRICE_VISITOR = 300;

// Image par defaut si le produit n'en a pas
export const DEFAULT_PRODUCT_IMAGE = 'https://images.unsplash.com/photo-1594282486555-88f2f92b9a68';

// Types d'exploitation — liste unique pour l'inscription ET la fiche profil
// (la valeur est enregistrée telle quelle en base : ne pas la modifier sans migrer les données)
export const TYPE_EXPLOITATION_OPTIONS = [
  { value: 'cultures vivrières', label: 'Cultures vivrières (igname, manioc, maïs…)' },
  { value: 'maraîchage', label: 'Maraîchage (légumes, tomates, piments…)' },
  { value: 'cultures de rente', label: 'Cultures de rente (cacao, café, coton…)' },
  { value: 'élevage', label: 'Élevage (bovins, ovins, volaille…)' },
  { value: 'arboriculture', label: 'Arboriculture fruitière (mangue, anacarde…)' },
  { value: 'pisciculture', label: 'Pisciculture / Aquaculture' },
  { value: 'mixte', label: 'Exploitation mixte (plusieurs activités)' },
];

// Fin de la promo inscription gratuite agriculteurs (31 decembre 2026)
export const PROMO_FIN_AGRICULTEUR = new Date('2026-12-31T23:59:59');
