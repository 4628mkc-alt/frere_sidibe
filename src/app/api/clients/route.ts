import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('q') || '';

    const avecAchats = searchParams.get('avecAchats') === 'true';
    const simple = searchParams.get('simple') === 'true' || searchParams.get('simple') === '1';
    const pointVenteId = searchParams.get('pointVenteId');
    const pvId = pointVenteId && !isNaN(parseInt(pointVenteId)) ? parseInt(pointVenteId) : undefined;

    const whereClause: Record<string, unknown> = {};

    // Filtre par boutique : ne montrer que les clients ayant au moins une vente dans cette boutique
    if (pvId) {
      whereClause.ventes = {
        some: { pointVenteId: pvId },
      };
    }

    if (search) {
      whereClause.OR = [
        { nom: { contains: search } },
        { telephone: { contains: search } },
        { codeClient: { contains: search } },
        { ville: { contains: search } },
      ];
    }

    if (avecAchats || pvId) {
      // Garde aussi le filtre ventes si avecAchats ou boutique spécifique
      if (!whereClause.ventes) {
        whereClause.ventes = {
          some: {},
        };
      }
    }

    if (simple) {
      const clientsSimples = await prisma.client.findMany({
        where: whereClause,
        select: {
          id: true,
          nom: true,
          telephone: true,
          soldeDette: true,
          ville: true,
          codeClient: true,
        },
        orderBy: { nom: 'asc' },
        take: 1000,
      });

      return NextResponse.json({
        success: true,
        clients: clientsSimples,
      });
    }

    const clients = await prisma.client.findMany({
      where: whereClause,
      include: {
        ventes: {
          where: pvId ? { pointVenteId: pvId } : undefined,
          include: {
            pointVente: { select: { id: true, nom: true, ville: true, adresse: true, telephone: true, codeBoutique: true } },
            factures: {
              include: {
                lignes: true,
              },
            },
            lignes: true,
          },
        },
      },
      orderBy: { nom: 'asc' },
      take: 200,
    });

    return NextResponse.json({
      success: true,
      clients,
    });
  } catch (error) {
    console.error('Erreur API Clients:', error);
    return NextResponse.json({ success: false, error: 'Erreur chargement clients' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const idParam = searchParams.get('id');
    let id = idParam ? parseInt(idParam) : null;

    if (!id) {
      try {
        const body = await request.json();
        if (body?.id) id = parseInt(String(body.id));
      } catch {
        // ignore
      }
    }

    if (!id || isNaN(id)) {
      return NextResponse.json({ success: false, error: 'ID du client requis' }, { status: 400 });
    }

    const clientId = id;

    const client = await prisma.client.findUnique({
      where: { id: clientId },
      select: {
        id: true,
        nom: true,
        soldeDette: true,
        _count: { select: { ventes: true, paiements: true } },
      },
    });

    if (!client) {
      return NextResponse.json({ success: false, error: 'Client introuvable' }, { status: 404 });
    }

    // Sécurité financière : on empêche la suppression d'un client qui doit encore de l'argent.
    if (client.soldeDette > 0.01) {
      return NextResponse.json(
        {
          success: false,
          error: `Ce client a une dette en cours de ${client.soldeDette.toFixed(0)} GNF. Réglez-la avant de le supprimer.`,
          soldeDette: client.soldeDette,
        },
        { status: 400 }
      );
    }

    await prisma.$transaction(async (tx) => {
      // Conserver l'historique comptable : on détache les ventes du client au lieu de les supprimer.
      await tx.vente.updateMany({
        where: { clientId },
        data: { clientId: null },
      });

      // Les paiements de dette liés au client peuvent être supprimés (ils ne sont plus rattachables).
      await tx.paiementDette.deleteMany({
        where: { clientId },
      });

      await tx.client.delete({
        where: { id: clientId },
      });
    }, {
      maxWait: 20000,
      timeout: 45000,
    });

    return NextResponse.json({
      success: true,
      message: `Le client ${client.nom} a été supprimé. Ses ${client._count.ventes} vente(s) et factures sont conservées dans l'historique.`,
    });
  } catch (error) {
    console.error('Erreur API Clients DELETE:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la suppression du client' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { nom, telephone, email, adresse, ville, limiteCredit = 0 } = body;

    if (!nom) {
      return NextResponse.json({ success: false, error: 'Le nom du client est obligatoire' }, { status: 400 });
    }

    const codeClient = `CLI-${Date.now().toString().slice(-6)}`;

    const client = await prisma.client.create({
      data: {
        nom,
        codeClient,
        telephone: telephone || '',
        email: email || '',
        adresse: adresse || '',
        ville: ville || 'Kankan',
        limiteCredit: parseFloat(String(limiteCredit)) || 0,
        soldeDette: 0,
      },
    });

    return NextResponse.json({ success: true, client });
  } catch (error) {
    console.error('Erreur création client:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la création du client' }, { status: 500 });
  }
}