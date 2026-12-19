export function getActorId(req: Request): number | null {
  const raw = req.headers.get('x-utilisateur-id');
  const id = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(id) && id > 0 ? id : null;
}
