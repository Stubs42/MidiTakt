// The count of the chords of a song for the table of Progress (scripts/corpus/build.ts): each chord once per song that plays it (the ranking counts songs, not plays), for all songs
// and for each genre of the song.

/** Count the chords of one song: `uni[c]` + 1 for each distinct chord `c` of `chords` (the breaks `|` left out), and `uniG` for each of the song's genres (`genreCount`: the length of a genre list). */
export function countSong(t: { uni: Record<string, number>; uniG: Map<string, number[]> }, chords: string[], genres: number[], genreCount: number): void {
  for (const c of new Set(chords.filter((x) => x !== "|"))) {
    t.uni[c] = (t.uni[c] ?? 0) + 1;
    if (genres.length === 0) continue;
    let v = t.uniG.get(c);
    if (!v) t.uniG.set(c, (v = new Array<number>(genreCount).fill(0)));
    for (const g of genres) v[g]++;
  }
}
