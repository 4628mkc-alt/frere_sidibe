import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { buildSessionData } from '@/lib/session';

export async function POST(req: NextRequest) {
  try {
    const { adminId, targetId } = await req.json();
    const admin = await prisma.user.findUnique({ where: { id: Number(adminId) } });

    if (!admin || admin.role !== 'ADMIN' || !admin.active) {
      return NextResponse.json({ success: false, error: 'Action réservée à l\'administrateur' }, { status: 403 });
    }

    const target = await prisma.user.findUnique({
      where: { id: Number(targetId) },
      include: { pointVenteDefaut: true },
    });

    if (!target) {
      return NextResponse.json({ success: false, error: 'Utilisateur introuvable' }, { status: 404 });
    }

    if (!target.active) {
      return NextResponse.json({ success: false, error: 'Ce compte utilisateur est désactivé' }, { status: 403 });
    }

    if (target.role === 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Impossible de se connecter en tant qu\'un administrateur' }, { status: 400 });
    }

    console.info(`[IMPERSONATION] admin #${admin.id} (${admin.login}) -> utilisateur #${target.id} (${target.login}) à ${new Date().toISOString()}`);

    return NextResponse.json({ success: true, user: buildSessionData(target) });
  } catch (error) {
    console.error('Erreur API impersonate:', error);
    return NextResponse.json({ success: false, error: 'Erreur serveur' }, { status: 500 });
  }
}
