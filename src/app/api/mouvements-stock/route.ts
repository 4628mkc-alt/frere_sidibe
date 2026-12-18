import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';

const TYPES_MOUVEMENT = [
  'VENTE',
  'ACHAT',
  'TRANSFERT_ENTRANT',
  'TRANSFERT_SORTANT',
  'AJUSTEMENT',
] as const;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const pointVenteParam = searchParams.get('pointVenteId');
    const pointVenteId =
      pointVenteParam && !isNaN(parseInt(pointVenteParam, 10))
        ? parseInt(pointVenteParam, 10)
        : null;
    const typeParam = searchParams.get('type') || '';
    const sens = searchParams.get('sens') || ''; // ENTREES | SORTIES
    const dateDebut = searchParams.get('dateDebut') || '';
    const dateFin = searchParams.get('dateFin') || '';
    const q = (searchParams.get('q') || '').trim();
    const limitRaw = parseInt(searchParams.get('limit') || '300', 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 1000) : 300;

    // Filtre de base : boutique + période (sert aussi aux statistiques globales)
    const baseWhere: Prisma.StockMouvementWhereInput = {};
    if (pointVenteId) {
      baseWhere.pointDeVenteId = pointVenteId;
    }
    if (dateDebut || dateFin) {
      const dateFilter: Prisma.DateTimeFilter = {};
      if (dateDebut) {
        const d = new Date(dateDebut);
        if (!isNaN(d.getTime())) dateFilter.gte = d;
      }
      if (dateFin) {
        const f = new Date(dateFin);
        if (!isNaN(f.getTime())) {
          f.setHours(23, 59, 59, 999);
          dateFilter.lte = f;
        }
      }
      if (Object.keys(dateFilter).length > 0) {
        baseWhere.dateMouvement = dateFilter;
      }
    }

    // Filtre de la liste (ajoute type, sens et recherche texte)
    const where: Prisma.StockMouvementWhereInput = { ...baseWhere };
    if (sens === 'ENTREES') {
      where.quantite = { gt: 0 };
    } else if (sens === 'SORTIES') {
      where.quantite = { lt: 0 };
    }
    if (typeParam && (TYPES_MOUVEMENT as readonly string[]).includes(typeParam)) {
      where.typeMouvement = typeParam;
    }
    if (q) {
      where.OR = [
        { variante: { produit: { nom: { contains: q, mode: 'insensitive' } } } },
        { variante: { produit: { ref: { contains: q, mode: 'insensitive' } } } },
        { variante: { reference: { contains: q, mode: 'insensitive' } } },
        { referenceDoc: { contains: q, mode: 'insensitive' } },
        { motif: { contains: q, mode: 'insensitive' } },
        { pointDeVente: { nom: { contains: q, mode: 'insensitive' } } },
        { pointDeVente: { codeBoutique: { contains: q, mode: 'insensitive' } } },
        { utilisateur: { nom: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [
      entreesAgg,
      sortiesAgg,
      totalBase,
      filteredTotal,
      mouvements,
      pointsDeVente,
    ] = await Promise.all([
      prisma.stockMouvement.aggregate({
        where: { ...baseWhere, quantite: { gt: 0 } },
        _sum: { quantite: true },
        _count: { _all: true },
      }),
      prisma.stockMouvement.aggregate({
        where: { ...baseWhere, quantite: { lt: 0 } },
        _sum: { quantite: true },
        _count: { _all: true },
      }),
      prisma.stockMouvement.count({ where: baseWhere }),
      prisma.stockMouvement.count({ where }),
      prisma.stockMouvement.findMany({
        where,
        orderBy: [{ dateMouvement: 'desc' }, { id: 'desc' }],
        take: limit,
        select: {
          id: true,
          typeMouvement: true,
          quantite: true,
          stockAvant: true,
          stockApres: true,
          motif: true,
          referenceDoc: true,
          dateMouvement: true,
          variante: {
            select: {
              id: true,
              taille: true,
              couleur: true,
              reference: true,
              prix: true,
              produit: {
                select: {
                  id: true,
                  nom: true,
                  ref: true,
                  categorieNom: true,
                },
              },
            },
          },
          pointDeVente: {
            select: {
              id: true,
              nom: true,
              codeBoutique: true,
              ville: true,
            },
          },
          utilisateur: {
            select: {
              id: true,
              nom: true,
              role: true,
            },
          },
        },
      }),
      prisma.pointDeVente.findMany({
        where: { active: true },
        select: { id: true, nom: true, codeBoutique: true, ville: true },
        orderBy: { id: 'asc' },
      }),
    ]);

    const entrees = entreesAgg._sum.quantite || 0;
    const sorties = sortiesAgg._sum.quantite || 0; // valeur négative

    return NextResponse.json({
      success: true,
      mouvements,
      pointsDeVente,
      stats: {
        entrees,
        entreesCount: entreesAgg._count._all,
        sorties,
        sortiesCount: sortiesAgg._count._all,
        soldeNet: entrees + sorties,
        total: totalBase,
        filteredTotal,
        limit,
      },
    });
  } catch (error) {
    console.error('Erreur API Mouvements de Stock GET:', error);
    return NextResponse.json(
      { success: false, error: 'Erreur chargement des mouvements de stock' },
      { status: 500 }
    );
  }
}
