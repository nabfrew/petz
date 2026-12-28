// The photo dialog stands beside the game, and has a button for each of the pets that are here.

/** Who is here has changed. (Before the next frame the dialog looks again: session/photo.ts.) */
export function postPhoto({ session }: { readonly session?: unknown }): void {
  const game = (session ?? null) as { readonly dlg?: { readonly photoThere?: number }; photoPost?: boolean } | null;
  if (game?.dlg?.photoThere) game.photoPost = true;
}
