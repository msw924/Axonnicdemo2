const BASE = (import.meta.env.VITE_API_BASE_URL ?? "") as string;
export const api = (path: string): string => `${BASE}${path}`;
