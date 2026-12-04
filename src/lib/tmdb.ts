import type { MovieItem } from './types';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const API_KEY = import.meta.env.VITE_TMDB_API_KEY;

export function posterUrl(path: string | null, size: 'w185' | 'w342' = 'w185'): string {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : '';
}

export async function searchMovies(query: string): Promise<MovieItem[]> {
  if (!query.trim()) return [];
  const url = `${TMDB_BASE}/search/movie?api_key=${API_KEY}&query=${encodeURIComponent(query)}&include_adult=false`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('TMDB search failed');
  const data = await res.json();

  return (data.results ?? []).slice(0, 8).map((m: any) => ({
    tmdbId: m.id,
    title: m.title,
    year: m.release_date ? m.release_date.slice(0, 4) : 'N/A',
    posterPath: m.poster_path ?? null,
    watched: false,
  }));
}
