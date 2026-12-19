type SessionUser = {
  id: number;
  nom: string;
  login: string;
  role: string;
  profil?: string | null;
  ville?: string | null;
  telephone?: string | null;
  pointVenteId?: number | null;
  pointVenteDefaut?: {
    id: number;
    nom: string;
    ville?: string | null;
    adresse?: string | null;
    telephone?: string | null;
    codeBoutique?: string | null;
  } | null;
};

export function buildSessionData(user: SessionUser) {
  const boutiqueVille = user.pointVenteDefaut?.ville || user.ville || 'Guinée';
  const boutiqueAdresse = user.pointVenteDefaut?.adresse || '';
  const boutiqueTelephone = user.pointVenteDefaut?.telephone || user.telephone || '+224 622 30 87 39';

  return {
    id: user.id,
    nom: user.nom,
    login: user.login,
    role: user.role,
    profil: user.profil || (user.role === 'ADMIN' ? 'Administrateur Général' : 'Collaborateur'),
    ville: boutiqueVille,
    adresse: boutiqueAdresse,
    telephone: boutiqueTelephone,
    pointVenteId: user.pointVenteId || user.pointVenteDefaut?.id || 1,
    pointVenteNom: user.pointVenteDefaut?.nom || 'Boutique Principale',
    pointVenteCode: user.pointVenteDefaut?.codeBoutique || 'BP-01',
    boutiqueVille,
    boutiqueAdresse,
    boutiqueTelephone,
  };
}
