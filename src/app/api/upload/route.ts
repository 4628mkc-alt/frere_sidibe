import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { getFallbackUploadsDir, getPrimaryUploadsDir } from '@/lib/settingsStore';

export const dynamic = 'force-dynamic';

const ALLOWED_EXTENSIONS: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
};

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/x-icon': '.ico',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
};

/** Sert une image produit uploadée dynamiquement (fonctionne aussi en `next start`). */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawFile = searchParams.get('file');
    if (!rawFile) {
      return NextResponse.json({ success: false, error: 'Paramètre file requis' }, { status: 400 });
    }

    const safeName = path.basename(rawFile);
    const ext = path.extname(safeName).toLowerCase();
    const contentType = ALLOWED_EXTENSIONS[ext] || 'application/octet-stream';

    const candidates = [
      path.join(getPrimaryUploadsDir(), safeName),
      path.join(getFallbackUploadsDir(), safeName),
    ];

    const foundPath = candidates.find((p) => fs.existsSync(p));
    if (!foundPath) {
      return NextResponse.json({ success: false, error: 'Image introuvable' }, { status: 404 });
    }

    const fileBuffer = fs.readFileSync(foundPath);
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (error) {
    console.error('Erreur GET Image:', error);
    return NextResponse.json({ success: false, error: 'Erreur lecture image' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const contentTypeHeader = request.headers.get('content-type') || '';

    // Support optionnel Data URL JSON
    if (contentTypeHeader.includes('application/json')) {
      const body = await request.json();
      const imageDataUrl = typeof body?.imageDataUrl === 'string' ? body.imageDataUrl : '';
      if (!imageDataUrl.startsWith('data:image/')) {
        return NextResponse.json(
          { success: false, error: 'Format Data URL image invalide' },
          { status: 400 }
        );
      }
      return NextResponse.json({
        success: true,
        url: imageDataUrl,
        fileName: `inline_${Date.now()}.jpg`,
      });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json(
        { success: false, error: 'Aucun fichier fourni' },
        { status: 400 }
      );
    }

    const mimeType = (file.type || '').toLowerCase();
    const rawExt = path.extname(file.name || '').toLowerCase();
    const isValidMime = mimeType.startsWith('image/');
    const isValidExt = Boolean(ALLOWED_EXTENSIONS[rawExt]);

    if (!isValidMime && !isValidExt) {
      return NextResponse.json(
        { success: false, error: 'Le fichier doit être une image (JPG, PNG, WebP, GIF...)' },
        { status: 400 }
      );
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    if (buffer.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Le fichier image sélectionné est vide' },
        { status: 400 }
      );
    }

    const originalName = (file.name || 'image').replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = isValidExt ? rawExt : MIME_TO_EXT[mimeType] || '.jpg';
    const baseName = path.basename(originalName, path.extname(originalName)) || 'image';
    const fileName = `${Date.now()}_${baseName}${ext}`;
    const resolvedMime = isValidMime ? mimeType : ALLOWED_EXTENSIONS[ext] || 'image/jpeg';

    // 1. Tenter d'écrire sur disque local (dev / VPS) et servir via /api/upload?file=...
    try {
      const uploadsDir = getPrimaryUploadsDir();
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
      return NextResponse.json({
        success: true,
        url: `/api/upload?file=${encodeURIComponent(fileName)}`,
        fileName,
      });
    } catch {
      // 2. Système de fichiers en lecture seule (ex: Vercel /var/task -> EROFS) :
      //    retourner une Data URL directement stockable en base (PostgreSQL produits.image_url)
      const dataUrl = `data:${resolvedMime};base64,${buffer.toString('base64')}`;
      return NextResponse.json({
        success: true,
        url: dataUrl,
        fileName,
      });
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Erreur lors du téléchargement de l\'image';
    console.error('Erreur Upload Image:', error);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
