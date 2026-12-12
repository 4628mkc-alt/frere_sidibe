import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
  buildSalaireJustificatif,
  buildSalaireMotif,
  getCurrentPayrollPeriod,
  parseSalaireMetadata,
  toMoisKey,
} from '@/lib/payrollUtils';

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const salaryId = parseInt(id, 10);

    if (isNaN(salaryId)) {
      return NextResponse.json({ success: false, error: 'ID bulletin invalide' }, { status: 400 });
    }

    const existing = await prisma.depense.findFirst({
      where: { id: salaryId, categorie: 'SALAIRE' },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Bulletin de paie introuvable' }, { status: 404 });
    }

    const body = await req.json();
    const {
      utilisateurId,
      pointDeVenteId,
      mois,
      annee,
      moisNum,
      salaireBase,
      prime = 0,
      deductions = 0,
      modePaiement,
      beneficiaire,
      notes,
    } = body;

    const uId = utilisateurId !== undefined ? parseInt(String(utilisateurId), 10) : existing.utilisateurId;
    const pvId = pointDeVenteId !== undefined ? parseInt(String(pointDeVenteId), 10) : existing.pointDeVenteId;
    const base = parseFloat(String(salaireBase)) || 0;
    const p = Math.max(0, parseFloat(String(prime)) || 0);
    const d = Math.max(0, parseFloat(String(deductions)) || 0);

    if (!uId || isNaN(uId) || !pvId || isNaN(pvId) || base <= 0) {
      return NextResponse.json(
        { success: false, error: 'Vendeur, boutique et salaire de base valide sont obligatoires' },
        { status: 400 }
      );
    }

    const current = getCurrentPayrollPeriod();
    let targetYear = annee !== undefined ? parseInt(String(annee), 10) : NaN;
    let targetMonth = moisNum !== undefined ? parseInt(String(moisNum), 10) : NaN;

    if (typeof mois === 'string' && /^\d{4}-\d{1,2}$/.test(mois.trim())) {
      const [y, m] = mois.trim().split('-').map(Number);
      if (y >= 2000 && m >= 1 && m <= 12) {
        if (isNaN(targetYear)) targetYear = y;
        if (isNaN(targetMonth)) targetMonth = m;
      }
    }

    const prevDetails = parseSalaireMetadata(existing);
    const finalYear = !isNaN(targetYear) && targetYear >= 2000 ? targetYear : prevDetails.annee || current.year;
    const finalMonth =
      !isNaN(targetMonth) && targetMonth >= 1 && targetMonth <= 12 ? targetMonth : prevDetails.moisNum || current.month;
    const moisKey = toMoisKey(finalYear, finalMonth);
    const montantNet = Math.max(0, base + p - d);

    let resolvedBeneficiaire = typeof beneficiaire === 'string' ? beneficiaire.trim() : '';
    if (!resolvedBeneficiaire) {
      const userRec = await prisma.user.findUnique({
        where: { id: uId },
        select: { nom: true },
      });
      resolvedBeneficiaire = userRec?.nom || existing.beneficiaire || '';
    }

    const cleanNotes = typeof notes === 'string' ? notes.trim() : prevDetails.notes;
    const motif = buildSalaireMotif({
      annee: finalYear,
      moisNum: finalMonth,
      salaireBase: base,
      prime: p,
      deductions: d,
      notes: cleanNotes,
    });

    const justificatif = buildSalaireJustificatif({
      moisKey,
      annee: finalYear,
      moisNum: finalMonth,
      salaireBase: base,
      prime: p,
      deductions: d,
      notes: cleanNotes,
    });

    const updated = await prisma.depense.update({
      where: { id: salaryId },
      data: {
        pointDeVenteId: pvId,
        utilisateurId: uId,
        motif,
        montant: montantNet,
        modePaiement: modePaiement || existing.modePaiement || 'ESPECES',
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
        ...updated,
        details: parseSalaireMetadata(updated),
      },
    });
  } catch (error) {
    console.error('Erreur API Salaires PUT:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la modification du bulletin' }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const salaryId = parseInt(id, 10);

    if (isNaN(salaryId)) {
      return NextResponse.json({ success: false, error: 'ID bulletin invalide' }, { status: 400 });
    }

    const existing = await prisma.depense.findFirst({
      where: { id: salaryId, categorie: 'SALAIRE' },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: 'Bulletin de paie introuvable' }, { status: 404 });
    }

    await prisma.depense.delete({
      where: { id: salaryId },
    });

    return NextResponse.json({
      success: true,
      message: 'Bulletin de paie supprimé avec succès.',
    });
  } catch (error) {
    console.error('Erreur API Salaires DELETE:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la suppression du bulletin' }, { status: 500 });
  }
}
