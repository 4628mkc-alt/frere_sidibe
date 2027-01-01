/** Catalogue des droits attribuables à un utilisateur. */
export const PERMISSION_GROUPS = [
  {
    label: 'Tableau de bord & ventes',
    items: [
      { key: 'dashboard', label: 'Voir le tableau de bord' },
      { key: 'cash_revenue', label: 'Voir le chiffre d’affaires' },
      { key: 'pos', label: 'Nouvelle vente (POS)' },
      { key: 'invoices_view', label: 'Voir les factures' },
      { key: 'invoices_validate', label: 'Valider les factures brouillons' },
      { key: 'invoices_manage', label: 'Modifier, annuler ou supprimer une facture' },
      { key: 'invoices_pay', label: 'Régler une facture' },
    ],
  },
  {
    label: 'Produits & stocks',
    items: [
      { key: 'products_view', label: 'Voir les produits et les stocks' },
      { key: 'products_create', label: 'Créer des produits' },
      { key: 'products_manage', label: 'Modifier ou supprimer des produits' },
      { key: 'stock_movements', label: 'Voir les mouvements de stock' },
      { key: 'transfers', label: 'Effectuer des transferts de stock' },
      { key: 'purchases', label: 'Achats fournisseurs' },
    ],
  },
  {
    label: 'Clients & finances',
    items: [
      { key: 'clients_view', label: 'Voir le répertoire des clients' },
      { key: 'clients_manage', label: 'Créer, modifier ou supprimer un client' },
      { key: 'debts', label: 'Suivi et recouvrement des dettes' },
      { key: 'bank_view', label: 'Consulter Banque|Caisse' },
      { key: 'bank_manage', label: 'Créer des virements et des dépenses' },
      { key: 'bank_validate', label: 'Valider ou annuler les virements' },
    ],
  },
  {
    label: 'Administration',
    items: [
      { key: 'orders', label: 'Gérer les commandes' },
      { key: 'reports', label: 'Voir les rapports et finances' },
      { key: 'annual_archives', label: 'Historiques annuelles' },
      { key: 'users', label: 'Voir les utilisateurs' },
      { key: 'users_manage', label: 'Créer, modifier ou supprimer des utilisateurs' },
      { key: 'points_of_sale', label: 'Gérer les boutiques et dépôts' },
      { key: 'salaries', label: 'Gérer les salaires des vendeurs' },
      { key: 'settings', label: 'Accéder aux paramètres' },
      { key: 'theme', label: 'Personnaliser le thème d’affichage' },
    ],
  },
] as const;

export const ALL_PERMISSIONS: string[] = PERMISSION_GROUPS.flatMap((group) =>
  group.items.map((item) => item.key)
);

const VENDEUR_DEFAULTS = [
  'dashboard', 'pos', 'invoices_view', 'invoices_validate', 'products_view',
  'stock_movements', 'clients_view', 'debts', 'bank_view', 'bank_manage',
  'settings', 'theme',
];

const GERANT_DEFAULTS = [
  ...VENDEUR_DEFAULTS,
  'cash_revenue', 'invoices_manage', 'invoices_pay', 'products_create',
  'products_manage', 'transfers', 'purchases', 'clients_manage', 'orders',
  'reports', 'users', 'users_manage', 'points_of_sale',
];

const MAGASINIER_DEFAULTS = [
  'dashboard', 'products_view', 'products_create', 'stock_movements',
  'transfers', 'settings', 'theme',
];

export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  ADMIN: ALL_PERMISSIONS,
  GERANT: GERANT_DEFAULTS,
  VENDEUR: VENDEUR_DEFAULTS,
  MAGASINIER: MAGASINIER_DEFAULTS,
};

/** Décode la valeur stockée en base (JSON ou tableau) avec repli sur le rôle. */
export function resolvePermissions(role: string | undefined, raw?: string | string[] | null): string[] {
  if (Array.isArray(raw) && raw.length > 0) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as string[];
    } catch {
      // ancien format ou valeur invalide : on utilise les droits du rôle
    }
  }
  return DEFAULT_ROLE_PERMISSIONS[role || ''] || [];
}

/** Statuts de facture considérés comme « non payés » (reste à payer > 0 possible). */
export const STATUTS_FACTURE_NON_PAYEE = ['IMPAYE', 'PARTIEL'] as const;

/** Une facture est non payée lorsqu'elle est impayée ou seulement partiellement réglée. */
export function factureEstNonPayee(statut?: string | null): boolean {
  return statut === 'IMPAYE' || statut === 'PARTIEL';
}

/**
 * Règle métier de correction d'une facture :
 * - le droit `invoices_manage` autorise toutes les corrections (y compris factures payées) ;
 * - les vendeurs (rôle VENDEUR) peuvent corriger uniquement les factures non payées
 *   (IMPAYE / PARTIEL), et ce uniquement dans leur boutique (vérifié côté API).
 *
 * Côté interface, `hasPermission` ajoute déjà les administrateurs ; ce helper sert
 * aussi de référence côté serveur avec les permissions résolues de l'utilisateur.
 */
export function peutModifierFactureSelonRole(params: {
  role?: string | null;
  permissions?: string[] | null;
  statut?: string | null;
}): boolean {
  const perms = Array.isArray(params.permissions) ? params.permissions : [];
  if (perms.includes('invoices_manage')) return true;
  if (params.role === 'VENDEUR' && factureEstNonPayee(params.statut)) return true;
  return false;
}

/** Chemin de navigation -> droit requis. */
export const ROUTE_PERMISSIONS: Record<string, string> = {
  '/': 'dashboard',
  '/ventes': 'invoices_view',
  '/produits': 'products_view',
  '/clients': 'clients_view',
  '/banque-caisse': 'bank_view',
  '/boutique': 'dashboard',
  '/commandes': 'orders',
  '/parametres': 'settings',
  '/rapports': 'reports',
  '/achats': 'purchases',
  '/dettes': 'debts',
  '/transferts': 'transfers',
  '/mouvements-stock': 'stock_movements',
  '/utilisateurs': 'users',
  '/points-de-vente': 'points_of_sale',
  '/salaires': 'salaries',
};
