// Approved photos (photos/<ref>/index.json) → absolute URLs on the website, cover first.
// No imports on purpose: used by the Lambda and by site/build.mjs (which runs without the AWS SDK).
export function photoUrls(index, siteUrl) {
  if (!index?.photos?.length || !siteUrl) return null;
  const base = `${siteUrl.replace(/\/$/, "")}/photos/${encodeURIComponent(index.ref)}/`;
  const names = [index.cover, ...index.photos.map((p) => p.name).filter((n) => n !== index.cover)].filter(Boolean);
  return names.map((n) => base + n);
}
