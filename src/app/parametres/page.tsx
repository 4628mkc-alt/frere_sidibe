'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  Settings,
  Calendar,
  Sun,
  Moon,
  Image as ImageIcon,
  Upload,
  CheckCircle2,
  Building2,
  Sparkles,
  Lock,
  User,
  RefreshCw,
  Info,
  Check,
  Bell,
  Mail,
  MessageSquare,
  Package,
  DollarSign,
  Shield,
  Server,
  ToggleLeft,
  ToggleRight,
  Save,
  Eye,
  EyeOff,
  AlertTriangle,
  Zap,
  UserCog,
  MapPin,
  ArrowRight,
  Palette,
  RotateCcw,
  Layers,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/contexts/ToastContext';
import PointsDeVentePage from '@/app/points-de-vente/page';
import UsersPage from '@/app/utilisateurs/page';
import {
  DEFAULT_UI_THEME_COLORS,
  getContrastText,
  hexToRgb,
  mixHex,
  normalizeHexColor,
  UI_COLOR_PRESETS,
} from '@/lib/themeColors';
import { APP_BACKGROUNDS } from '@/lib/backgrounds';
import {
  BOUTIQUE_ADJUSTMENT_OPTIONS,
  DEFAULT_BOUTIQUE_PRICE_CONFIG,
  applyBoutiqueMarkup,
  normalizeBoutiqueMarkup,
  normalizeBoutiquePriceAdjustments,
  resolveBoutiqueAdjustmentPercent,
  type BoutiquePriceAdjustments,
  type BoutiquePriceTierConfig,
} from '@/lib/boutiquePricing';
import { formatCurrency } from '@/lib/utils';

// ─── Toggle Switch Component ──────────────────────────────────────────────────
function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  icon: Icon,
  colorClass = 'bg-amber-500',
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description?: string;
  icon?: React.ElementType;
  colorClass?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
      <div className="flex items-center gap-3">
        {Icon && (
          <div className="p-2 rounded-xl bg-slate-800 text-amber-400 border border-slate-700 shrink-0">
            <Icon className="w-4 h-4" />
          </div>
        )}
        <div>
          <p className="text-sm font-semibold text-white">{label}</p>
          {description && <p className="text-xs text-slate-400 mt-0.5">{description}</p>}
        </div>
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none ${checked ? colorClass : 'bg-slate-700'
          }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-md transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'
            }`}
        />
      </button>
    </div>
  );
}

// ─── Section Header Component ─────────────────────────────────────────────────
function SectionHeader({
  icon: Icon,
  title,
  subtitle,
  badge,
}: {
  icon: React.ElementType;
  title: string;
  subtitle: string;
  badge?: string;
}) {
  return (
    <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-2xl ui-accent-badge border">
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-black text-white">{title}</h2>
          <p className="text-xs text-slate-400">{subtitle}</p>
        </div>
      </div>
      {badge && (
        <span className="text-xs font-bold px-3 py-1 rounded-full ui-accent-badge border">
          {badge}
        </span>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
type MenuId =
  | 'theme'
  | 'entreprise'
  | 'identite'
  | 'boutiques'
  | 'stock'
  | 'notifications'
  | 'utilisateurs'
  | 'profil';

const MENU_GROUPES: Array<{
  titre: string;
  items: Array<{ id: MenuId; label: string; icon: typeof Palette; roles: 'all' | 'admin' | 'vendeur' }>;
}> = [
  {
    titre: 'Général',
    items: [
      { id: 'theme', label: "Thème d'affichage", icon: Palette, roles: 'all' },
      { id: 'entreprise', label: 'Identité & logo', icon: ImageIcon, roles: 'admin' },
      { id: 'identite', label: "Identité de l'entreprise", icon: Info, roles: 'vendeur' },
    ],
  },
  {
    titre: 'Boutiques & stock',
    items: [
      { id: 'boutiques', label: 'Boutiques & dépôts', icon: Building2, roles: 'admin' },
      { id: 'stock', label: 'Stock & commerce', icon: Package, roles: 'admin' },
    ],
  },
  {
    titre: 'Alertes',
    items: [{ id: 'notifications', label: 'Email & SMS', icon: Bell, roles: 'admin' }],
  },
  {
    titre: 'Équipe & accès',
    items: [
      { id: 'utilisateurs', label: 'Utilisateurs & sécurité', icon: UserCog, roles: 'admin' },
      { id: 'profil', label: 'Mon profil & mot de passe', icon: User, roles: 'all' },
    ],
  },
];

export default function ParametresPage() {
  const { user, isAdmin, isMagasinier } = useAuth();
  const { theme, setTheme, backgroundId, setBackground } = useTheme();
  const { settings, updateSettings, applySettings, refreshSettings, saveUserColors } = useSettings();
  const { showSuccess, showError, showWarning } = useToast();
  const [activeMenu, setActiveMenu] = useState<MenuId>('theme');

  // ── Logo upload
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // ── Identité entreprise
  const [companyName, setCompanyName] = useState('');
  const [description, setDescription] = useState('');
  const [telephone, setTelephone] = useState('');
  const [emailEntreprise, setEmailEntreprise] = useState('');
  const [adresse, setAdresse] = useState('');
  const [savingCompany, setSavingCompany] = useState(false);

  // ── Notifications
  const [notifEmailActive, setNotifEmailActive] = useState(false);
  const [notifSmsActive, setNotifSmsActive] = useState(true);
  const [smtpHost, setSmtpHost] = useState('');
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPassword, setSmtpPassword] = useState('');
  const [smtpFrom, setSmtpFrom] = useState('');
  const [adminEmailNotif, setAdminEmailNotif] = useState('');
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [savingNotif, setSavingNotif] = useState(false);
  const [testingNotif, setTestingNotif] = useState(false);

  // ── Stock & Commerce
  const [seuilStockFaible, setSeuilStockFaible] = useState(5);
  const [alerteImpayeJours, setAlerteImpayeJours] = useState(30);
  const [alerteAcompteJours, setAlerteAcompteJours] = useState(30);
  const [devise, setDevise] = useState('GNF');
  const [symboleDevise, setSymboleDevise] = useState('GNF');
  const [tvaTaux, setTvaTaux] = useState(18);
  const [tvaActive, setTvaActive] = useState(false);
  const [boutiquePriceAdjustments, setBoutiquePriceAdjustments] = useState<BoutiquePriceAdjustments>({});
  const [boutiques, setBoutiques] = useState<{ id: number; nom: string; ville?: string }[]>([]);
  const [savingCommerce, setSavingCommerce] = useState(false);

  // ── Sécurité
  const [tentativesConnexionMax, setTentativesConnexionMax] = useState(5);
  const [dureeSessionHeures, setDureeSessionHeures] = useState(8);
  const [savingSecurity, setSavingSecurity] = useState(false);

  // ── Personnalisation des couleurs (admin uniquement)
  const [tabColor, setTabColor] = useState(DEFAULT_UI_THEME_COLORS.tabColor);
  const [buttonColor, setButtonColor] = useState(DEFAULT_UI_THEME_COLORS.buttonColor);
  const [accentColor, setAccentColor] = useState(DEFAULT_UI_THEME_COLORS.accentColor);
  const [sidebarBgColor, setSidebarBgColor] = useState(DEFAULT_UI_THEME_COLORS.sidebarBgColor);
  const [savingColors, setSavingColors] = useState(false);

  // ── Mot de passe (admin uniquement)
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  // Synchronise les états locaux avec les settings chargés
  useEffect(() => {
    setCompanyName(settings.companyName || 'ETSGFC');
    setDescription(settings.description || '');
    setTelephone(settings.telephone || '+224 622 30 87 39');
    setEmailEntreprise(settings.email || '');
    setAdresse(settings.adresse || '');
    setNotifEmailActive(settings.notifEmailActive ?? false);
    setNotifSmsActive(settings.notifSmsActive ?? true);
    setSmtpHost(settings.smtpHost || '');
    setSmtpPort(settings.smtpPort ?? 587);
    setSmtpUser(settings.smtpUser || '');
    setSmtpPassword(settings.smtpPassword || '');
    setSmtpFrom(settings.smtpFrom || '');
    setAdminEmailNotif(settings.adminEmailNotif || '');
    setSeuilStockFaible(settings.seuilStockFaible ?? 5);
    setAlerteImpayeJours(settings.alerteImpayeJours ?? 30);
    setAlerteAcompteJours(settings.alerteAcompteJours ?? 30);
    setDevise(settings.devise || 'GNF');
    setSymboleDevise(settings.symboleDevise || 'GNF');
    setTvaTaux(settings.tvaTaux ?? 18);
    setTvaActive(settings.tvaActive ?? false);
    setBoutiquePriceAdjustments(normalizeBoutiquePriceAdjustments(settings.boutiquePriceAdjustments));
    setTentativesConnexionMax(settings.tentativesConnexionMax ?? 5);
    setDureeSessionHeures(settings.dureeSessionHeures ?? 8);
    setTabColor(settings.tabColor || DEFAULT_UI_THEME_COLORS.tabColor);
    setButtonColor(settings.buttonColor || DEFAULT_UI_THEME_COLORS.buttonColor);
    setAccentColor(settings.accentColor || DEFAULT_UI_THEME_COLORS.accentColor);
    setSidebarBgColor(settings.sidebarBgColor || '');
  }, [settings]);

  // Charge la liste des boutiques pour le réglage des prix par boutique
  useEffect(() => {
    let cancelled = false;
    fetch('/api/points-de-vente?includeMagasins=1', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.success && Array.isArray(data.pointsDeVente)) {
          setBoutiques(
            data.pointsDeVente.map((p: { id: number; nom: string; ville?: string }) => ({
              id: p.id,
              nom: p.nom,
              ville: p.ville,
            }))
          );
        }
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Met à jour la configuration d'ajustement d'une boutique
  const updateBoutiquePriceConfig = (
    boutiqueId: number,
    patch: Partial<BoutiquePriceTierConfig>
  ) => {
    setBoutiquePriceAdjustments((prev) => {
      const key = String(boutiqueId);
      const current = prev[key] ?? DEFAULT_BOUTIQUE_PRICE_CONFIG;
      const merged = { ...current, ...patch };
      const nextConfig: BoutiquePriceTierConfig = {
        minPercent: normalizeBoutiqueMarkup(merged.minPercent),
        normalPercent: normalizeBoutiqueMarkup(merged.normalPercent),
        maxPercent: normalizeBoutiqueMarkup(merged.maxPercent),
        minThreshold: Math.max(0, Math.round(Number(merged.minThreshold) || 0)),
        maxThreshold: Math.max(0, Math.round(Number(merged.maxThreshold) || 0)),
      };
      const next = { ...prev };
      if (
        nextConfig.minPercent === 0 &&
        nextConfig.normalPercent === 0 &&
        nextConfig.maxPercent === 0 &&
        nextConfig.minThreshold === 0 &&
        nextConfig.maxThreshold === 0
      ) {
        delete next[key];
      } else {
        next[key] = nextConfig;
      }
      return next;
    });
  };

  // ── Optimise/redimensionne un logo côté client pour éviter les dépassements de taille serveur
  const optimizeLogoFile = async (file: File): Promise<{ uploadFile: File; dataUrl: string }> => {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Lecture fichier impossible'));
      reader.readAsDataURL(file);
    });

    const isSvgOrGif =
      file.type === 'image/svg+xml' ||
      file.type === 'image/gif' ||
      /\.(svg|gif)$/i.test(file.name);

    if (isSvgOrGif || (file.size <= 350 * 1024 && !file.type.includes('bmp'))) {
      return { uploadFile: file, dataUrl: rawDataUrl };
    }

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Décodage image impossible'));
        image.src = rawDataUrl;
      });

      const maxDim = 512;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round((img.width || 512) * scale));
      const height = Math.max(1, Math.round((img.height || 512) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { uploadFile: file, dataUrl: rawDataUrl };
      ctx.drawImage(img, 0, 0, width, height);

      const useJpeg = file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name);
      const outputMime = useJpeg ? 'image/jpeg' : 'image/png';
      const outputExt = useJpeg ? '.jpg' : '.png';
      const optimizedDataUrl = canvas.toDataURL(outputMime, 0.9);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), outputMime, 0.9)
      );
      if (!blob) return { uploadFile: file, dataUrl: rawDataUrl };

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'logo';
      const optimizedFile = new File([blob], `${baseName}${outputExt}`, { type: outputMime });
      return { uploadFile: optimizedFile, dataUrl: optimizedDataUrl };
    } catch {
      return { uploadFile: file, dataUrl: rawDataUrl };
    }
  };

  // ── Handlers logo
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isImageMime = file.type.startsWith('image/');
    const isImageExt = /\.(png|jpe?g|webp|gif|svg|ico|bmp|avif)$/i.test(file.name);
    if (!isImageMime && !isImageExt) {
      showError('Veuillez sélectionner un fichier image valide (PNG, JPG, WEBP, SVG).', 'Fichier invalide');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showError("L'image ne doit pas dépasser 15 Mo.", 'Fichier trop lourd');
      return;
    }

    try {
      const { uploadFile, dataUrl } = await optimizeLogoFile(file);
      setSelectedFile(uploadFile);
      setLogoPreview(dataUrl);
    } catch {
      showError("Impossible de lire l'image sélectionnée.", 'Erreur lecture');
    }
  };

  const handleUploadLogo = async () => {
    if (!selectedFile && !logoPreview) return;
    try {
      setUploadingLogo(true);
      let data: { success?: boolean; logoUrl?: string; settings?: Record<string, unknown>; error?: string } | null = null;
      let status = 0;

      if (selectedFile) {
        const formData = new FormData();
        formData.append('logo', selectedFile);
        const res = await fetch('/api/settings/logo', { method: 'POST', body: formData });
        status = res.status;
        const raw = await res.text();
        try {
          data = JSON.parse(raw);
        } catch {
          data = null;
        }
      }

      // Repli JSON si l'envoi multipart a échoué (ex: proxy/taille) et aperçu disponible
      if ((!data || !data.success) && logoPreview && logoPreview.length < 1_500_000) {
        const resJson = await fetch('/api/settings/logo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ logoDataUrl: logoPreview }),
        });
        status = resJson.status;
        const rawJson = await resJson.text();
        try {
          data = JSON.parse(rawJson);
        } catch {
          data = null;
        }
      }

      if (data?.success && data.logoUrl) {
        if (data.settings) {
          applySettings(data.settings);
        } else {
          applySettings({ logoUrl: data.logoUrl });
          await refreshSettings();
        }
        setLogoPreview(null);
        setSelectedFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        showSuccess('Le logo officiel a été mis à jour avec succès.', 'Logo modifié');
      } else {
        showError(
          data?.error || `Échec du téléversement (statut ${status || 'inconnu'}).`,
          'Erreur logo'
        );
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors du téléversement du logo.', 'Erreur');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleResetDefaultLogo = async () => {
    const ok = await updateSettings({ logoUrl: '/img/logo.jpg' });
    if (ok) {
      setLogoPreview(null);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      showSuccess('Le logo par défaut a été rétabli.', 'Logo réinitialisé');
    } else {
      showError('Impossible de réinitialiser le logo.', 'Erreur');
    }
  };

  // ── Handler identité entreprise
  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingCompany(true);
      const ok = await updateSettings({ companyName, description, telephone, email: emailEntreprise, adresse });
      if (ok) showSuccess("Les informations de l'entreprise ont été enregistrées.", 'Succès');
      else showError("Erreur lors de l'enregistrement.", 'Erreur');
    } finally {
      setSavingCompany(false);
    }
  };

  // ── Handler notifications
  const handleSaveNotif = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingNotif(true);
      const ok = await updateSettings({
        notifEmailActive,
        notifSmsActive,
        smtpHost,
        smtpPort,
        smtpUser,
        smtpPassword,
        smtpFrom,
        adminEmailNotif,
      });
      if (ok) showSuccess('Configuration des notifications sauvegardée.', 'Notifications');
      else showError('Erreur lors de la sauvegarde.', 'Erreur');
    } finally {
      setSavingNotif(false);
    }
  };

  const handleTestEmail = async () => {
    try {
      setTestingNotif(true);
      const res = await fetch('/api/notifications/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'email', to: adminEmailNotif || emailEntreprise }),
      });
      const data = await res.json();
      if (data.success) showSuccess("Email de test envoyé avec succès !", 'Test Email');
      else showError(data.error || "Échec de l'envoi de l'email de test.", 'Test Email');
    } catch {
      showError('Erreur réseau lors du test.', 'Erreur');
    } finally {
      setTestingNotif(false);
    }
  };

  // ── Handler stock & commerce
  const handleSaveCommerce = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingCommerce(true);
      const ok = await updateSettings({
        seuilStockFaible,
        alerteImpayeJours,
        alerteAcompteJours,
        devise,
        symboleDevise,
        tvaTaux,
        tvaActive,
        boutiquePriceMarkup: 0,
        boutiquePriceAdjustments: normalizeBoutiquePriceAdjustments(boutiquePriceAdjustments),
      });
      if (ok) showSuccess('Paramètres commerciaux enregistrés.', 'Commerce');
      else showError('Erreur lors de la sauvegarde.', 'Erreur');
    } finally {
      setSavingCommerce(false);
    }
  };

  // ── Handlers personnalisation couleurs
  const handlePreviewColors = (next: {
    tabColor?: string;
    buttonColor?: string;
    accentColor?: string;
    sidebarBgColor?: string;
  }) => {
    const resolvedTab = next.tabColor !== undefined ? next.tabColor : tabColor;
    const resolvedBtn = next.buttonColor !== undefined ? next.buttonColor : buttonColor;
    const resolvedAcc = next.accentColor !== undefined ? next.accentColor : accentColor;
    const resolvedSidebar = next.sidebarBgColor !== undefined ? next.sidebarBgColor : sidebarBgColor;

    if (next.tabColor !== undefined) setTabColor(next.tabColor);
    if (next.buttonColor !== undefined) setButtonColor(next.buttonColor);
    if (next.accentColor !== undefined) setAccentColor(next.accentColor);
    if (next.sidebarBgColor !== undefined) setSidebarBgColor(next.sidebarBgColor);

    applySettings({
      tabColor: normalizeHexColor(resolvedTab, DEFAULT_UI_THEME_COLORS.tabColor),
      buttonColor: normalizeHexColor(resolvedBtn, DEFAULT_UI_THEME_COLORS.buttonColor),
      accentColor: normalizeHexColor(resolvedAcc, DEFAULT_UI_THEME_COLORS.accentColor),
      sidebarBgColor: resolvedSidebar,
    });
  };

  const handleSaveColors = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingColors(true);
      const couleurs = {
        tabColor: normalizeHexColor(tabColor, DEFAULT_UI_THEME_COLORS.tabColor),
        buttonColor: normalizeHexColor(buttonColor, DEFAULT_UI_THEME_COLORS.buttonColor),
        accentColor: normalizeHexColor(accentColor, DEFAULT_UI_THEME_COLORS.accentColor),
        sidebarBgColor,
      };
      if (isAdmin) {
        const ok = await updateSettings(couleurs);
        if (ok) {
          showSuccess("Les couleurs des onglets, boutons et de l'interface ont été enregistrées pour tout le monde.", 'Couleurs mises à jour');
        } else {
          showError('Erreur lors de la sauvegarde des couleurs.', 'Erreur');
        }
      } else {
        saveUserColors(couleurs);
        showSuccess('Ces couleurs sont appliquées uniquement à votre compte.', 'Couleurs mises à jour');
      }
    } finally {
      setSavingColors(false);
    }
  };

  const handleResetDefaultColors = async () => {
    try {
      setSavingColors(true);
      setTabColor(DEFAULT_UI_THEME_COLORS.tabColor);
      setButtonColor(DEFAULT_UI_THEME_COLORS.buttonColor);
      setAccentColor(DEFAULT_UI_THEME_COLORS.accentColor);
      setSidebarBgColor(DEFAULT_UI_THEME_COLORS.sidebarBgColor);
      if (isAdmin) {
        const ok = await updateSettings({ ...DEFAULT_UI_THEME_COLORS });
        if (ok) {
          showSuccess('Les couleurs par défaut (Or Royal) ont été rétablies pour tout le monde.', 'Couleurs réinitialisées');
        } else {
          showError('Erreur lors de la réinitialisation des couleurs.', 'Erreur');
        }
      } else {
        saveUserColors({ ...DEFAULT_UI_THEME_COLORS });
        showSuccess('Vos couleurs personnelles ont été réinitialisées.', 'Couleurs réinitialisées');
      }
    } finally {
      setSavingColors(false);
    }
  };

  // ── Handler sécurité
  const handleSaveSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingSecurity(true);
      const ok = await updateSettings({ tentativesConnexionMax, dureeSessionHeures });
      if (ok) showSuccess('Paramètres de sécurité enregistrés.', 'Sécurité');
      else showError('Erreur lors de la sauvegarde.', 'Erreur');
    } finally {
      setSavingSecurity(false);
    }
  };

  // ── Handler mot de passe (admin uniquement)
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 4) {
      showWarning('Le mot de passe doit comporter au moins 4 caractères.', 'Mot de passe trop court');
      return;
    }
    if (newPassword !== confirmPassword) {
      showError('Les deux mots de passe ne correspondent pas.', 'Erreur de confirmation');
      return;
    }
    if (!user?.id) return;
    try {
      setChangingPassword(true);
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: user.id, motDePasse: newPassword }),
      });
      const data = await res.json();
      if (data.success) {
        showSuccess('Votre mot de passe a été mis à jour avec succès.', 'Sécurité');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        showError(data.error || 'Erreur lors du changement de mot de passe.', 'Erreur');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors de la mise à jour du mot de passe.', 'Erreur réseau');
    } finally {
      setChangingPassword(false);
    }
  };

  // ─── RENDER ────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-6xl mx-auto pb-16 animate-fadeIn">
      <div className="grid grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)] gap-6 items-start">
        <nav className="lg:sticky lg:top-6 space-y-6">
          {MENU_GROUPES.map((groupe) => {
            const items = groupe.items.filter(
              (item) => item.roles === 'all' || item.roles === (isAdmin ? 'admin' : 'vendeur')
            );
            if (items.length === 0) return null;
            return (
              <div key={groupe.titre} className="space-y-1">
                <p className="px-3 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  {groupe.titre}
                </p>
                {items.map((item) => {
                  const Icon = item.icon;
                  const actif = activeMenu === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveMenu(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm font-semibold transition-all border ${actif
                        ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                        : 'text-slate-400 border-transparent hover:text-white hover:bg-slate-800/60'
                        }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="space-y-8 min-w-0">

      {/* ── Page Header ─────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-3xl bg-gradient-to-r from-amber-500/15 via-slate-900/90 to-slate-900 border border-amber-500/20 backdrop-blur-xl shadow-xl shadow-amber-500/5">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500/30 text-amber-400 text-xs font-semibold uppercase tracking-wider mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            {isAdmin ? 'Administration Globale' : 'Espace Utilisateur'}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white flex items-center gap-3">
            <span className="p-2 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <Settings className="w-6 h-6" />
            </span>
            Paramètres &amp; Configuration
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            {isAdmin
              ? "Gérez le thème, l'identité de marque, les notifications, le stock, la monnaie et la sécurité de l'ERP."
              : `Personnalisez votre thème d'affichage (${user?.pointVenteNom || 'Boutique'}).`}
          </p>
        </div>
        <div className="px-4 py-2 rounded-2xl bg-slate-950/80 border border-slate-800 text-right">
          <span className="text-[10px] text-slate-400 block uppercase font-bold">Rôle actif</span>
          <span className="text-xs font-bold text-amber-400">
            {isAdmin ? '👑 Admin Global' : isMagasinier ? '🏭 Magasinier' : '🛒 Vendeur'}
          </span>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════
          SECTION 1 : THÈME D'AFFICHAGE (ADMIN + VENDEURS)
      ════════════════════════════════════════════════════════════════════════ */}
      <section hidden={activeMenu !== 'theme'} className="glass-card rounded-3xl p-6 sm:p-8 space-y-6">
        <SectionHeader
          icon={theme === 'dark' ? Moon : Sun}
          title="Thème d'Affichage"
          subtitle="Basculez entre le Mode Sombre et le Mode Clair. Préférences sauvegardées automatiquement."
          badge={theme === 'dark' ? '🌙 Mode Sombre' : '☀️ Mode Clair'}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Dark */}
          <div
            onClick={() => { setTheme('dark'); showSuccess('Mode Sombre activé.', 'Thème'); }}
            className={`cursor-pointer p-5 rounded-2xl border-2 transition-all relative overflow-hidden ${theme === 'dark'
              ? 'bg-slate-900 border-amber-500 shadow-xl shadow-amber-500/10'
              : 'bg-slate-900/40 border-slate-800 hover:border-slate-700 opacity-70 hover:opacity-100'
              }`}
          >
            {theme === 'dark' && (
              <div className="absolute top-3 right-3 w-6 h-6 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center">
                <Check className="w-3.5 h-3.5" />
              </div>
            )}
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2 rounded-xl bg-slate-800 text-amber-400 border border-slate-700">
                <Moon className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-white text-base">Mode Sombre (Dark)</h3>
                <span className="text-[11px] text-amber-400 font-semibold">Par défaut • Recommandé</span>
              </div>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Palette ardoise sombre et or brillant. Idéale pour les longues journées de vente et préserver la batterie.
            </p>
            <div className="mt-4 p-3 rounded-xl bg-[#090d16] border border-slate-800 space-y-1.5 pointer-events-none">
              <div className="h-2 w-1/3 rounded bg-amber-500/80" />
              <div className="h-1.5 w-full rounded bg-slate-800" />
              <div className="h-1.5 w-4/5 rounded bg-slate-800" />
            </div>
          </div>

          {/* Light */}
          <div
            onClick={() => { setTheme('light'); showSuccess('Mode Clair activé.', 'Thème'); }}
            className={`cursor-pointer p-5 rounded-2xl border-2 transition-all relative overflow-hidden ${theme === 'light'
              ? 'bg-slate-100 border-amber-500 shadow-xl shadow-amber-500/10'
              : 'bg-slate-900/40 border-slate-800 hover:border-slate-700 opacity-70 hover:opacity-100'
              }`}
          >
            {theme === 'light' && (
              <div className="absolute top-3 right-3 w-6 h-6 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center">
                <Check className="w-3.5 h-3.5" />
              </div>
            )}
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-500 border border-amber-500/30">
                <Sun className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Mode Clair (Light)</h3>
                <span className="text-[11px] text-amber-600 font-semibold">Épuré • Lumineux</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Palette blanche et ardoise claire. Excellente lisibilité en extérieur ou sous forte lumière.
            </p>
            <div className="mt-4 p-3 rounded-xl bg-white border border-slate-200 space-y-1.5 pointer-events-none shadow-sm">
              <div className="h-2 w-1/3 rounded bg-amber-500" />
              <div className="h-1.5 w-full rounded bg-slate-200" />
              <div className="h-1.5 w-4/5 rounded bg-slate-200" />
            </div>
          </div>

          {/* Fond de l'application (propre au compte) */}
          <div className="pt-4 border-t border-slate-800 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-amber-400" />
                Fond de l&apos;application
              </h3>
              <p className="text-[11px] text-slate-400 mt-1">
                Choisissez le fond qui vous convient : il est enregistré uniquement pour votre compte.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {APP_BACKGROUNDS.map((fond) => (
                <button
                  key={fond.id}
                  type="button"
                  onClick={() => {
                    setBackground(fond.id);
                    showSuccess(`Fond « ${fond.label} » appliqué.`, 'Thème');
                  }}
                  className={`p-3 rounded-2xl border-2 text-left transition-all ${
                    backgroundId === fond.id
                      ? 'border-amber-400 ring-2 ring-amber-400/30'
                      : 'border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <span
                    className="block h-12 rounded-xl border border-white/10 mb-2"
                    style={{ background: fond.css.replace('#090d16', '#151b2b') }}
                  />
                  <span className="text-[11px] font-bold text-white">{fond.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ─── SECTIONS ADMIN + PERSONNALISATION THÈME (accessible aux vendeurs) ─── */}
      {(isAdmin || activeMenu === 'theme') ? (
        <>
          {/* ════════════════════════════════════════════════════════════════════
              SECTION 1 BIS : COULEURS DES ONGLETS, BOUTONS & INTERFACE (ADMIN)
          ═══════════════════════════════════════════════════════════════════ */}
          <section hidden={activeMenu !== 'theme'} className="glass-card rounded-3xl p-6 sm:p-8 space-y-6">
            <SectionHeader
              icon={Palette}
              title="Couleurs des Onglets, Boutons & Interface"
              subtitle="Personnalisez en direct les couleurs des onglets de navigation, boutons principaux et accents pour toute l'application."
              badge="Admin"
            />

            <form onSubmit={handleSaveColors} className="space-y-6">
              {/* Palettes prêtes à l'emploi */}
              <div>
                <p className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-3">
                  Palettes Rapides (1 clic)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  {UI_COLOR_PRESETS.map((preset) => {
                    const isSelected =
                      tabColor.toLowerCase() === preset.colors.tabColor.toLowerCase() &&
                      buttonColor.toLowerCase() === preset.colors.buttonColor.toLowerCase() &&
                      accentColor.toLowerCase() === preset.colors.accentColor.toLowerCase() &&
                      (sidebarBgColor || '') === (preset.colors.sidebarBgColor || '');

                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handlePreviewColors(preset.colors)}
                        title={preset.description}
                        className={`p-2.5 rounded-2xl border text-left transition-all ${isSelected
                          ? 'bg-slate-900 border-white/60 shadow-lg scale-[1.02]'
                          : 'bg-slate-900/50 border-slate-800 hover:border-slate-600'
                          }`}
                      >
                        <div className="flex items-center gap-1.5 mb-2">
                          <span
                            className="w-4 h-4 rounded-full border border-white/20"
                            style={{ backgroundColor: preset.colors.tabColor }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-white/20"
                            style={{ backgroundColor: preset.colors.buttonColor }}
                          />
                          <span
                            className="w-4 h-4 rounded-full border border-white/20"
                            style={{
                              backgroundColor: preset.colors.sidebarBgColor || '#0f172a',
                            }}
                          />
                        </div>
                        <p className="text-[11px] font-bold text-white leading-tight truncate">
                          {preset.name}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sélecteurs détaillés */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* 1. Couleur des Onglets */}
                <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-white">Couleur des Onglets</p>
                      <p className="text-[11px] text-slate-400">
                        Menu latéral actif, onglets catégories &amp; filtres
                      </p>
                    </div>
                    <input
                      type="color"
                      value={normalizeHexColor(tabColor, DEFAULT_UI_THEME_COLORS.tabColor)}
                      onChange={(e) => handlePreviewColors({ tabColor: e.target.value })}
                      className="w-10 h-10 rounded-xl border border-slate-700 bg-transparent cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={tabColor}
                      onChange={(e) => handlePreviewColors({ tabColor: e.target.value })}
                      maxLength={7}
                      placeholder="#f59e0b"
                      className="w-28 bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-mono text-white uppercase focus:outline-none focus:border-slate-500"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {['#f59e0b', '#3b82f6', '#10b981', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899'].map(
                        (swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() => handlePreviewColors({ tabColor: swatch })}
                            className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 ${tabColor.toLowerCase() === swatch ? 'border-white ring-2 ring-white/40' : 'border-slate-700'
                              }`}
                            style={{ backgroundColor: swatch }}
                            title={swatch}
                          />
                        )
                      )}
                    </div>
                  </div>
                </div>

                {/* 2. Couleur des Boutons */}
                <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-white">Couleur des Boutons</p>
                      <p className="text-[11px] text-slate-400">
                        Boutons principaux, actions &amp; enregistrement
                      </p>
                    </div>
                    <input
                      type="color"
                      value={normalizeHexColor(buttonColor, DEFAULT_UI_THEME_COLORS.buttonColor)}
                      onChange={(e) => handlePreviewColors({ buttonColor: e.target.value })}
                      className="w-10 h-10 rounded-xl border border-slate-700 bg-transparent cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={buttonColor}
                      onChange={(e) => handlePreviewColors({ buttonColor: e.target.value })}
                      maxLength={7}
                      placeholder="#f59e0b"
                      className="w-28 bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-mono text-white uppercase focus:outline-none focus:border-slate-500"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {['#f59e0b', '#2563eb', '#059669', '#7c3aed', '#dc2626', '#0891b2', '#db2777'].map(
                        (swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() => handlePreviewColors({ buttonColor: swatch })}
                            className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 ${buttonColor.toLowerCase() === swatch ? 'border-white ring-2 ring-white/40' : 'border-slate-700'
                              }`}
                            style={{ backgroundColor: swatch }}
                            title={swatch}
                          />
                        )
                      )}
                    </div>
                  </div>
                </div>

                {/* 3. Couleur d'Accentuation */}
                <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-white">Couleur d&apos;Accentuation</p>
                      <p className="text-[11px] text-slate-400">
                        Icônes, badges d&apos;en-tête, bordures &amp; dégradés
                      </p>
                    </div>
                    <input
                      type="color"
                      value={normalizeHexColor(accentColor, DEFAULT_UI_THEME_COLORS.accentColor)}
                      onChange={(e) => handlePreviewColors({ accentColor: e.target.value })}
                      className="w-10 h-10 rounded-xl border border-slate-700 bg-transparent cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={accentColor}
                      onChange={(e) => handlePreviewColors({ accentColor: e.target.value })}
                      maxLength={7}
                      placeholder="#d97706"
                      className="w-28 bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-mono text-white uppercase focus:outline-none focus:border-slate-500"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {['#d97706', '#60a5fa', '#34d399', '#a78bfa', '#f87171', '#22d3ee', '#f472b6'].map(
                        (swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() => handlePreviewColors({ accentColor: swatch })}
                            className={`w-5 h-5 rounded-full border transition-transform hover:scale-110 ${accentColor.toLowerCase() === swatch ? 'border-white ring-2 ring-white/40' : 'border-slate-700'
                              }`}
                            style={{ backgroundColor: swatch }}
                            title={swatch}
                          />
                        )
                      )}
                    </div>
                  </div>
                </div>

                {/* 4. Fond de la Barre Latérale */}
                <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold text-white">Fond du Menu Latéral</p>
                      <p className="text-[11px] text-slate-400">
                        Auto (selon Sombre/Clair) ou couleur dédiée
                      </p>
                    </div>
                    <input
                      type="color"
                      value={sidebarBgColor || '#020617'}
                      onChange={(e) => handlePreviewColors({ sidebarBgColor: e.target.value })}
                      className="w-10 h-10 rounded-xl border border-slate-700 bg-transparent cursor-pointer"
                    />
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handlePreviewColors({ sidebarBgColor: '' })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${!sidebarBgColor
                        ? 'bg-slate-800 text-white border-white/50'
                        : 'bg-slate-950 text-slate-400 border-slate-700 hover:text-white'
                        }`}
                    >
                      Auto
                    </button>
                    {[
                      { label: 'Noir', hex: '#020617' },
                      { label: 'Bleu Nuit', hex: '#091229' },
                      { label: 'Émeraude', hex: '#041c15' },
                      { label: 'Violet', hex: '#140d29' },
                      { label: 'Bordeaux', hex: '#1f0b10' },
                    ].map((sb) => (
                      <button
                        key={sb.hex}
                        type="button"
                        onClick={() => handlePreviewColors({ sidebarBgColor: sb.hex })}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 transition-all ${sidebarBgColor.toLowerCase() === sb.hex
                          ? 'border-white text-white bg-slate-800'
                          : 'border-slate-700 text-slate-400 bg-slate-950 hover:text-white'
                          }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: sb.hex }}
                        />
                        {sb.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Aperçu en direct */}
              {(() => {
                const safeTab = normalizeHexColor(tabColor, DEFAULT_UI_THEME_COLORS.tabColor);
                const safeBtn = normalizeHexColor(buttonColor, DEFAULT_UI_THEME_COLORS.buttonColor);
                const safeAcc = normalizeHexColor(accentColor, DEFAULT_UI_THEME_COLORS.accentColor);
                const tabRgb = hexToRgb(safeTab);
                const accRgb = hexToRgb(safeAcc);
                const tabText = getContrastText(safeTab);
                const btnText = getContrastText(safeBtn);
                const btnDark = mixHex(safeBtn, '#000000', 0.16);

                return (
                  <div
                    className="p-4 rounded-2xl border border-slate-800 space-y-3"
                    style={{ backgroundColor: sidebarBgColor || '#090d16' }}
                  >
                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      Aperçu en direct des onglets et boutons
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      {/* Exemple onglet menu + onglets catégories */}
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div
                          className="px-3.5 py-2 rounded-xl text-xs font-bold border flex items-center gap-2"
                          style={{
                            background: `linear-gradient(90deg, rgba(${tabRgb.r},${tabRgb.g},${tabRgb.b},0.22), rgba(${tabRgb.r},${tabRgb.g},${tabRgb.b},0.05))`,
                            borderColor: `rgba(${tabRgb.r},${tabRgb.g},${tabRgb.b},0.4)`,
                            color: '#f8fafc',
                          }}
                        >
                          <span
                            className="p-1 rounded-md text-[10px] font-black"
                            style={{ backgroundColor: safeTab, color: tabText }}
                          >
                            Menu
                          </span>
                          <span>Onglet Actif</span>
                        </div>

                        <span
                          className="px-3 py-1.5 rounded-xl text-xs font-bold"
                          style={{ backgroundColor: safeTab, color: tabText }}
                        >
                          Toutes (Catégorie Active)
                        </span>
                        <span className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-slate-400 border border-slate-800">
                          Onglet inactif
                        </span>
                      </div>

                      {/* Exemple boutons & badge accent */}
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className="px-3 py-1.5 rounded-full text-xs font-bold border"
                          style={{
                            backgroundColor: `rgba(${accRgb.r},${accRgb.g},${accRgb.b},0.16)`,
                            borderColor: `rgba(${accRgb.r},${accRgb.g},${accRgb.b},0.35)`,
                            color: safeAcc,
                          }}
                        >
                          Badge Accent
                        </span>
                        <span
                          className="px-4 py-2 rounded-xl text-xs font-bold shadow-md"
                          style={{
                            background: `linear-gradient(135deg, ${safeBtn}, ${btnDark})`,
                            color: btnText,
                          }}
                        >
                          + Bouton Principal
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                <button
                  type="submit"
                  disabled={savingColors}
                  className="px-6 py-2.5 rounded-xl ui-btn-primary font-bold text-sm inline-flex items-center gap-2 transition-all shadow-md disabled:opacity-50"
                >
                  {savingColors ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>Enregistrer les Couleurs</span>
                </button>

                <button
                  type="button"
                  disabled={savingColors}
                  onClick={handleResetDefaultColors}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs inline-flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Rétablir par Défaut</span>
                </button>
              </div>
            </form>
          </section>

          {/* ════════════════════════════════════════════════════════════════════
              SECTION 2 : LOGO & IDENTITÉ VISUELLE (ADMIN)
          ═══════════════════════════════════════════════════════════════════ */}
          <section hidden={activeMenu !== 'entreprise'} className="glass-card rounded-3xl p-6 sm:p-8 space-y-6">
            <SectionHeader
              icon={ImageIcon}
              title="Logo & Identité Visuelle"
              subtitle="Modifiez le logo officiel affiché sur l'ERP, les factures et la boutique en ligne."
              badge="Admin"
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
              {/* Aperçu logo */}
              <div className="flex flex-col items-center text-center p-6 rounded-2xl bg-slate-900/80 border border-slate-800">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide mb-3">Aperçu du Logo</span>
                <div className="relative w-28 h-28 rounded-3xl overflow-hidden border-2 border-amber-500/40 p-1 bg-gradient-to-br from-amber-500/20 to-transparent shadow-xl shadow-amber-500/10 mb-3">
                  <img
                    src={logoPreview || settings.logoUrl || '/img/logo.jpg'}
                    alt="Logo Entreprise"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = '/img/logo.jpg';
                    }}
                    className="w-full h-full object-cover rounded-2xl"
                  />
                </div>
                <p className="text-xs font-bold text-white">{settings.companyName || 'ETSGFC'}</p>
                <p className="text-[10px] text-slate-400 mt-0.5">Format recommandé : PNG ou JPG carré</p>
              </div>

              {/* Upload zone */}
              <div className="md:col-span-2 space-y-4">
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="cursor-pointer border-2 border-dashed border-amber-500/30 hover:border-amber-500/60 rounded-2xl p-6 text-center transition-all bg-amber-500/5 hover:bg-amber-500/10"
                >
                  <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center mx-auto mb-3">
                    <Upload className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-bold text-white">
                    {selectedFile ? selectedFile.name : 'Cliquez pour importer un nouveau logo'}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">PNG, JPG, WEBP, SVG (optimisé automatiquement)</p>
                </div>

                {selectedFile && (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleUploadLogo}
                      disabled={uploadingLogo}
                      className="flex-1 py-3 px-4 rounded-xl ui-btn-primary font-bold text-sm flex items-center justify-center gap-2 transition-all"
                    >
                      {uploadingLogo ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      <span>Enregistrer ce logo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        setLogoPreview(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-sm transition-colors"
                    >
                      Annuler
                    </button>
                  </div>
                )}

                {settings.logoUrl !== '/img/logo.jpg' && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleResetDefaultLogo}
                      className="text-xs text-slate-400 hover:text-amber-400 underline transition-colors"
                    >
                      Rétablir le logo original par défaut
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Formulaire coordonnées */}
            <form onSubmit={handleSaveCompany} className="pt-4 border-t border-slate-800 space-y-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-amber-400" />
                <span>Coordonnées Commerciales</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Nom de l&apos;Entreprise</label>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                    placeholder="ETSGFC"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Téléphone Officiel</label>
                  <input
                    type="text"
                    value={telephone}
                    onChange={(e) => setTelephone(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                    placeholder="+224 622 30 87 39"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Email Officiel</label>
                  <input
                    type="email"
                    value={emailEntreprise}
                    onChange={(e) => setEmailEntreprise(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                    placeholder="contact@sidibeservices.com"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Villes &amp; Adresses</label>
                  <input
                    type="text"
                    value={adresse}
                    onChange={(e) => setAdresse(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                    placeholder="Kankan • Siguiri • Conakry"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Description / Slogan</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                  placeholder="Décoration, rideaux, linge de lit, tapis et mobilier en Guinée"
                />
              </div>
              <button
                type="submit"
                disabled={savingCompany}
                className="px-6 py-2.5 rounded-xl ui-btn-primary font-bold text-sm inline-flex items-center gap-2 transition-all"
              >
                {savingCompany ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Enregistrer les coordonnées</span>
              </button>
            </form>
          </section>

          {/* ════════════════════════════════════════════════════════════════════
              SECTION 3 : NOTIFICATIONS EMAIL & SMS (ADMIN)

              <section hidden={activeMenu !== 'notifications'} className="glass-card rounded-3xl p-6 sm:p-8">
            <SectionHeader
              icon={Bell}
              title="Notifications Email & SMS"
              subtitle="Configurez les alertes automatiques pour commandes, virements et stock faible."
              badge="Admin"
            />

            <form onSubmit={handleSaveNotif} className="space-y-6">
             
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ToggleSwitch
                  checked={notifSmsActive}
                  onChange={setNotifSmsActive}
                  label="Notifications SMS"
                  description="Alertes via l'API TextBee / Orange"
                  icon={MessageSquare}
                  colorClass="bg-green-500"
                />
                <ToggleSwitch
                  checked={notifEmailActive}
                  onChange={setNotifEmailActive}
                  label="Notifications Email"
                  description="Alertes via SMTP (Gmail, Brevo…)"
                  icon={Mail}
                  colorClass="bg-blue-500"
                />
              </div>

             
              {notifEmailActive && (
                <div className="p-5 rounded-2xl border border-blue-500/20 bg-blue-500/5 space-y-4">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Server className="w-4 h-4 text-blue-400" />
                    <span>Configuration SMTP (Email sortant)</span>
                  </h3>

                  <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-300 leading-relaxed">
                    <strong>Gmail gratuit :</strong> Hôte : <code className="bg-slate-900/60 px-1 rounded">smtp.gmail.com</code> · Port : <code className="bg-slate-900/60 px-1 rounded">587</code> · Mot de passe : créez un&nbsp;
                    <strong>Mot de passe d&apos;application</strong> dans votre compte Google (Sécurité → Connexion à Google → Mots de passe d&apos;application).
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-400 mb-1">Hôte SMTP</label>
                      <input
                        type="text"
                        value={smtpHost}
                        onChange={(e) => setSmtpHost(e.target.value)}
                        placeholder="smtp.gmail.com"
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-400 mb-1">Port SMTP</label>
                      <input
                        type="number"
                        value={smtpPort}
                        onChange={(e) => setSmtpPort(Number(e.target.value))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-400 mb-1">Email expéditeur (login SMTP)</label>
                      <input
                        type="email"
                        value={smtpUser}
                        onChange={(e) => setSmtpUser(e.target.value)}
                        placeholder="moncompte@gmail.com"
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-400 mb-1">Mot de passe d&apos;application</label>
                      <div className="relative">
                        <input
                          type={showSmtpPass ? 'text' : 'password'}
                          value={smtpPassword}
                          onChange={(e) => setSmtpPassword(e.target.value)}
                          placeholder="xxxx xxxx xxxx xxxx"
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 pr-10 text-sm text-white focus:outline-none focus:border-blue-500 transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSmtpPass(!showSmtpPass)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                        >
                          {showSmtpPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-400 mb-1">Nom affiché de l&apos;expéditeur</label>
                      <input
                        type="text"
                        value={smtpFrom}
                        onChange={(e) => setSmtpFrom(e.target.value)}
                        placeholder="ETSGFC"
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 transition-all"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-400 mb-1">Email de réception des alertes admin</label>
                      <input
                        type="email"
                        value={adminEmailNotif}
                        onChange={(e) => setAdminEmailNotif(e.target.value)}
                        placeholder="admin@sidibeservices.com"
                        className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 transition-all"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleTestEmail}
                    disabled={testingNotif || !smtpHost || !smtpUser}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center gap-2 transition-all"
                  >
                    {testingNotif ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                    <span>Envoyer un email de test</span>
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={savingNotif}
                className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm inline-flex items-center gap-2 transition-all shadow-md"
              >
                {savingNotif ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Enregistrer la configuration notifications</span>
              </button>
            </form>
          </section>
          ═══════════════════════════════════════════════════════════════════ */}


          {/* ════════════════════════════════════════════════════════════════════
              SECTION 4 : STOCK & COMMERCE (ADMIN)
          ═══════════════════════════════════════════════════════════════════ */}
          <section hidden={activeMenu !== 'stock'} className="glass-card rounded-3xl p-6 sm:p-8">
            <SectionHeader
              icon={Package}
              title="Stock & Commerce"
              subtitle="Définissez le seuil d'alerte stock faible, la devise et la TVA applicables à toutes les boutiques."
              badge="Admin"
            />

            <form onSubmit={handleSaveCommerce} className="space-y-6">
              {/* Seuil stock */}
              <div className="p-5 rounded-2xl border border-amber-500/20 bg-amber-500/5 space-y-4">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  <span>Alerte Stock Faible</span>
                </h3>
                <div className="flex items-center gap-4">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                      Quantité minimale avant alerte (unités)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      value={seuilStockFaible}
                      onChange={(e) => setSeuilStockFaible(Number(e.target.value))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                    />
                  </div>
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-center min-w-[80px]">
                    <span className="text-2xl font-black text-amber-400">{seuilStockFaible}</span>
                    <p className="text-[10px] text-slate-400 mt-0.5">unités</p>
                  </div>
                </div>
                <p className="text-xs text-slate-400">
                  Une notification SMS/Email sera envoyée automatiquement lorsqu&apos;un article passe sous ce seuil.
                </p>
              </div>

              {/* Alertes de créances */}
              <div className="p-5 rounded-2xl border border-slate-700 space-y-4">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-amber-400" />
                  <span>Alertes des factures en retard</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                      Factures impayées après (jours)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={alerteImpayeJours}
                      onChange={(e) => setAlerteImpayeJours(Number(e.target.value))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                      Acomptes « Commencer » après (jours)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={alerteAcompteJours}
                      onChange={(e) => setAlerteAcompteJours(Number(e.target.value))}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                    />
                  </div>
                </div>
                <p className="text-xs text-slate-400">
                  Ces délais alimentent les alertes de la page « Impayé ». Les deux valeurs sont actuellement à 30 jours.
                </p>
              </div>

              {/* Devise */}
              <div className="p-5 rounded-2xl border border-slate-700 space-y-4">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <DollarSign className="w-4 h-4 text-amber-400" />
                  <span>Devise &amp; Monnaie</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 mb-1">Code devise (ex : GNF, USD, EUR)</label>
                    <input
                      type="text"
                      value={devise}
                      onChange={(e) => setDevise(e.target.value.toUpperCase())}
                      maxLength={5}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                      placeholder="GNF"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 mb-1">Symbole affiché (ex : GNF, $, €)</label>
                    <input
                      type="text"
                      value={symboleDevise}
                      onChange={(e) => setSymboleDevise(e.target.value)}
                      maxLength={6}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                      placeholder="GNF"
                    />
                  </div>
                </div>

                {/* TVA */}
                <div className="pt-2 space-y-3">
                  <ToggleSwitch
                    checked={tvaActive}
                    onChange={setTvaActive}
                    label="Activer la TVA sur les ventes"
                    description="Affiche et calcule la TVA sur les factures POS et boutique en ligne"
                    icon={DollarSign}
                    colorClass="bg-emerald-500"
                  />
                  {tvaActive && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-400 mb-1">Taux de TVA (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={tvaTaux}
                        onChange={(e) => setTvaTaux(Number(e.target.value))}
                        className="w-48 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Ajustement des prix par boutique (vitrine / commandes en ligne) */}
              <div className="p-5 rounded-2xl border border-amber-500/20 bg-amber-500/5 space-y-4">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <DollarSign className="w-4 h-4 text-amber-400" />
                  <span>Ajustement des prix — Boutique en ligne</span>
                </h3>
                <p className="text-xs text-slate-400">
                  Pour chaque boutique, définissez deux seuils de prix et trois pourcentages (par pas de 5 %) : prix minimal pour les produits peu coûteux, prix normal pour les produits intermédiaires et prix maximal pour les produits les plus chers. Une même boutique peut utiliser les trois à la fois. Les prix internes (POS, ventes, factures internes) restent inchangés.
                </p>
                {boutiques.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">Aucune boutique disponible pour le moment.</p>
                ) : (
                  <div className="space-y-3">
                    {boutiques.map((boutique) => {
                      const config = boutiquePriceAdjustments[String(boutique.id)] ?? DEFAULT_BOUTIQUE_PRICE_CONFIG;
                      const seuilsInvalides =
                        config.minThreshold > 0 &&
                        config.maxThreshold > 0 &&
                        config.maxThreshold <= config.minThreshold;
                      const formatPct = (percent: number) =>
                        percent === 0 ? '0 %' : percent > 0 ? `+${percent} %` : `${percent} %`;
                      const plageMin =
                        config.minThreshold > 0
                          ? `≤ ${formatCurrency(config.minThreshold)}`
                          : 'seuil minimal non défini';
                      const plageMax =
                        config.maxThreshold > 0
                          ? `≥ ${formatCurrency(config.maxThreshold)}`
                          : 'seuil maximal non défini';
                      const plageNormale =
                        config.minThreshold > 0 && config.maxThreshold > 0
                          ? `entre ${formatCurrency(config.minThreshold)} et ${formatCurrency(config.maxThreshold)}`
                          : config.minThreshold > 0
                            ? `> ${formatCurrency(config.minThreshold)}`
                            : config.maxThreshold > 0
                              ? `< ${formatCurrency(config.maxThreshold)}`
                              : 'tous les produits';
                      const exemplePrix = 100000;
                      const exempleAjuste = applyBoutiqueMarkup(
                        exemplePrix,
                        resolveBoutiqueAdjustmentPercent(config, exemplePrix)
                      );
                      return (
                        <div
                          key={boutique.id}
                          className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 space-y-4"
                        >
                          <div>
                            <p className="text-sm font-bold text-white truncate">{boutique.nom}</p>
                            {boutique.ville && (
                              <p className="text-[11px] text-slate-400">{boutique.ville}</p>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {/* Fourchette prix minimal */}
                            <div className="p-3 rounded-lg bg-slate-950/50 border border-slate-800 space-y-2">
                              <p className="text-xs font-bold text-amber-400">Prix minimal</p>
                              <div>
                                <label className="block text-[11px] text-slate-400 mb-1">
                                  Seuil (GNF) — produits ≤ ce prix
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step={1000}
                                  value={config.minThreshold || ''}
                                  placeholder="Ex : 50 000"
                                  onChange={(e) =>
                                    updateBoutiquePriceConfig(boutique.id, {
                                      minThreshold: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-400 mb-1">
                                  Pourcentage appliqué
                                </label>
                                <select
                                  value={config.minPercent}
                                  onChange={(e) =>
                                    updateBoutiquePriceConfig(boutique.id, {
                                      minPercent: Number(e.target.value),
                                    })
                                  }
                                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                                >
                                  {BOUTIQUE_ADJUSTMENT_OPTIONS.map((percent) => (
                                    <option key={percent} value={percent}>
                                      {percent === 0 ? '0 % — prix normal' : percent > 0 ? `+${percent} %` : `${percent} %`}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <p className="text-[10px] text-slate-500">Produits {plageMin}</p>
                            </div>

                            {/* Fourchette prix normal */}
                            <div className="p-3 rounded-lg bg-slate-950/50 border border-slate-800 space-y-2">
                              <p className="text-xs font-bold text-emerald-400">Prix normal</p>
                              <div>
                                <label className="block text-[11px] text-slate-400 mb-1">
                                  Pourcentage appliqué
                                </label>
                                <select
                                  value={config.normalPercent}
                                  onChange={(e) =>
                                    updateBoutiquePriceConfig(boutique.id, {
                                      normalPercent: Number(e.target.value),
                                    })
                                  }
                                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                                >
                                  {BOUTIQUE_ADJUSTMENT_OPTIONS.map((percent) => (
                                    <option key={percent} value={percent}>
                                      {percent === 0 ? '0 % — prix normal' : percent > 0 ? `+${percent} %` : `${percent} %`}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <p className="text-[10px] text-slate-500">Produits {plageNormale}</p>
                            </div>

                            {/* Fourchette prix maximal */}
                            <div className="p-3 rounded-lg bg-slate-950/50 border border-slate-800 space-y-2">
                              <p className="text-xs font-bold text-amber-400">Prix maximal</p>
                              <div>
                                <label className="block text-[11px] text-slate-400 mb-1">
                                  Seuil (GNF) — produits ≥ ce prix
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step={1000}
                                  value={config.maxThreshold || ''}
                                  placeholder="Ex : 150 000"
                                  onChange={(e) =>
                                    updateBoutiquePriceConfig(boutique.id, {
                                      maxThreshold: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-400 mb-1">
                                  Pourcentage appliqué
                                </label>
                                <select
                                  value={config.maxPercent}
                                  onChange={(e) =>
                                    updateBoutiquePriceConfig(boutique.id, {
                                      maxPercent: Number(e.target.value),
                                    })
                                  }
                                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                                >
                                  {BOUTIQUE_ADJUSTMENT_OPTIONS.map((percent) => (
                                    <option key={percent} value={percent}>
                                      {percent === 0 ? '0 % — prix normal' : percent > 0 ? `+${percent} %` : `${percent} %`}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <p className="text-[10px] text-slate-500">Produits {plageMax}</p>
                            </div>
                          </div>

                          <div className="p-2.5 rounded-lg bg-slate-950/60 border border-slate-800 text-[11px] text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                            <span>
                              Prix min ({plageMin}) : <strong className="text-amber-400">{formatPct(config.minPercent)}</strong>
                            </span>
                            <span>
                              Prix normal ({plageNormale}) : <strong className="text-amber-400">{formatPct(config.normalPercent)}</strong>
                            </span>
                            <span>
                              Prix max ({plageMax}) : <strong className="text-amber-400">{formatPct(config.maxPercent)}</strong>
                            </span>
                          </div>

                          {seuilsInvalides && (
                            <p className="text-[11px] text-rose-400">
                              Le seuil du prix maximal doit être supérieur au seuil du prix minimal (ils seront remis dans l&apos;ordre à l&apos;enregistrement).
                            </p>
                          )}

                          <p className="text-[11px] text-slate-400">
                            Exemple pour un produit à 100 000 GNF : prix affiché dans cette boutique à{' '}
                            <strong className="text-amber-400">{formatCurrency(exempleAjuste)}</strong>.
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
                <p className="text-[11px] text-slate-400">
                  L&apos;ajustement s&apos;applique uniquement à la vitrine et aux commandes en ligne. Si aucun seuil n&apos;est renseigné, le pourcentage « prix normal » s&apos;applique à tous les produits de la boutique. Une baisse est limitée à -100 % afin que le prix affiché ne soit jamais négatif.
                </p>
              </div>

              <button
                type="submit"
                disabled={savingCommerce}
                className="px-6 py-2.5 rounded-xl ui-btn-primary font-bold text-sm inline-flex items-center gap-2 transition-all"
              >
                {savingCommerce ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Enregistrer Stock &amp; Commerce</span>
              </button>
            </form>
          </section>

          {/* ════════════════════════════════════════════════════════════════════
              SECTION 5 : SÉCURITÉ (ADMIN)
          ═══════════════════════════════════════════════════════════════════ */}
          <section hidden={activeMenu !== 'utilisateurs'} className="glass-card rounded-3xl p-6 sm:p-8">
            <SectionHeader
              icon={Shield}
              title="Sécurité & Accès"
              subtitle="Paramétrez les règles de connexion et la durée des sessions utilisateurs."
              badge="Admin"
            />

            <form onSubmit={handleSaveSecurity} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="p-5 rounded-2xl border border-slate-700 space-y-3">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-amber-400" />
                    <h3 className="text-sm font-bold text-white">Tentatives de connexion</h3>
                  </div>
                  <p className="text-xs text-slate-400">
                    Nombre maximum d&apos;essais autorisés avant le blocage temporaire d&apos;un compte
                  </p>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={tentativesConnexionMax}
                      onChange={(e) => setTentativesConnexionMax(Number(e.target.value))}
                      className="w-24 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all text-center font-bold text-lg"
                    />
                    <span className="text-sm text-slate-400">tentatives max</span>
                  </div>
                </div>

                <div className="p-5 rounded-2xl border border-slate-700 space-y-3">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-amber-400" />
                    <h3 className="text-sm font-bold text-white">Durée de session</h3>
                  </div>
                  <p className="text-xs text-slate-400">
                    Durée en heures avant expiration automatique de la session de l&apos;utilisateur.
                  </p>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={1}
                      max={72}
                      value={dureeSessionHeures}
                      onChange={(e) => setDureeSessionHeures(Number(e.target.value))}
                      className="w-24 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all text-center font-bold text-lg"
                    />
                    <span className="text-sm text-slate-400">heures</span>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200 leading-relaxed flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Ces paramètres sont indicatifs et permettent de configurer les règles de sécurité.
                  La mise en application complète nécessite une intégration côté serveur (middleware d&apos;authentification).
                </span>
              </div>

              <button
                type="submit"
                disabled={savingSecurity}
                className="px-6 py-2.5 rounded-xl ui-btn-primary font-bold text-sm inline-flex items-center gap-2 transition-all"
              >
                {savingSecurity ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Enregistrer les paramètres de sécurité</span>
              </button>
            </form>
          </section>

          {/* ════════════════════════════════════════════════════════════════════
              SECTION 6 (BIS) : ADMINISTRATION — Boutiques & Utilisateurs
          ═══════════════════════════════════════════════════════════════════ */}
          <section hidden={activeMenu !== 'boutiques'}>
            {activeMenu === 'boutiques' && <PointsDeVentePage />}
          </section>

          <section hidden={activeMenu !== 'utilisateurs'}>
            {activeMenu === 'utilisateurs' && <UsersPage />}
          </section>

          {/* ════════════════════════════════════════════════════════════════════
              SECTION 6 : PROFIL ADMIN & MOT DE PASSE
          ═══════════════════════════════════════════════════════════════════ */}
          <section hidden={activeMenu !== 'profil'} className="glass-card rounded-3xl p-6 sm:p-8 space-y-6">
            <SectionHeader
              icon={User}
              title="Mon Profil & Sécurité"
              subtitle="Consultez vos informations de compte et modifiez votre mot de passe d'accès."
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Nom complet</span>
                <span className="text-sm font-bold text-white mt-1 block">{user?.nom || 'Administrateur'}</span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Identifiant (Login)</span>
                <span className="text-sm font-bold text-amber-400 mt-1 block">@{user?.login || 'admin'}</span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Rôle</span>
                <span className="text-sm font-bold text-emerald-400 mt-1 block">👑 Admin Global</span>
              </div>
            </div>

            <form onSubmit={handleChangePassword} className="pt-4 border-t border-slate-800 space-y-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400" />
                <span>Modifier mon Mot de Passe</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Nouveau mot de passe</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Au moins 4 caractères..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all placeholder:text-slate-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-400 mb-1">Confirmer le nouveau mot de passe</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Répétez le mot de passe..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 transition-all placeholder:text-slate-600"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={changingPassword || !newPassword}
                className="px-6 py-2.5 rounded-xl ui-btn-primary disabled:opacity-50 font-bold text-sm inline-flex items-center gap-2 transition-all"
              >
                {changingPassword ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>Mettre à jour le mot de passe</span>
              </button>
            </form>
          </section>
        </>
      ) : (
        /* ════════════════════════════════════════════════════════════════════
            VUE VENDEUR : identité en lecture seule + PAS de modification mdp
        ═══════════════════════════════════════════════════════════════════ */
        <>
          {/* Identité en lecture seule */}
          <section hidden={activeMenu !== 'identite'} className="glass-card rounded-3xl p-6 space-y-4 border border-slate-800">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-2xl bg-slate-800 text-amber-400 border border-slate-700">
                <Info className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Identité de l&apos;Entreprise</h2>
                <p className="text-xs text-slate-400">
                  Le logo et les coordonnées officielles sont gérés exclusivement par la Direction Générale.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
              <div className="w-14 h-14 rounded-2xl overflow-hidden border border-amber-500/30 p-0.5 bg-black">
                <img
                  src={settings.logoUrl || '/img/logo.jpg'}
                  alt="Logo Officiel"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = '/img/logo.jpg';
                  }}
                  className="w-full h-full object-cover rounded-xl"
                />
              </div>
              <div>
                <p className="font-bold text-white text-sm">{settings.companyName || 'ETSGFC'}</p>
                <p className="text-xs text-amber-400">{settings.telephone}</p>
                <p className="text-[11px] text-slate-400">{settings.adresse}</p>
              </div>
            </div>
          </section>

          {/* Profil vendeur — lecture seule, sans modification de mdp */}
          <section hidden={activeMenu !== 'profil'} className="glass-card rounded-3xl p-6 sm:p-8 space-y-4">
            <SectionHeader
              icon={User}
              title="Mon Profil"
              subtitle="Informations de votre compte utilisateur. Pour toute modification, contactez l'administrateur."
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Nom complet</span>
                <span className="text-sm font-bold text-white mt-1 block">{user?.nom || 'Vendeur'}</span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Identifiant (Login)</span>
                <span className="text-sm font-bold text-amber-400 mt-1 block">@{user?.login || 'login'}</span>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800">
                <span className="text-[10px] text-slate-400 block uppercase font-bold">Boutique affectée</span>
                <span className="text-sm font-bold text-emerald-400 mt-1 block">{user?.pointVenteNom || 'Non affecté'}</span>
              </div>
            </div>

            {/* Message d'information pour le vendeur */}
            <div className="p-4 rounded-2xl bg-slate-800/50 border border-slate-700 flex items-start gap-3">
              <Lock className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-slate-300">Modification du mot de passe</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  La modification du mot de passe est réservée à l&apos;administrateur. Contactez la Direction Générale ETSGFC si vous souhaitez changer votre mot de passe d&apos;accès.
                </p>
              </div>
            </div>
          </section>
        </>
      )}
        </div>
      </div>
    </div>
  );
}
