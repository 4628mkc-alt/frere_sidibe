import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

// Ajoute ou retire plusieurs utilisateurs d'une boutique en une seule requête.
// Les administrateurs globaux (ADMIN) ne sont jamais rattachés à une boutique.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const pointVenteId = parseInt(String(body?.pointVenteId ?? ''));
    const action = String(body?.action ?? '').toUpperCase();
    const userIds: number[] = Array.isArray(body?.userIds)
      ? body.userIds.map((id: unknown) => parseInt(String(id))).filter((id: number) => !isNaN(id))
      : [];

    if (!pointVenteId || isNaN(pointVenteId)) {
      return NextResponse.json({ success: false, error: 'Boutique requise' }, { status: 400 });
    }
    if (!['AJOUTER', 'RETIRER'].includes(action)) {
      return NextResponse.json({ success: false, error: 'Action invalide' }, { status: 400 });
    }
    if (userIds.length === 0) {
      return NextResponse.json({ success: false, error: 'Sélectionnez au moins un utilisateur' }, { status: 400 });
    }

    const pdv = await prisma.pointDeVente.findUnique({
      where: { id: pointVenteId },
      select: { id: true, nom: true },
    });
    if (!pdv) {
      return NextResponse.json({ success: false, error: 'Boutique introuvable' }, { status: 404 });
    }

    const result = await prisma.user.updateMany({
      where: {
        id: { in: userIds },
        role: { not: 'ADMIN' },
        ...(action === 'RETIRER' && { pointVenteId }),
      },
      data: { pointVenteId: action === 'AJOUTER' ? pointVenteId : null },
    });

    return NextResponse.json({
      success: true,
      count: result.count,
      message: `${result.count} utilisateur(s) ${action === 'AJOUTER' ? 'ajouté(s) à' : 'retiré(s) de'} ${pdv.nom}.`,
    });
  } catch (error) {
    console.error('Erreur API équipe boutique:', error);
    return NextResponse.json({ success: false, error: 'Erreur mise à jour de l\'équipe' }, { status: 500 });
  }
}
