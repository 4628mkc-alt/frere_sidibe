import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

function yearRange(annee: number) {
  return {
    gte: new Date(`${annee}-01-01T00:00:00.000Z`),
    lt: new Date(`${annee + 1}-01-01T00:00:00.000Z`),
  };
}

async function buildYearArchives(annee: number) {
  const boutiques = await prisma.pointDeVente.findMany({
    select: { id: true, nom: true, codeBoutique: true },
    orderBy: { id: 'asc' },
  });

  const [ventes, depenses, virements, mouvements] = await Promise.all([
    prisma.vente.findMany({
      where: { dateVente: yearRange(annee), statutPaiement: { not: 'SUPPRIMEE' } },
      select: { pointVenteId: true, total: true, montantPaye: true },
    }),
    prisma.depense.findMany({
      where: { dateDepense: yearRange(annee) },
      select: { pointDeVenteId: true, montant: true },
    }),
    prisma.clotureCaisse.findMany({
      where: { dateCloture: yearRange(annee), statut: { not: 'ANNULEE' } },
      select: { pointDeVenteId: true, soldeReel: true },
    }),
    prisma.stockMouvement.count({ where: { dateMouvement: yearRange(annee) } }),
  ]);

  const parBoutique = boutiques.map((b) => {
    const v = ventes.filter((x) => x.pointVenteId === b.id);
    const d = depenses.filter((x) => x.pointDeVenteId === b.id);
    const vir = virements.filter((x) => x.pointDeVenteId === b.id);
    return {
      boutiqueId: b.id,
      nom: b.nom,
      codeBoutique: b.codeBoutique,
      nombreVentes: v.length,
      chiffreAffaires: v.reduce((s, x) => s + x.total, 0),
      encaisse: v.reduce((s, x) => s + x.montantPaye, 0),
      depenses: d.reduce((s, x) => s + x.montant, 0),
      virements: vir.reduce((s, x) => s + x.soldeReel, 0),
    };
  });

  const global = {
    boutiqueId: 0,
    nom: 'Toutes les boutiques',
    codeBoutique: 'GLOBAL',
    nombreVentes: ventes.length,
    chiffreAffaires: ventes.reduce((s, x) => s + x.total, 0),
    encaisse: ventes.reduce((s, x) => s + x.montantPaye, 0),
    depenses: depenses.reduce((s, x) => s + x.montant, 0),
    virements: virements.reduce((s, x) => s + x.soldeReel, 0),
    mouvementsStock: mouvements,
  };

  const donnees = { annee, boutiques: [global, ...parBoutique] };
  const existant = await prisma.archiveAnnuelle.findFirst({
    where: { annee, pointVenteId: { equals: null } },
  });
  if (existant) {
    await prisma.archiveAnnuelle.update({ where: { id: existant.id }, data: { donnees } });
  } else {
    await prisma.archiveAnnuelle.create({ data: { annee, pointVenteId: null, donnees } });
  }
  return donnees;
}

async function ensurePreviousYears() {
  const currentYear = new Date().getFullYear();
  const premiereVente = await prisma.vente.findFirst({
    orderBy: { dateVente: 'asc' },
    select: { dateVente: true },
  });
  const premiereAnnee = premiereVente ? premiereVente.dateVente.getFullYear() : currentYear;

  for (let annee = Math.max(premiereAnnee, 2020); annee < currentYear; annee++) {
    const existe = await prisma.archiveAnnuelle.findFirst({
      where: { annee, pointVenteId: { equals: null } },
    });
    if (!existe) await buildYearArchives(annee);
  }
}

export async function GET() {
  try {
    await ensurePreviousYears();
    const archives = await prisma.archiveAnnuelle.findMany({
      where: { pointVenteId: null },
      orderBy: { annee: 'desc' },
    });
    return NextResponse.json({ success: true, archives });
  } catch (error) {
    console.error('Erreur API archives GET:', error);
    return NextResponse.json({ success: false, error: 'Erreur chargement archives' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const annee = Number(body?.annee);
    if (!Number.isFinite(annee) || annee < 2000 || annee > new Date().getFullYear()) {
      return NextResponse.json({ success: false, error: 'Année invalide' }, { status: 400 });
    }
    const donnees = await buildYearArchives(annee);
    return NextResponse.json({ success: true, donnees });
  } catch (error) {
    console.error('Erreur API archives POST:', error);
    return NextResponse.json({ success: false, error: 'Erreur création archive' }, { status: 500 });
  }
}
