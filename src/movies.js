export function insertInReleaseOrder(movies, movie) {
  const index = movie.year ? movies.findIndex((item) => item.year && item.year > movie.year) : -1;
  movies.splice(index < 0 ? movies.length : index, 0, movie);
}

export function pickNextMovie(entries, random = Math.random) {
  const tickets = entries.flatMap((entry) => {
    const unwatched = entry.movies.filter((movie) => !movie.watched);
    return Array(unwatched.length).fill(unwatched[0]);
  });
  return tickets.length ? tickets[Math.floor(random() * tickets.length)] : null;
}
