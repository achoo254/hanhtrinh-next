/** The full address of a public CV, as people share it and as its printed QR code points to. */
export const publicCvUrl = (slug: string): string => `${window.location.origin}/@${slug}`;
