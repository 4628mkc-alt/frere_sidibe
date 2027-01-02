'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  CheckCircle,
  AlertTriangle,
  CreditCard,
  Banknote,
  Smartphone,
  Printer,
  Sparkles,
  User,
  Package,
  Layers,
  ArrowRight,
  Receipt,
  X,
  FileText,
  MessageCircle,
  Mail,
  Store,
  TrendingDown,
} from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import AnimatedModal from '@/components/AnimatedModal';
import { useAuth } from '@/contexts/AuthContext';
import { enqueuePendingSale, getPendingSalesCount, makeOfflineId, syncPendingSales } from '@/lib/offlineSalesQueue';
import { useToast } from '@/contexts/ToastContext';
import { useSettings } from '@/contexts/SettingsContext';
import {
  computeBoutiquePriceBoundaries,
  resolvePrixVenteBoutique,
} from '@/lib/boutiquePricing';
import {
  printInvoice,
  sendInvoiceViaWhatsApp,
  downloadInvoicePdf,
  getEmailInvoiceUrl,
  InvoiceData,
} from '@/lib/invoicePdf';

interface Variante {
  id: number;
  taille?: string;
  couleur?: string;
  prix: number;
  coutAchat?: number;
  quantiteStock: number;
  reference?: string;
  stocksParPoint?: Array<{ id: number; pointDeVenteId: number; quantite: number }>;
}

interface Produit {
  id: number;
  nom: string;
  ref?: string;
  description?: string;
  categorieId?: number;
  categorieNom?: string;
  imageUrl?: string;
  variantes: Variante[];
  statsParBoutique?: Record<number, { stock: number; vendu: number; ajoute: number }>;
}

interface CartItem {
  produitId: number;
  varianteId: number;
  nom: string;
  taille?: string;
  couleur?: string;
  prix: number; // prix effectif (utilisé pour la vente)
  prixOriginal: number; // prix catalogue initial
  prixPersonnalise: boolean; // si vrai, "prix" est un nouveau prix saisi
  coutAchat?: number;
  quantite: number;
  stockDisponible: number;
}

interface Client {
  id: number;
  nom: string;
  telephone?: string;
  adresse?: string;
  email?: string;
  ville?: string;
  soldeDette: number;
}

export default function PosPage() {
  const { showSuccess, showError, showWarning } = useToast();

  // Offline / sync ventes
  const [pendingSalesCount, setPendingSalesCount] = useState(0);
  const [isSyncingSales, setIsSyncingSales] = useState(false);
  const [isOnline, setIsOnline] = useState(true);

  const refreshPendingSalesCount = () => setPendingSalesCount(getPendingSalesCount());

  const runSalesSync = async (silent = false) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      refreshPendingSalesCount();
      return;
    }
    setIsOnline(true);
    setIsSyncingSales(true);
    try {
      const result = await syncPendingSales();
      refreshPendingSalesCount();
      if (result.synced > 0 && !silent) {
        showSuccess(`${result.synced} vente(s) hors ligne synchronis?e(s).`, 'Synchronisation');
      }
    } finally {
      setIsSyncingSales(false);
    }
  };

  useEffect(() => {
    refreshPendingSalesCount();
    setIsOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    runSalesSync(true);
    const onOnline = () => { setIsOnline(true); runSalesSync(false); };
    const onOffline = () => { setIsOnline(false); refreshPendingSalesCount(); };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const interval = setInterval(() => { runSalesSync(true); }, 15000);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { user, activePointVenteId, activePointVenteNom, isVendeur, isAdmin, isGerant, setActivePointVente } = useAuth();
  const [pointsDeVente, setPointsDeVente] = useState<Array<{ id: number; nom: string; ville?: string }>>([]);
  const { settings } = useSettings();

  const targetPointVenteId = isVendeur
    ? (user?.pointVenteId ?? activePointVenteId)
    : (activePointVenteId ?? user?.pointVenteId);

  const [produits, setProduits] = useState<Produit[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);

  // Prix de vente caisse POS de la boutique : ajustement automatique par gamme
  // (moins chers → min, intermédiaires → normal, plus chers → max).
  const limitesPrixPOS = useMemo(
    () => computeBoutiquePriceBoundaries(produits.flatMap((p) => (p.variantes || []).map((v) => Number(v.prix) || 0))),
    [produits]
  );
  const prixVenteBoutique = (prixBase: number | string | null | undefined) =>
    resolvePrixVenteBoutique({
      adjustments: settings?.boutiquePriceAdjustments,
      pointDeVenteId: targetPointVenteId,
      prixBase,
      boundaries: limitesPrixPOS,
    });

  // Filters
  const [searchTerm, setSearchTerm] = useState('');

  // Cart & Client state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [hydratedCartKey, setHydratedCartKey] = useState<string | null>(null);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedDraftRef = useRef<string | null>(null);
  const draftLoadDoneRef = useRef(false);
  const cartStorageKey = `sidibe_pos_cart_${user?.id || 'invite'}_${targetPointVenteId ?? 'global'}`;
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [clientSearch, setClientSearch] = useState('');
  const [showClientDropdown, setShowClientDropdown] = useState(false);

  // Champs client obligatoires et facultatifs
  const [clientNom, setClientNom] = useState('');
  const [clientTelephone, setClientTelephone] = useState('');
  const [clientAdresse, setClientAdresse] = useState('');
  const [clientEmail, setClientEmail] = useState('');

  // Orange Money
  const [orangeMoneyRef, setOrangeMoneyRef] = useState('');

  // Checkout Modal
  const [isCheckoutModalOpen, setIsCheckoutModalOpen] = useState(false);
  const [modePaiement, setModePaiement] = useState<string>('ESPECES');
  const [remise, setRemise] = useState<string>('0');
  const [montantRecu, setMontantRecu] = useState<string>('');
  const estBrouillon = modePaiement === 'BROUILLON';
  const [pendingRemiseId, setPendingRemiseId] = useState<number | null>(null);
  const [pendingRemiseReference, setPendingRemiseReference] = useState<string | null>(null);
  const [attenteRemise, setAttenteRemise] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);

  // Receipt Modal
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [completedSale, setCompletedSale] = useState<{
    reference: string;
    numeroFacture?: string;
    sousTotal: number;
    remise: number;
    total: number;
    montantPaye: number;
    montantRestant: number;
    modePaiement: string;
    nomClient: string;
    telephoneClient?: string;
    adresseClient?: string;
    emailClient?: string;
    dateVente: string;
    boutiqueNom: string;
    boutiqueVille?: string;
    boutiqueAdresse?: string;
    boutiqueTelephone?: string;
    lignes: Array<{ nomProduit: string; varianteInfo?: string; quantite: number; prixUnitaire: number; totalLigne: number }>;
  } | null>(null);

  // Fetch initial data
  useEffect(() => {
    async function loadData() {
      try {
        setLoading(true);
        const [prodRes, clientsRes, pdvRes] = await Promise.all([
          fetch('/api/produits'),
          fetch(`/api/clients?pointVenteId=${targetPointVenteId}`),
          fetch('/api/points-de-vente'),
        ]);
        const prodData = await prodRes.json();
        const clientsData = await clientsRes.json();
        const pdvData = await pdvRes.json().catch(() => ({}));
        if (prodData.success) {
          setProduits(prodData.produits || []);
        }
        if (clientsData.success) {
          setClients(clientsData.clients || []);
        }
        const pdvList = Array.isArray(pdvData) ? pdvData : (pdvData.pointsDeVente || pdvData.data || []);
        if (Array.isArray(pdvList)) {
          setPointsDeVente(pdvList.map((p: any) => ({ id: p.id, nom: p.nom, ville: p.ville })));
        }
      } catch (err) {
        console.error('Erreur chargement POS:', err);
        showError('Impossible de charger le catalogue de la caisse.', 'Erreur r?seau');
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  // Restauration du panier depuis le stockage local (conservé jusqu'à ce que le vendeur le vide)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(cartStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          cart?: CartItem[];
          clientNom?: string;
          clientTelephone?: string;
          clientAdresse?: string;
          clientEmail?: string;
          remise?: string;
        };
        if (Array.isArray(parsed.cart)) {
          setCart(parsed.cart.filter((it) => it && it.varianteId && Number(it.quantite) > 0));
        } else {
          setCart([]);
        }
        if (typeof parsed.clientNom === 'string') setClientNom(parsed.clientNom);
        if (typeof parsed.clientTelephone === 'string') setClientTelephone(parsed.clientTelephone);
        if (typeof parsed.clientAdresse === 'string') setClientAdresse(parsed.clientAdresse);
        if (typeof parsed.clientEmail === 'string') setClientEmail(parsed.clientEmail);
        if (typeof parsed.remise === 'string') setRemise(parsed.remise);
      } else {
        setCart([]);
      }
    } catch {
      setCart([]);
    }
    setHydratedCartKey(cartStorageKey);
  }, [cartStorageKey]);

  // Sauvegarde continue du panier dans le stockage local
  useEffect(() => {
    if (hydratedCartKey !== cartStorageKey) return;
    try {
      if (cart.length === 0) {
        window.localStorage.removeItem(cartStorageKey);
      } else {
        window.localStorage.setItem(
          cartStorageKey,
          JSON.stringify({ cart, clientNom, clientTelephone, clientAdresse, clientEmail, remise })
        );
      }
    } catch {
      // ignore
    }
  }, [cart, clientNom, clientTelephone, clientAdresse, clientEmail, remise, hydratedCartKey, cartStorageKey]);

  // Sauvegarde automatique du panier en brouillon (sans toucher au stock)
  useEffect(() => {
    if (hydratedCartKey !== cartStorageKey) return;
    if (!user?.id) return;
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    draftTimerRef.current = setTimeout(() => {
      const headers = { 'Content-Type': 'application/json' };
      if (cart.length === 0) {
        fetch('/api/pos/brouillon', {
          method: 'DELETE',
          headers,
          body: JSON.stringify({
            vendeurId: user.id,
            pointVenteId: targetPointVenteId,
            draftReference: loadedDraftRef.current || undefined,
          }),
        }).catch(() => {});
        return;
      }
      fetch('/api/pos/brouillon', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          cartItems: cart,
          clientId: selectedClient?.id ?? null,
          nomClient: clientNom || clientSearch || selectedClient?.nom || '',
          telephoneClient: clientTelephone || selectedClient?.telephone || '',
          adresseClient: clientAdresse || selectedClient?.adresse || '',
          emailClient: clientEmail || selectedClient?.email || '',
          remise: parseFloat(remise) || 0,
          pointVenteId: targetPointVenteId,
          vendeurId: user.id,
          draftReference: loadedDraftRef.current || undefined,
        }),
      }).catch(() => {});
    }, 600);
    return () => {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    };
  }, [hydratedCartKey, cartStorageKey, cart, selectedClient, clientNom, clientTelephone, clientAdresse, clientEmail, clientSearch, remise, targetPointVenteId, user?.id]);

  // Reprise d'une facture en brouillon dans le panier (depuis Ventes / Factures)
  useEffect(() => {
    if (loading || produits.length === 0) return;
    if (draftLoadDoneRef.current) return;
    if (typeof window === 'undefined') return;
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem('sidibe_pos_draft_to_load');
    } catch {
      return;
    }
    if (!raw) return;
    draftLoadDoneRef.current = true;
    try {
      const draft = JSON.parse(raw) as {
        venteId?: number;
        reference?: string;
        pointVenteId?: number | null;
        pointVenteNom?: string;
        clientId?: number | null;
        nomClient?: string;
        telephoneClient?: string;
        remise?: number;
        modePaiement?: string;
        lignes?: Array<{
          produitId?: number | null;
          varianteId?: number | null;
          nomProduit: string;
          varianteInfo?: string | null;
          quantite: number;
          prixUnitaire: number;
          coutUnitaire?: number | null;
        }>;
      };
      window.sessionStorage.removeItem('sidibe_pos_draft_to_load');

      const draftPdvId = draft.pointVenteId ? Number(draft.pointVenteId) : targetPointVenteId;
      const mappedCart: CartItem[] = [];
      (draft.lignes || []).forEach((l) => {
        if (!l.varianteId) return;
        let foundProduit: Produit | undefined;
        let foundVariante: Variante | undefined;
        for (const p of produits) {
          const v = (p.variantes || []).find((vr) => Number(vr.id) === Number(l.varianteId));
          if (v) {
            foundProduit = p;
            foundVariante = v;
            break;
          }
        }
        if (!foundProduit && l.produitId != null) {
          foundProduit = produits.find((p) => Number(p.id) === Number(l.produitId));
        }
        if (!foundVariante && foundProduit) {
          foundVariante = (foundProduit.variantes || []).find((v) => Number(v.id) === Number(l.varianteId));
        }
        const prixOriginal = foundVariante ? Number(foundVariante.prix) || 0 : Number(l.prixUnitaire) || 0;
        const prixAuto = prixVenteBoutique(prixOriginal);
        const prix = Number(l.prixUnitaire);
        const sp = foundVariante?.stocksParPoint?.find(
          (s) => Number(s.pointDeVenteId) === Number(draftPdvId)
        );
        const stock = draftPdvId
          ? (sp ? Number(sp.quantite) || 0 : 0)
          : (foundVariante ? Number(foundVariante.quantiteStock) || 0 : 0);
        mappedCart.push({
          produitId: foundProduit?.id ?? Number(l.produitId) ?? 0,
          varianteId: Number(l.varianteId),
          nom: l.nomProduit || foundProduit?.nom || 'Article',
          taille: foundVariante?.taille,
          couleur: foundVariante?.couleur,
          prix: Number.isFinite(prix) ? prix : prixAuto,
          prixOriginal,
          prixPersonnalise: Number.isFinite(prix) && Math.abs(prix - prixAuto) > 0.01,
          coutAchat: Number(l.coutUnitaire) || foundVariante?.coutAchat,
          quantite: Math.max(1, Math.floor(Number(l.quantite) || 1)),
          stockDisponible: stock,
        });
      });
      if (mappedCart.length === 0) return;

      const clientId = draft.clientId ? Number(draft.clientId) : null;
      const foundClient =
        (clientId ? clients.find((c) => Number(c.id) === clientId) : undefined) ||
        clients.find(
          (c) =>
            (draft.telephoneClient && c.telephone === draft.telephoneClient) ||
            (draft.nomClient && c.nom === draft.nomClient)
        );
      const clientToSelect: Client | null =
        foundClient ||
        (clientId
          ? ({
              id: clientId,
              nom: draft.nomClient || 'Client',
              telephone: draft.telephoneClient || '',
              adresse: '',
              email: '',
              soldeDette: 0,
            } as Client)
          : null);
      const nom = draft.nomClient || foundClient?.nom || '';
      const tel = draft.telephoneClient || foundClient?.telephone || '';
      const remiseDraft = String(Math.round(Number(draft.remise) || 0));

      if (isAdmin && draftPdvId && draftPdvId !== targetPointVenteId) {
        try {
          const draftKey = `sidibe_pos_cart_${user?.id || 'invite'}_${draftPdvId}`;
          window.localStorage.setItem(
            draftKey,
            JSON.stringify({
              cart: mappedCart,
              clientNom: nom,
              clientTelephone: tel,
              clientAdresse: (foundClient as any)?.adresse || '',
              clientEmail: (foundClient as any)?.email || '',
              remise: remiseDraft,
            })
          );
        } catch {
          // ignore
        }
        setActivePointVente(draftPdvId, draft.pointVenteNom);
      }

      setCart(mappedCart);
      setSelectedClient(clientToSelect);
      setClientNom(nom);
      setClientTelephone(tel);
      setClientAdresse((foundClient as any)?.adresse || '');
      setClientEmail((foundClient as any)?.email || '');
      setClientSearch(nom);
      setRemise(remiseDraft);
      if (draft.modePaiement && draft.modePaiement !== 'BROUILLON') {
        setModePaiement(draft.modePaiement);
      }
      loadedDraftRef.current = draft.reference || null;
    } catch (err) {
      console.error('Erreur reprise brouillon dans le panier:', err);
    }
  }, [loading, produits, clients, targetPointVenteId, isAdmin, user?.id, setActivePointVente]);

  // Filtered Products (stricte séparation par boutique pour la vente)
  const filteredProducts = produits.filter((p) => {
    const term = searchTerm.trim().toLowerCase();
    const termClean = term.replace(/\s+/g, '');
    const termNum = parseFloat(termClean);

    const matchSearch =
      !term ||
      p.nom.toLowerCase().includes(term) ||
      // Recherche directe par prix dans la caisse POS (ex: "50000" ou "50 000")
      p.variantes.some((v) => {
        const prixVente = prixVenteBoutique(v.prix);
        const pStr = String(prixVente);
        const pRound = String(Math.round(prixVente));
        return (
          pStr.includes(termClean) ||
          pRound.includes(termClean) ||
          (!isNaN(termNum) && prixVente === termNum)
        );
      });

    // Si une boutique spécifique est connectée, afficher UNIQUEMENT les produits disponibles dans cette boutique
    if (targetPointVenteId) {
      const bStats = ((p.statsParBoutique as any)?.[targetPointVenteId] ?? (p.statsParBoutique as any)?.[String(targetPointVenteId)]);
      const stockBoutique = bStats
        ? bStats.stock
        : p.variantes.reduce((sum, v) => {
          const sp = v.stocksParPoint?.find((s) => Number(s.pointDeVenteId) === Number(targetPointVenteId));
          return sum + (sp?.quantite ?? 0);
        }, 0);
      if (stockBoutique <= 0) return false;
    }

    return matchSearch;
  });

  // Filtered Clients for dropdown
  const filteredClients = clients.filter((c) =>
    c.nom.toLowerCase().includes(clientSearch.toLowerCase()) ||
    (c.telephone && c.telephone.includes(clientSearch))
  );

  // Cart Calculations
  const subtotal = Math.round(cart.reduce((sum, item) => sum + item.prix * item.quantite, 0));
  const remiseMontant = Math.min(Math.max(0, Math.round(parseFloat(remise) || 0)), subtotal);
  const totalNet = Math.max(0, subtotal - remiseMontant);
  const totalItems = cart.reduce((sum, item) => sum + item.quantite, 0);
  const montantPayeNumerique = parseFloat(montantRecu) || 0;
  const monnaieARendre = Math.max(0, montantPayeNumerique - totalNet);
  const resteDu = Math.max(0, totalNet - montantPayeNumerique);

  // Articles du panier dont le stock de la boutique est à 0 (donnée connue au
  // moment de l'ajout / de la reprise du brouillon). Le serveur reste la
  // référence et peut aussi forcer le brouillon si le stock a changé.
  const produitsRupturePanier = Array.from(
    new Set(
      cart
        .filter((item) => Number.isFinite(Number(item.stockDisponible)) && Number(item.stockDisponible) <= 0)
        .map((item) => item.nom)
    )
  );
  const rupturePanier = produitsRupturePanier.length > 0;

  // Add item to cart
  const addToCart = (produit: Produit, variante?: Variante) => {
    const selectedVar = variante || produit.variantes[0];
    if (!selectedVar) return;

    // Détermination du stock réel disponible pour cette boutique
    const sp = targetPointVenteId ? selectedVar.stocksParPoint?.find((s) => Number(s.pointDeVenteId) === Number(targetPointVenteId)) : null;
    const stockReel = targetPointVenteId
      ? (sp ? sp.quantite : ((produit.statsParBoutique?.[targetPointVenteId] ?? (produit.statsParBoutique as any)?.[String(targetPointVenteId)] ?? (produit.statsParBoutique as any)?.[Number(targetPointVenteId)])?.stock ?? 0))
      : selectedVar.quantiteStock;

    setCart((prev) => {
      const alreadyInCart = prev.find((item) => item.varianteId === selectedVar.id);
      if (alreadyInCart) {
        return prev.map((item) =>
          item.varianteId === selectedVar.id
            ? { ...item, quantite: item.quantite + 1 }
            : item
        );
      }
      return [
        ...prev,
        {
          produitId: produit.id,
          varianteId: selectedVar.id,
          nom: produit.nom,
          taille: selectedVar.taille,
          couleur: selectedVar.couleur,
          prix: prixVenteBoutique(selectedVar.prix),
          prixOriginal: selectedVar.prix,
          prixPersonnalise: false,
          coutAchat: selectedVar.coutAchat,
          quantite: 1,
          stockDisponible: stockReel,
        },
      ];
    });
  };

  // Update item quantity
  const updateQuantity = (varianteId: number, delta: number) => {
    const item = cart.find((c) => c.varianteId === varianteId);
    if (!item) return;
    setCart((prev) =>
      prev
        .map((cartItem) => {
          if (cartItem.varianteId === varianteId) {
            const newQty = cartItem.quantite + delta;
            return newQty > 0 ? { ...cartItem, quantite: newQty } : cartItem;
          }
          return cartItem;
        })
        .filter((cartItem) => cartItem.quantite > 0)
    );
  };

  const setQuantity = (varianteId: number, value: string) => {
    const raw = value.replace(/[^\d]/g, '');
    setCart((prev) =>
      prev.map((item) => {
        if (item.varianteId !== varianteId) return item;
        if (raw === '') return { ...item, quantite: 0 as unknown as number };
        const n = Math.floor(Number(raw));
        if (!Number.isFinite(n)) return item;
        // La vente peut dépasser le stock : on laisse la quantité saisie,
        // un brouillon sera créé puis validé par le vendeur/admin.
        return { ...item, quantite: n };
      })
    );
  };

  const normalizeQuantity = (varianteId: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.varianteId === varianteId
            ? { ...item, quantite: Math.max(1, Math.floor(Number(item.quantite) || 0)) }
            : item
        )
        .filter((item) => item.quantite > 0)
    );
  };

  // Remove item from cart
  const removeFromCart = (varianteId: number) => {
    setCart((prev) => prev.filter((item) => item.varianteId !== varianteId));
  };

  // Activer/désactiver le prix de vente personnalisé (le prix initial est ignoré quand activé)
  const togglePrixPersonnalise = (varianteId: number, enabled: boolean) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.varianteId !== varianteId) return item;
        const prixAuto = prixVenteBoutique(item.prixOriginal);
        if (enabled) {
          return { ...item, prixPersonnalise: true, prix: prixAuto };
        }
        return { ...item, prixPersonnalise: false, prix: prixAuto };
      })
    );
  };

  const updatePrixPersonnalise = (varianteId: number, value: string) => {
    const raw = value.replace(/[^\d]/g, '');
    const montant = raw === '' ? 0 : Math.max(0, Math.round(parseFloat(raw) || 0));
    setCart((prev) =>
      prev.map((item) =>
        item.varianteId === varianteId
          ? { ...item, prixPersonnalise: true, prix: montant }
          : item
      )
    );
  };

  // Clear cart
  const clearCart = () => {
    try {
      window.localStorage.removeItem(cartStorageKey);
    } catch {
      // ignore
    }
    if (user?.id) {
      fetch('/api/pos/brouillon', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendeurId: user.id,
          pointVenteId: targetPointVenteId,
          draftReference: loadedDraftRef.current || undefined,
        }),
      }).catch(() => {});
    }
    loadedDraftRef.current = null;
    setCart([]);
    setSelectedClient(null);
    setClientSearch('');
    setClientNom('');
    setClientTelephone('');
    setClientAdresse('');
    setClientEmail('');
    setOrangeMoneyRef('');
    setRemise('0');
    setMontantRecu('');
  };

  // Sélection d'un client dans la liste
  const handleSelectClient = (c: Client) => {
    setSelectedClient(c);
    setClientNom(c.nom);
    setClientTelephone(c.telephone || '');
    setClientAdresse(c.adresse || '');
    setClientEmail(c.email || '');
    setClientSearch(c.nom);
    setShowClientDropdown(false);
  };

  // Open Checkout
  const handleOpenCheckout = () => {
    if (cart.length === 0) {
      showWarning('Le panier est vide. Ajoutez au moins un article.');
      return;
    }
    if (!clientNom && clientSearch) {
      setClientNom(clientSearch.trim());
    }
    setMontantRecu(String(totalNet));
    setModePaiement('ESPECES');
    setPendingRemiseId(null);
    setPendingRemiseReference(null);
    setAttenteRemise(false);
    setIsCheckoutModalOpen(true);
  };

  // Surveille la décision de l'admin pendant que le modal reste ouvert
  useEffect(() => {
    if (!isCheckoutModalOpen || !pendingRemiseId) return;
    let actif = true;
    const verifier = async () => {
      try {
        const res = await fetch('/api/remises');
        const json = await res.json();
        const vente = (json.ventes || []).find((v: { id: number }) => v.id === pendingRemiseId);
        if (!actif) return;
        if (!vente) {
          let annulee = false;
          try {
            const check = await fetch(
              `/api/ventes?q=${encodeURIComponent(pendingRemiseReference || '')}`
            );
            const checkJson = await check.json();
            const retrouvee = (checkJson.ventes || []).find(
              (v: { id: number }) => v.id === pendingRemiseId
            );
            annulee = retrouvee?.statutPaiement === 'ANNULEE';
          } catch {
            // on considère que la remise a été validée
          }
          setAttenteRemise(false);
          setPendingRemiseId(null);
          setPendingRemiseReference(null);
          setIsCheckoutModalOpen(false);
          clearCart();
          setModePaiement('ESPECES');
          if (annulee) {
            showError('L\'administrateur a annulé cette vente.', 'Vente annulée');
          } else {
            showSuccess('Remise validée par l\'administrateur. Vente enregistrée.', 'Vente validée');
          }
          return;
        }
        if (vente.statutPaiement === 'REMISE_A_CORRIGER' && attenteRemise) {
          setAttenteRemise(false);
          showWarning('L\'administrateur a renvoyé la remise. Modifiez-la puis validez à nouveau.', 'Remise à corriger');
        }
      } catch {
        // on réessaiera au prochain intervalle
      }
    };
    verifier();
    const interval = setInterval(verifier, 3000);
    return () => {
      actif = false;
      clearInterval(interval);
    };
  }, [isCheckoutModalOpen, pendingRemiseId, pendingRemiseReference, attenteRemise]);

  // Submit Checkout
  const handleValidateSale = async () => {
    if (cart.length === 0) return;

    // La vente avait été renvoyée par l'admin : on soumet la nouvelle remise
    // sur la même vente, sans recréer de facture.
    if (pendingRemiseId && !attenteRemise) {
      try {
        setCheckoutLoading(true);
        const res = await fetch('/api/remises', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: pendingRemiseId,
            action: 'CORRIGER',
            remise: remiseMontant,
          }),
        });
        const json = await res.json();
        if (json.success) {
          setAttenteRemise(true);
          showSuccess('Nouvelle remise envoyée à l\'administrateur.', 'Remise transmise');
        } else {
          showError(json.error || 'Envoi de la remise impossible.', 'Erreur remise');
        }
      } catch {
        showError('Erreur réseau lors de l\'envoi de la remise.', 'Erreur réseau');
      } finally {
        setCheckoutLoading(false);
      }
      return;
    }

    const nomFinal = clientNom.trim() || selectedClient?.nom || clientSearch.trim();
    const telFinal = clientTelephone.trim() || selectedClient?.telephone || '';
    const adrFinal = clientAdresse.trim() || selectedClient?.adresse || '';
    const emailFinal = clientEmail.trim() || selectedClient?.email || '';

    if (!nomFinal) {
      showWarning('Veuillez renseigner le nom du client.');
      return;
    }
    if (!telFinal) {
      showWarning('Veuillez renseigner le num?ro de t?l?phone du client.');
      return;
    }
    if (!targetPointVenteId && !estBrouillon) {
      showWarning('Sélectionnez la boutique de vente avant de valider.');
      return;
    }

    const lignePrixInvalide = cart.find((item) => item.prixPersonnalise && (!Number.isFinite(item.prix) || item.prix <= 0));
    if (lignePrixInvalide) {
      showWarning(`Saisissez un nouveau prix de vente valide pour "${lignePrixInvalide.nom}".`);
      return;
    }

    const ligneSousPrixFixe = cart.find(
      (item) => item.prixPersonnalise && item.prix < prixVenteBoutique(item.prixOriginal) - 1
    );
    if (ligneSousPrixFixe) {
      const plancherAutorise = prixVenteBoutique(ligneSousPrixFixe.prixOriginal);
      showWarning(`Le nouveau prix de "${ligneSousPrixFixe.nom}" ne peut pas être inférieur au prix autorisé pour cette boutique (${formatCurrency(plancherAutorise)}).`);
      return;
    }

    const payload = {
      cartItems: cart,
      clientId: selectedClient?.id,
      nomClient: nomFinal,
      telephoneClient: telFinal,
      adresseClient: adrFinal,
      emailClient: emailFinal,
      modePaiement: modePaiement === 'ORANGE_MONEY' && orangeMoneyRef ? `ORANGE_MONEY (R?f: ${orangeMoneyRef})` : modePaiement,
      montantPaye: modePaiement === 'CREDIT' ? 0 : montantPayeNumerique,
      remise: remiseMontant,
      brouillon: estBrouillon,
      pointVenteId: targetPointVenteId,
      vendeurId: user?.id,
      notes: orangeMoneyRef ? `R?f Orange Money: ${orangeMoneyRef}` : undefined,
    };

    const makeLocalReceipt = (offlineId: string) => {
      const bVille = user?.boutiqueVille || user?.ville || 'Guin?e';
      const bNom = activePointVenteNom || user?.pointVenteNom || 'ETSGFC Boutique';
      const bAdresse = user?.boutiqueAdresse || '';
      const bTel = user?.boutiqueTelephone || '+224 622 30 87 39';
      const ref = `VTE-OFF-${offlineId.slice(-8).toUpperCase()}`;
      return {
        reference: ref,
        numeroFacture: `FAC-${offlineId.slice(-8).toUpperCase()}`,
        sousTotal: subtotal,
        remise: remiseMontant,
        total: totalNet,
        montantPaye: modePaiement === 'CREDIT' ? 0 : montantPayeNumerique,
        montantRestant: modePaiement === 'CREDIT' ? totalNet : Math.max(0, totalNet - montantPayeNumerique),
        modePaiement: payload.modePaiement,
        nomClient: nomFinal,
        telephoneClient: telFinal,
        adresseClient: adrFinal,
        emailClient: emailFinal,
        dateVente: new Date().toISOString(),
        boutiqueNom: bNom,
        boutiqueVille: bVille,
        boutiqueAdresse: bAdresse,
        boutiqueTelephone: bTel,
        lignes: cart.map((c) => ({
          nomProduit: c.nom,
          varianteInfo: `${c.taille || ''} ${c.couleur || ''}`.trim(),
          quantite: c.quantite,
          prixUnitaire: c.prix,
          totalLigne: c.prix * c.quantite,
        })),
        pendingSync: true,
      };
    };

    const queueOfflineSale = () => {
      const offlineId = makeOfflineId();
      const receipt = makeLocalReceipt(offlineId);
      enqueuePendingSale({ offlineId, createdAt: new Date().toISOString(), payload, receipt });
      refreshPendingSalesCount();
      setCompletedSale(receipt);
      setIsCheckoutModalOpen(false);
      setIsReceiptModalOpen(true);
      clearCart();
      setModePaiement('ESPECES');
      showWarning('Connexion faible/absente : vente enregistr?e hors ligne. Elle sera synchronis?e automatiquement.', 'Vente en attente de synchro');
    };

    try {
      setCheckoutLoading(true);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        queueOfflineSale();
        return;
      }

      const res = await fetch('/api/pos/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let json: any = {};
      try {
        json = await res.json();
      } catch (parseError) {
        console.error('Erreur lecture r?ponse JSON checkout:', parseError);
        showError("Le serveur n'a pas renvoy? de r?ponse valide.", 'Erreur serveur');
        return;
      }
      if (json.success) {
        if (json.attenteRemise || json.vente?.statutPaiement === 'EN_ATTENTE_REMISE') {
          setPendingRemiseId(json.vente?.id || null);
          setPendingRemiseReference(json.vente?.reference || null);
          setAttenteRemise(true);
          showSuccess(
            'Facture envoyée pour validation de la remise. Cette fenêtre reste ouverte.',
            'Remise en attente'
          );
          return;
        }
        const pdvSale = json.vente?.pointVente || json.pointDeVente;
        const bVille = pdvSale?.ville || user?.boutiqueVille || user?.ville || 'Guin?e';
        const bNom = pdvSale?.nom || activePointVenteNom || user?.pointVenteNom || 'ETSGFC Boutique';
        const bAdresse = pdvSale?.adresse || user?.boutiqueAdresse || '';
        const bTel = pdvSale?.telephone || user?.boutiqueTelephone || '+224 622 30 87 39';

        setCompletedSale({
          reference: json.vente.reference,
          numeroFacture: json.facture?.numeroFacture || `FAC-${String(json.vente.reference || '').replace(/^VTE-/, '')}`,
          sousTotal: json.vente.sousTotal ?? subtotal,
          remise: json.vente.remise ?? remiseMontant,
          total: json.vente.total,
          montantPaye: json.vente.montantPaye,
          montantRestant: json.vente.montantRestant,
          modePaiement: json.vente.modePaiement || modePaiement,
          nomClient: nomFinal,
          telephoneClient: telFinal,
          adresseClient: adrFinal,
          emailClient: emailFinal,
          dateVente: json.vente.dateVente || new Date().toISOString(),
          boutiqueNom: bNom,
          boutiqueVille: bVille,
          boutiqueAdresse: bAdresse,
          boutiqueTelephone: bTel,
          lignes: cart.map((c) => ({
            nomProduit: c.nom,
            varianteInfo: `${c.taille || ''} ${c.couleur || ''}`.trim(),
            quantite: c.quantite,
            prixUnitaire: c.prix,
            totalLigne: c.prix * c.quantite,
          })),
        });

        setIsCheckoutModalOpen(false);
        setIsReceiptModalOpen(true);
        clearCart();
        setModePaiement('ESPECES');
        const ruptureForcee =
          json.brouillonRupture === true ||
          (json.vente?.statutPaiement === 'BROUILLON' && !estBrouillon);
        if (ruptureForcee) {
          showWarning(
            (Array.isArray(json.produitsRupture) && json.produitsRupture.length
              ? `Produit(s) en rupture de stock (0) : ${json.produitsRupture.join(', ')}. `
              : '') + (json.message || 'Facture enregistrée en brouillon.'),
            'Facture en brouillon — rupture de stock'
          );
        } else {
          showSuccess(
            json.deduped ? 'Vente déjà synchronisée.' : estBrouillon ? 'Facture enregistrée en brouillon.' : 'La vente a été enregistrée.',
            estBrouillon ? 'Brouillon' : 'Vente validée'
          );
        }
      } else {
        showError(json.error || 'Erreur lors de la vente', 'Erreur vente');
      }
    } catch (err) {
      console.error(err);
      // Erreur r?seau / connexion faible : on met la vente en file d'attente locale
      queueOfflineSale();
    } finally {
      setCheckoutLoading(false);
    }
  };

  const buildCompletedInvoice = (): InvoiceData | null => {
    if (!completedSale) return null;
    return {
      numeroFacture: completedSale.numeroFacture || `FAC-${completedSale.reference.replace(/^VTE-/, '')}`,
      referenceVente: completedSale.reference,
      dateFacture: completedSale.dateVente,
      boutique: {
        nom: completedSale.boutiqueNom,
        ville: completedSale.boutiqueVille,
        adresse: completedSale.boutiqueAdresse,
        telephone: completedSale.boutiqueTelephone,
      },
      client: {
        nom: completedSale.nomClient,
        telephone: completedSale.telephoneClient,
        adresse: completedSale.adresseClient,
        email: completedSale.emailClient,
        ville: completedSale.boutiqueVille || 'Guinée',
      },
      lignes: completedSale.lignes.map((l) => ({
        designation: l.nomProduit,
        varianteInfo: l.varianteInfo,
        quantite: l.quantite,
        prixUnitaire: l.prixUnitaire,
        totalLigne: l.totalLigne,
      })),
      sousTotal: completedSale.sousTotal,
      remise: completedSale.remise,
      total: completedSale.total,
      montantPaye: completedSale.montantPaye,
      montantRestant: completedSale.montantRestant,
      modePaiement: completedSale.modePaiement,
    };
  };

  return (
    <div className="space-y-6">
      {/* Top Title & Quick Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-3">
            <span className="p-2 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <ShoppingCart className="w-6 h-6" />
            </span>
            Caisse & Point de Vente (POS)
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            Recherche instantanée des articles, panier direct, modes de réglement et impression de ticket/facture.
          </p>
        </div>

        {(isAdmin || isGerant) && (
          <div className="min-w-[260px]">
            {/*<label className="text-xs font-bold text-amber-400 uppercase tracking-wider block mb-1">Boutique de vente</label>*/}
            <select
              value={targetPointVenteId ?? ''}
              onChange={(e) => {
                const val = e.target.value ? Number(e.target.value) : null;
                const pdv = pointsDeVente.find((p) => p.id === val);
                setActivePointVente(val, pdv ? `${pdv.nom}${pdv.ville ? ` (${pdv.ville})` : ''}` : undefined);
              }}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400 text-yellow-600"
            >
              <option value="">SELECTIONNER UNE BOUTIQUE...</option>
              {pointsDeVente.map((pdv) => (
                <option key={pdv.id} value={pdv.id}>
                  {pdv.nom}{pdv.ville ? ` (${pdv.ville})` : ''}
                </option>
              ))}
            </select>
            {!targetPointVenteId && (
              <p className="text-[11px] text-amber-300 mt-1">Sélectionnez la boutique où la vente sera enregistrée.</p>
            )}
          </div>
        )}
      </div>

      {/* Statut connexion / synchronisation */}
      <div className={`rounded-2xl border px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${!isOnline ? 'bg-amber-500/10 border-amber-500/30 text-amber-200' : pendingSalesCount > 0 ? 'bg-sky-500/10 border-sky-500/30 text-sky-200' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'}`}>
        <div className="flex items-center gap-2">
          <span className={`inline-block w-2.5 h-2.5 rounded-full ${!isOnline ? 'bg-amber-400' : 'bg-emerald-400'}`} />
          <span className="font-semibold">
            {!isOnline ? 'Mode hors ligne / connexion faible' : 'Connecté'}
          </span>
          <span className="text-xs opacity-80">
            {pendingSalesCount > 0
              ? `${pendingSalesCount} vente(s) en attente de synchronisation`
              : 'Aucune vente en attente'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isSyncingSales && <span className="text-xs opacity-80">Synchronisation...</span>}
          {pendingSalesCount > 0 && isOnline && !isSyncingSales && (
            <button
              type="button"
              onClick={() => runSalesSync(false)}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold"
            >
              Synchroniser maintenant
            </button>
          )}
        </div>
      </div>

      {/* POS Grid: Catalog Left (7 cols) + Cart Right (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT: Product Catalog */}
        <div className="lg:col-span-7 xl:col-span-6 space-y-4">
          {/* Search bar & Category filters */}
          <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-3">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Scanner ou rechercher un produit (nom, prix)..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-amber-400"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

          </div>

          {/* Product cards grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 max-h-[680px] overflow-y-auto pr-1">
            {loading ? (
              <div className="col-span-full text-center py-16 text-slate-500">
                Chargement du catalogue ({produits.length} articles)...
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="col-span-full text-center py-16 text-slate-500">
                Aucun produit trouvé pour cette recherche.
              </div>
            ) : (
              filteredProducts.map((p) => {
                const mainVar = p.variantes[0];
                const sp = targetPointVenteId ? mainVar?.stocksParPoint?.find((s) => Number(s.pointDeVenteId) === Number(targetPointVenteId)) : null;
                const stock = targetPointVenteId
                  ? (sp ? sp.quantite : (((p.statsParBoutique as any)?.[targetPointVenteId] ?? (p.statsParBoutique as any)?.[String(targetPointVenteId)])?.stock ?? 0))
                  : (mainVar ? mainVar.quantiteStock : 0);
                const prix = mainVar ? prixVenteBoutique(mainVar.prix) : 0;

                return (
                  <motion.div
                    key={p.id}
                    whileHover={{ y: -3 }}
                    className="glass-card p-4 rounded-2xl flex flex-col justify-between group relative overflow-hidden"
                  >
                    {/* Image du produit */}
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt={p.nom}
                        className="w-full h-28 object-cover rounded-xl mb-3 border border-slate-700/50"
                      />
                    ) : (
                      <div className="w-full h-28 rounded-xl mb-3 bg-slate-800/60 border border-slate-700/50 flex items-center justify-center">
                        <Package className="w-10 h-10 text-slate-600 opacity-50" />
                      </div>
                    )}

                    <div>
                      <div className="flex items-start justify-end gap-2">
                        <span
                          className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${stock > 5
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : stock > 0
                              ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                              : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                            }`}
                        >
                          {stock > 0 ? `${stock} en stock` : 'Rupture'}
                        </span>
                      </div>

                      <h3 className="text-base sm:text-lg font-black text-white mt-2 leading-snug line-clamp-2 group-hover:text-amber-300 transition-colors">
                        {p.nom}
                      </h3>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between">
                      <span className="text-base font-extrabold text-amber-400">
                        {formatCurrency(prix)}
                      </span>
                      <button
                        type="button"
                        aria-label={`Ajouter ${p.nom} au panier`}
                        onClick={() => addToCart(p)}
                        className="p-2 rounded-xl bg-amber-500/20 text-amber-400 hover:bg-amber-500 hover:text-slate-950 transition-all font-bold"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </motion.div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT: Active Cart & Checkout Panel */}
        <div className="lg:col-span-5 xl:col-span-6 flex flex-col glass-panel rounded-3xl p-5 border border-amber-500/20 shadow-2xl relative">
          {/* Cart Header */}
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-amber-400" />
              <h2 className="font-bold text-white text-base">Panier de Vente</h2>
              <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-xs font-bold">
                {totalItems}
              </span>
            </div>
            {cart.length > 0 && (
              <button
                onClick={clearCart}
                className="text-[20px] text-slate-400 hover:text-rose-400 transition-colors flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Vider
              </button>
            )}
          </div>

          {/* Customer Selector */}
          <div className="py-3 border-b border-slate-800 relative">
            <label className="text-xl font-medium text-slate-400 mb-1 block flex items-center justify-between">
              <span>Client associé :</span>
              {selectedClient && (
                <button
                  onClick={() => {
                    setSelectedClient(null);
                    setClientSearch('');
                    setClientNom('');
                    setClientTelephone('');
                    setClientAdresse('');
                    setClientEmail('');
                  }}
                  className="text-[20px] text-rose-400 hover:underline"
                >
                  Détacher
                </button>
              )}
            </label>

            <div className="relative">
              <input
                type="text"
                placeholder="Sélectionner ou saisir un client..."
                value={selectedClient ? selectedClient.nom : clientSearch}
                onFocus={() => setShowClientDropdown(true)}
                onChange={(e) => {
                  setSelectedClient(null);
                  setClientSearch(e.target.value);
                  setClientNom('');
                  setClientTelephone('');
                  setClientAdresse('');
                  setClientEmail('');
                  setShowClientDropdown(true);
                }}
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
              />
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-amber-400" />
            </div>

            {/* Dropdown list of clients */}
            {showClientDropdown && !selectedClient && filteredClients.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 z-30 max-h-48 overflow-y-auto rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-1">
                {filteredClients.slice(0, 15).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => handleSelectClient(c)}
                    className="w-full text-left p-2 rounded-lg hover:bg-slate-800 text-xs text-slate-200 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-semibold text-white">{c.nom}</p>
                      <p className="text-[20px] text-slate-400">{c.telephone || 'Sans numéro'}</p>
                    </div>
                    {c.soldeDette > 0 && (
                      <span className="text-[20px] text-rose-400 font-bold bg-rose-500/10 px-1.5 py-0.5 rounded">
                        Dette: {formatCurrency(c.soldeDette)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Cart Item List */}
          <div className="flex-1 my-3 space-y-2.5 overflow-y-auto max-h-[360px] pr-1">
            {cart.length === 0 ? (
              <div className="text-center py-16 text-slate-500 text-xs">
                <Package className="w-10 h-10 mx-auto text-slate-600 mb-2 opacity-60" />
                Le panier est vide.<br />Cliquez sur le bouton + d&apos;un article pour l&apos;ajouter.
              </div>
            ) : (
              cart.map((item) => (
                <div
                  key={item.varianteId}
                  className="p-3 rounded-2xl bg-slate-900/80 border border-slate-800/90 text-xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-xl text-white truncate">{item.nom}</p>
                      <p className="text-[20px] text-slate-400">
                        {formatCurrency(item.prix)} x {item.quantite}
                        {item.prixPersonnalise && (
                          <span className="ml-1 text-amber-400">(prix modifié)</span>
                        )}
                      </p>
                      {item.prixPersonnalise && (
                        <p className="text-[20px] text-slate-500 line-through">
                          Prix initial: {formatCurrency(item.prixOriginal)}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => updateQuantity(item.varianteId, -1)}
                        className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={item.quantite === 0 ? '' : item.quantite}
                        onChange={(e) => setQuantity(item.varianteId, e.target.value)}
                        onBlur={() => normalizeQuantity(item.varianteId)}
                        className="w-12 px-1 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white font-bold text-center text-xs focus:outline-none focus:border-amber-400"
                      />
                      <button
                        onClick={() => updateQuantity(item.varianteId, 1)}
                        className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => removeFromCart(item.varianteId)}
                        className="p-1 rounded-lg text-slate-500 hover:text-rose-400 transition-colors ml-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 pt-2 border-t border-slate-800/80">
                    <label className="flex items-center gap-2 text-[20px] text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={item.prixPersonnalise}
                        onChange={(e) => togglePrixPersonnalise(item.varianteId, e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-amber-500/40"
                      />
                      Nouveau prix de vente
                    </label>
                    {item.prixPersonnalise && (
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={item.prix === 0 ? '' : item.prix}
                          onChange={(e) => updatePrixPersonnalise(item.varianteId, e.target.value)}
                          className={`w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border text-white text-xs focus:outline-none ${item.prix < prixVenteBoutique(item.prixOriginal) ? 'border-rose-500 focus:border-rose-400' : 'border-amber-500/40 focus:border-amber-400'}`}
                          placeholder={`Minimum : ${formatCurrency(prixVenteBoutique(item.prixOriginal))}`}
                        />
                        <span className="text-[20px] text-slate-500 whitespace-nowrap">GNF</span>
                      </div>
                    )}
                    {item.prixPersonnalise && item.prix < prixVenteBoutique(item.prixOriginal) && (
                      <p className="mt-1 text-[20px] text-rose-400 font-semibold">
                        Prix inférieur au prix autorisé ({formatCurrency(prixVenteBoutique(item.prixOriginal))})
                      </p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Cart Total & Checkout Trigger */}
          <div className="pt-4 border-t border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-200">Sous-total :</span>
              <span className="font-semibold text-slate-200">{formatCurrency(subtotal)}</span>
            </div>
            {remiseMontant > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-emerald-400">Remise accordée :</span>
                <span className="font-semibold text-emerald-300">-{formatCurrency(remiseMontant)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-lg font-black">
              <span className="text-white">TOTAL À PAYER :</span>
              <span className="text-amber-400">{formatCurrency(totalNet)}</span>
            </div>

            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              disabled={cart.length === 0}
              onClick={handleOpenCheckout}
              className={`w-full py-3.5 rounded-2xl font-black text-sm flex items-center justify-center gap-2 shadow-xl transition-all ${cart.length > 0
                ? 'btn-gold'
                : 'bg-slate-800 text-slate-600 cursor-not-allowed border border-slate-700'
                }`}
            >
              <span>Valider le Règlement</span>
              <ArrowRight className="w-4 h-4" />
            </motion.button>
          </div>
        </div>
      </div>

      {/* MODAL 1: CHECKOUT / PAIEMENT */}
      <AnimatedModal
        isOpen={isCheckoutModalOpen}
        onClose={() => setIsCheckoutModalOpen(false)}
        title="Validation & Règlement de la Vente"
        subtitle={`Net à payer : ${formatCurrency(totalNet)}`}
      >
        <div className="space-y-5">
          {/* Section Informations Client (Obligatoires) */}
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-2">
                <User className="w-4 h-4" />
                Informations du Client (Obligatoires)
              </span>
              {selectedClient && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20">
                  Client sélectionné : {selectedClient.nom}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                  Nom & Prénom du Client <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Ex: Mamadou Diallo"
                  value={clientNom}
                  onChange={(e) => setClientNom(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-white text-xs focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                  Numéro de Téléphone <span className="text-rose-400">*</span>
                </label>
                <input
                  type="tel"
                  placeholder="Ex: 622 XX XX XX"
                  value={clientTelephone}
                  onChange={(e) => setClientTelephone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-white text-xs focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                  Adresse / Ville / Quartier <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Ex: Kankan Centre, Rue Commerciale"
                  value={clientAdresse}
                  onChange={(e) => setClientAdresse(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-white text-xs focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                  Email du Client <span className="text-slate-500 font-normal">(Facultatif)</span>
                </label>
                <input
                  type="email"
                  placeholder="Ex: client@gmail.com"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-700 text-white text-xs focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>
          </div>

          {/* Remise */}
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Remise accordée (GNF)
              </label>
              <span className="text-[11px] text-slate-400">Optionnelle</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1">
                <input
                  type="number"
                  min={0}
                  max={subtotal}
                  step={1}
                  value={remise}
                  onChange={(e) => {
                    const valeur = e.target.value;
                    if (valeur === '') {
                      setRemise('');
                      return;
                    }
                    const montant = Math.min(Math.max(0, Math.round(Number(valeur) || 0)), subtotal);
                    setRemise(String(montant));
                    if (modePaiement !== 'CREDIT') {
                      setMontantRecu(String(Math.max(0, subtotal - montant)));
                    }
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-800/90 border border-slate-700 text-white font-bold text-sm focus:outline-none focus:border-amber-400"
                  placeholder="0"
                />
              </div>
              <div className="sm:col-span-2 grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-xl bg-slate-800/70 border border-slate-700 px-3 py-2">
                  <p className="text-slate-400">Sous-total</p>
                  <p className="font-bold text-slate-200">{formatCurrency(subtotal)}</p>
                </div>
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-2">
                  <p className="text-emerald-400">Remise</p>
                  <p className="font-bold text-emerald-300">-{formatCurrency(remiseMontant)}</p>
                </div>
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-3 py-2">
                  <p className="text-amber-400">Net à payer</p>
                  <p className="font-bold text-amber-300">{formatCurrency(totalNet)}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Payment Method Selector */}
          <div>
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider block mb-2.5">
              Choisir le mode de paiement :
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                { id: 'ESPECES', label: 'ESPECE', icon: Banknote },
                { id: 'CREDIT', label: 'IMPAYE (Dette)', icon: Receipt },
                { id: 'VIREMENT', label: 'CAISSE PDG', icon: CreditCard },
                { id: 'DEPENSE', label: 'DEPENSE (- Caisse)', icon: TrendingDown },
                { id: 'BROUILLON', label: 'BROUILLON', icon: FileText },
              ].map((m) => {
                const Icon = m.icon;
                const isSelected = modePaiement === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => {
                      setModePaiement(m.id);
                      if (m.id === 'CREDIT' || m.id === 'BROUILLON') setMontantRecu('0');
                      else setMontantRecu(String(totalNet));
                    }}
                    className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-all ${isSelected
                      ? 'border-amber-400 bg-amber-500/15 text-amber-300 shadow-md shadow-amber-500/10'
                      : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:text-slate-200'
                      }`}
                  >
                    <Icon className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-xs font-bold leading-tight">{m.label}</span>
                  </button>
                );
              })}
            </div>
            {(modePaiement === 'VIREMENT' || modePaiement === 'DEPENSE') && (
              <p className="mt-2 text-[11px] text-emerald-300 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5" />
                {modePaiement === 'VIREMENT'
                  ? 'Le montant réglé sera versé directement sur le compte du PDG et apparaîtra dans Banque|Caisse.'
                  : 'Le montant réglé sera enregistré comme dépense dans la caisse de votre vendeur (Banque|Caisse).'}
              </p>
            )}

          </div>

          {/* Special Orange Money Banner with Merchant Code */}
          {modePaiement === 'ORANGE_MONEY' && (
            <div className="p-4 rounded-2xl bg-orange-500/10 border border-orange-500/30 text-orange-200 text-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold flex items-center gap-2 text-orange-300">
                  <Smartphone className="w-4 h-4 text-orange-400" />
                  Paiement Orange Money Guinée
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-orange-500/20 text-orange-400 font-mono font-bold text-xs">
                  Code Marchand : 622 30 87 39
                </span>
              </div>
              <p className="text-[11px] text-orange-300/80">
                Faites composer au client le <strong>*144*4*4#</strong> ou <strong>#144#</strong>, saisissez le montant de{' '}
                <strong className="text-white">{formatCurrency(totalNet)}</strong> et le numéro marchand{' '}
                <strong className="text-white font-mono">622 30 87 39</strong>.
              </p>
              <div>
                <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                  Référence de Transaction Orange Money (ID SMS / Réf) :
                </label>
                <input
                  type="text"
                  placeholder="Ex: MP241024.1234.A12345"
                  value={orangeMoneyRef}
                  onChange={(e) => setOrangeMoneyRef(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-orange-500/40 text-white font-mono text-xs focus:outline-none focus:border-orange-400"
                />
              </div>
            </div>
          )}

          {/* Amount inputs */}
          {modePaiement !== 'CREDIT' && (
            <div className="grid grid-cols-1 sm:grid-cols-1 gap-4">
              <div>
                <label className="text-xls font-semibold text-slate-300 block mb-1">
                  MONTANT TOTAL FACTURE :
                </label>
                <div className="relative">
                  <input
                    type="number"
                    value={montantRecu}
                    onChange={(e) => setMontantRecu(e.target.value)}
                    className="w-full pl-3 pr-12 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-bold text-base focus:outline-none focus:border-amber-400"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold">
                    GNF
                  </span>
                </div>
              </div>

              {/*masquer monnaie à rendre 
              <div>
                <label className="text-xls font-semibold text-slate-300 block mb-1">
                  Monnaie à rendre :
                </label>
                <div className="py-2.5 px-4 rounded-xl bg-slate-900/80 border border-slate-800 text-base font-black text-emerald-400">
                  {formatCurrency(monnaieARendre)}
                </div>
              </div>*/}
            </div>
          )}

          {/* Client Notice if Debt */}
          {(modePaiement === 'CREDIT' || resteDu > 0) && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
              <p className="font-bold">Vente à crédit ou commencer partiel :</p>
              <p className="mt-0.5">
                Le montant restant dû ({formatCurrency(modePaiement === 'CREDIT' ? totalNet : resteDu)}) sera automatiquement ajouté au solde de dette du client{' '}
                <span className="font-bold underline">{clientNom || selectedClient?.nom || clientSearch || 'Client sélectionné'}</span>.
              </p>
            </div>
          )}

          {attenteRemise && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
              Remise envoyée à l&apos;administrateur. Cette fenêtre reste ouverte : elle se fermera automatiquement dès qu&apos;il aura validé ou modifié la remise.
            </div>
          )}

          {/* Avertissement rupture de stock : la facture sera enregistrée en brouillon */}
          {rupturePanier && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-xs space-y-1.5">
              <p className="font-black text-rose-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                Rupture de stock détectée — facture en brouillon
              </p>
              <p>
                {produitsRupturePanier.slice(0, 5).join(', ')}
                {produitsRupturePanier.length > 5 ? ` (+${produitsRupturePanier.length - 5})` : ''}{' '}
                {produitsRupturePanier.length > 1 ? 'ont' : 'a'} un stock à <strong>0</strong> dans cette boutique.
                La vente sera enregistrée comme <strong>brouillon</strong> (aucun stock ni dette validé), puis
                validable après réapprovisionnement depuis <strong>Ventes / Factures</strong>.
              </p>
            </div>
          )}

          {/* Modal Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
            <button
              onClick={() => setIsCheckoutModalOpen(false)}
              className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold"
            >
              Annuler
            </button>
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              disabled={checkoutLoading || attenteRemise}
              onClick={handleValidateSale}
              className="btn-gold px-6 py-2.5 rounded-xl text-xs font-black shadow-lg flex items-center gap-2"
            >
              {attenteRemise ? (
                <span>En attente de l&apos;administrateur...</span>
              ) : checkoutLoading ? (
                <span>Validation en cours...</span>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" />
                  <span>
                    {estBrouillon
                      ? 'Enregistrer le brouillon'
                      : rupturePanier
                        ? 'ENREGISTRER EN BROUILLON (STOCK 0)'
                        : 'VALIDER LA FACTURE'}
                  </span>
                </>
              )}
            </motion.button>
          </div>
        </div>
      </AnimatedModal>

      {/* MODAL 2: RECEIPT / FACTURE IMPRIMABLE AVEC EXPORTS */}
      <AnimatedModal
        isOpen={isReceiptModalOpen}
        onClose={() => setIsReceiptModalOpen(false)}
        title="Facture / Reçu de Vente"
        subtitle={`Réf: ${completedSale?.reference || ''}`}
      >
        <div className="space-y-6">
          {/* Options de Partage Rapide (PDF, WhatsApp, Email) */}
          {completedSale && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-2.5">
              <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-400" />
                Actions Client & Facturation
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => {
                    const invoiceData = buildCompletedInvoice();
                    if (invoiceData) downloadInvoicePdf(invoiceData);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 hover:bg-amber-400 shadow-md cursor-pointer transition-colors"
                  title="Télécharger le fichier PDF de la facture"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Télécharger PDF</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const invoiceData = buildCompletedInvoice();
                    if (invoiceData) {
                      await sendInvoiceViaWhatsApp(invoiceData);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center gap-1.5 hover:bg-emerald-500 shadow-md cursor-pointer transition-colors"
                  title="Envoyer la facture en format PDF sur WhatsApp"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp (PDF)</span>
                </button>

                {completedSale.emailClient && (
                  <a
                    href={getEmailInvoiceUrl(buildCompletedInvoice()!)}
                    className="px-3.5 py-2 rounded-xl bg-sky-600 text-white font-bold text-xs flex items-center gap-1.5 hover:bg-sky-500 shadow-md"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Email</span>
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Printable Ticket Area */}
          <div id="printable-area" className="p-6 rounded-2xl bg-white text-slate-900 font-sans shadow-lg space-y-4">
            {/* Ticket Header avec Logo */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <img
                  src={settings.logoUrl || '/img/logo.jpg'}
                  alt={settings.companyName || 'Logo ETSGFC'}
                  className="w-12 h-12 rounded-xl object-cover border border-amber-500/30 shadow-sm"
                />
                <div className="text-left">
                  <h2 className="text-lg font-black tracking-wide text-slate-900 flex items-center gap-1.5">
                    {settings.companyName || 'ETSGFC'}
                  </h2>
                  <p className="text-xs font-bold text-slate-700">{completedSale?.boutiqueNom || 'Boutique'}</p>
                  <p className="text-[11px] text-slate-500">
                    {completedSale?.boutiqueAdresse ? `${completedSale.boutiqueAdresse} • ` : ''}
                    {completedSale?.boutiqueVille || 'Guinée'} • Tél : {completedSale?.boutiqueTelephone || '+224 622 30 87 39'}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className={`inline-block text-[10px] px-2.5 py-0.5 rounded font-extrabold uppercase ${(completedSale?.montantRestant || 0) <= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}>
                  {(completedSale?.montantRestant || 0) <= 0 ? 'PAYÉE' : 'CRÉDIT / AVOIR'}
                </span>
                <p className="text-xs font-bold text-slate-900 mt-1">
                  {completedSale?.numeroFacture || completedSale?.reference}
                </p>
                <p className="text-[10px] text-slate-500">
                  {completedSale?.dateVente ? new Date(completedSale.dateVente).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                </p>
              </div>
            </div>

            {/* Sale metadata */}
            <div className="text-xs space-y-1 text-slate-600">
              <div className="flex justify-between">
                <span>Facture N° :</span>
                <span className="font-bold text-slate-900">
                  {completedSale?.numeroFacture || completedSale?.reference}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Date :</span>
                <span>{completedSale?.dateVente ? new Date(completedSale.dateVente).toLocaleString('fr-FR') : ''}</span>
              </div>
              <div className="flex justify-between">
                <span>Client :</span>
                <span className="font-bold text-slate-900">{completedSale?.nomClient || 'Comptant'}</span>
              </div>
              {completedSale?.telephoneClient && (
                <div className="flex justify-between">
                  <span>Téléphone :</span>
                  <span>{completedSale.telephoneClient}</span>
                </div>
              )}
              {completedSale?.adresseClient && (
                <div className="flex justify-between">
                  <span>Adresse :</span>
                  <span>{completedSale.adresseClient}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Règlement :</span>
                <span className="font-semibold text-slate-900">{completedSale?.modePaiement}</span>
              </div>
            </div>

            {/* Item Table */}
            <div className="border-t border-b border-dashed border-slate-300 py-2">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                    <th className="py-1">Article</th>
                    <th className="py-1 text-center">Qté</th>
                    <th className="py-1 text-right">P.U</th>
                    <th className="py-1 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {completedSale?.lignes.map((l, idx) => (
                    <tr key={idx} className="py-1">
                      <td className="py-1 font-medium">{l.nomProduit}</td>
                      <td className="py-1 text-center">{l.quantite}</td>
                      <td className="py-1 text-right">{formatCurrency(l.prixUnitaire)}</td>
                      <td className="py-1 text-right font-bold">{formatCurrency(l.totalLigne)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Total summary */}
            <div className="space-y-1 text-xs pt-1">
              <div className="flex justify-between text-slate-600">
                <span>Sous-total :</span>
                <span>{formatCurrency(completedSale?.sousTotal ?? 0)}</span>
              </div>
              {(completedSale?.remise ?? 0) > 0 && (
                <div className="flex justify-between text-emerald-600 font-bold">
                  <span>Remise accordée :</span>
                  <span>-{formatCurrency(completedSale?.remise ?? 0)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-black text-slate-900">
                <span>TOTAL NET :</span>
                <span>{formatCurrency(completedSale?.total)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Montant Payé :</span>
                <span>{formatCurrency(completedSale?.montantPaye)}</span>
              </div>
              {completedSale && completedSale.montantRestant > 0 && (
                <div className="flex justify-between text-rose-600 font-bold">
                  <span>Solde Restant Dû :</span>
                  <span>{formatCurrency(completedSale.montantRestant)}</span>
                </div>
              )}
            </div>

            {/* Ticket Footer */}
            <div className="text-center pt-3 border-t border-dashed border-slate-300 text-[11px] text-slate-500 space-y-0.5">
              <p>Merci de votre visite et à très bientôt chez ETSGFC !</p>
              <p className="font-semibold text-slate-700">Code Orange Money Guinée : 622 30 87 39</p>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              onClick={() => setIsReceiptModalOpen(false)}
              className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold"
            >
              Fermer
            </button>
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => {
                const inv = buildCompletedInvoice();
                if (inv) printInvoice(inv);
                else window.print();
              }}
              className="btn-gold px-6 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Imprimer la Facture
            </motion.button>
          </div>
        </div>
      </AnimatedModal>
    </div>
  );
}
