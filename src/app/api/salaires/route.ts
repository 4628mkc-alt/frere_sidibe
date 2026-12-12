import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
  buildSalaireJustificatif,
  buildSalaireMotif,
  getAvailablePayrollYears,
  getCurrentPayrollPeriod,
  parseSalaireMetadata,
  toMoisKey,
} from '@/lib/payrollUtils';

function resolvePeriodParams(body: {
  mois?: unknown;
  annee?: unknown;
  moisNum?: unknown;
}): { annee: number; moisNum: number; moisKey: string } {
  const current = getCurrentPayrollPeriod();
  const rawMois = typeof body.mois === 'string' ? body.mois.trim() : '';
  let annee = body.annee !== undefined ? parseInt(String(body.annee), 10) : NaN;
  let moisNum = body.moisNum !== undefined ? parseInt(String(body.moisNum), 10) : NaN;

  if (/^\d{4}-\d{1,2}$/.test(rawMois)) {
    const [y, m] = rawMois.split('-').map(Number);
    if (y >= 2000 && m >= 1 && m <= 12) {
      if (isNaN(annee)) annee = y;
      if (isNaN(moisNum)) moisNum = m;
    }
  }

  const finalYear = !isNaN(annee) && annee >= 2000 ? annee : current.year;
  const finalMonth = !isNaN(moisNum) && moisNum >= 1 && moisNum <= 12 ? moisNum : current.month;
  return {
    annee: finalYear,
    moisNum: finalMonth,
    moisKey: toMoisKey(finalYear, finalMonth),
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const pointVenteId = searchParams.get('pointVenteId');
    const utilisateurId = searchParams.get('utilisateurId');
    const moisParam = searchParams.get('mois'); // ex: 2026-12 ou 12
    const anneeParam = searchParams.get('annee'); // ex: 2026

    const pvId = pointVenteId ? parseInt(pointVenteId, 10) : undefined;
    const uId = utilisateurId ? parseInt(utilisateurId, 10) : undefined;

    const whereClause: Record<string, unknown> = {
      categorie: 'SALAIRE',
    };

    if (pvId && !isNaN(pvId)) whereClause.pointDeVenteId = pvId;
    if (uId && !isNaN(uId)) whereClause.utilisateurId = uId;

    const rawSalaires = await prisma.depense.findMany({
      where: whereClause,
      include: {
        pointDeVente: { select: { id: true, nom: true, codeBoutique: true, ville: true } },
        utilisateur: { select: { id: true, nom: true, role: true, telephone: true } },
      },
      orderBy: [{ dateDepense: 'desc' }, { id: 'desc' }],
      take: 300,
    });

    const enrichedAll = rawSalaires.map((s) => ({
      ...s,
      details: parseSalaireMetadata(s),
    }));

    const existingYears = enrichedAll.map((s) => s.details.annee);
    const now = new Date();
    const currentPeriod = getCurrentPayrollPeriod(now);
    const availableYears = getAvailablePayrollYears(now, existingYears);

    // Filtrage précis sur la période concernée (mois/année du bulletin)
    const targetYear = anneeParam ? parseInt(anneeParam, 10) : null;
    const salaires = enrichedAll.filter((s) => {
      if (targetYear && !isNaN(targetYear) && s.details.annee !== targetYear) {
        return false;
      }
      if (moisParam) {
        if (/^\d{4}-\d{1,2}$/.test(moisParam)) {
          const [y, m] = moisParam.split('-').map(Number);
          return s.details.moisKey === toMoisKey(y, m);
        }
        const mNum = parseInt(moisParam, 10);
        if (!isNaN(mNum) && s.details.moisNum !== mNum) {
          return false;
        }
      }
      return true;
    });

    // Sellers & managers list
    const vendeurs = await prisma.user.findMany({
      where: {
        active: true,
        role: { in: ['VENDEUR', 'GERANT'] },
      },
      include: {
        pointVenteDefaut: { select: { id: true, nom: true, codeBoutique: true } },
      },
      orderBy: { nom: 'asc' },
    });

    const pointsDeVente = await prisma.pointDeVente.findMany({
      where: { active: true },
      select: { id: true, nom: true, codeBoutique: true, ville: true },
      orderBy: { nom: 'asc' },
    });

    const totalMontant = salaires.reduce((sum, s) => sum + s.montant, 0);

    return NextResponse.json({
      success: true,
      salaires,
      vendeurs,
      pointsDeVente,
      totalMontant,
      nbPaiements: salaires.length,
      currentPeriod,
      availableYears,
    });
  } catch (error) {
    console.error('Erreur API Salaires GET:', error);
    return NextResponse.json({ success: false, error: 'Erreur chargement des salaires' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      utilisateurId,
      pointDeVenteId,
      salaireBase,
      prime = 0,
      deductions = 0,
      modePaiement = 'ESPECES',
      beneficiaire,
      notes,
    } = body;

    if (!utilisateurId || !pointDeVenteId || !salaireBase) {
      return NextResponse.json(
        { success: false, error: 'Vendeur, boutique et montant de base sont obligatoires' },
        { status: 400 }
      );
    }

    const uId = parseInt(String(utilisateurId), 10);
    const pvId = parseInt(String(pointDeVenteId), 10);
    const base = parseFloat(String(salaireBase)) || 0;
    const p = Math.max(0, parseFloat(String(prime)) || 0);
    const d = Math.max(0, parseFloat(String(deductions)) || 0);

    if (isNaN(uId) || isNaN(pvId) || base <= 0) {
      return NextResponse.json(
        { success: false, error: 'Données invalides pour le bulletin de paie' },
        { status: 400 }
      );
    }

    const { annee, moisNum, moisKey } = resolvePeriodParams(body);
    const montantNet = Math.max(0, base + p - d);

    let resolvedBeneficiaire = typeof beneficiaire === 'string' ? beneficiaire.trim() : '';
    if (!resolvedBeneficiaire) {
      const userRec = await prisma.user.findUnique({
        where: { id: uId },
        select: { nom: true },
      });
      resolvedBeneficiaire = userRec?.nom || '';
    }

    const motif = buildSalaireMotif({
      annee,
      moisNum,
      salaireBase: base,
      prime: p,
      deductions: d,
      notes: typeof notes === 'string' ? notes : '',
    });

    const justificatif = buildSalaireJustificatif({
      moisKey,
      annee,
      moisNum,
      salaireBase: base,
      prime: p,
      deductions: d,
      notes: typeof notes === 'string' ? notes : '',
    });

    const depense = await prisma.depense.create({
      data: {
        pointDeVenteId: pvId,
        utilisateurId: uId,
        categorie: 'SALAIRE',
        motif,
        montant: montantNet,
        modePaiement: modePaiement || 'ESPECES',
        beneficiaire: resolvedBeneficiaire || null,
        justificatif,
      },
      include: {
        pointDeVente: { select: { id: true, nom: true, codeBoutique: true, ville: true } },
        utilisateur: { select: { id: true, nom: true, role: true, telephone: true } },
      },
    });

    return NextResponse.json({
      success: true,
      salaire: {
        ...depense,
        details: parseSalaireMetadata(depense),
      },
    });
  } catch (error) {
    console.error('Erreur API Salaires POST:', error);
    return NextResponse.json({ success: false, error: 'Erreur enregistrement salaire' }, { status: 500 });
  }
}
