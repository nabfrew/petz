// Every address of the web that the game leads to. The sites are long gone; the Internet Archive has them as they were when
// Petz 4 was new, and that is where the links lead: from the menus, the tips at the start, the box about the game, and the pages
// of the Web Fun Pack. Nothing of them is part of the game, and it never loads anything from there by itself.
import { h } from './dom';

export interface Site {
  /** As the game writes it. */
  name: string;
  /** Its first page in the archive: one whose pictures and links mostly work, looked at on 2026-12-28. */
  page: string;
}

const ARCHIVE = 'https://web.archive.org/web';

/** "www.petz.com" in the menus Go To and Web, in two tips at the start and in the box about the game; "Petz.com" in the Web Fun Pack. */
export const PETZ: Site = { name: 'www.petz.com', page: `${ARCHIVE}/20000303190559/http://www.petz.com/central/default.asp` };
/** The site of Babyz, by the same makers: thanked at the end of the box about the game. */
export const BABYZ: Site = { name: 'www.babyz.net', page: `${ARCHIVE}/20000303123828/http://www.babyz.net/` };
/** The Learning Company, which published the game: under the pages of the Web Fun Pack. */
export const LEARNING: Site = { name: 'www.learningco.com', page: `${ARCHIVE}/20000303003603/http://www.learningco.com/` };
/** Mindscape's page of all its "Virtual Life" games: under the pages of the Web Fun Pack. */
export const MINDSCAPE: Site = { name: 'www.mindscapegames.com', page: `${ARCHIVE}/20000229225314/http://www.mindscapegames.com/` };

export const SITES: readonly Site[] = [PETZ, BABYZ, LEARNING, MINDSCAPE];

const AWAY = { target: '_blank', rel: 'noopener noreferrer' } as const;

export const openPage = (address: string): void => h('a', { href: address, ...AWAY }).click();

/** A text of the game's, cut up where it names one of the sites. */
export function sitesIn(text: string): (string | { text: string; site: Site })[] {
  return text.split(/(\bwww\.[a-z]+\.[a-z]+\b)/i).filter(Boolean).map((part) => {
    const site = SITES.find((s) => s.name === part.toLowerCase());
    return site ? { text: part, site } : part;
  });
}

/** The same for the page: the names are links. */
export const withLinks = (text: string): (string | HTMLElement)[] => sitesIn(text).map((part) =>
  (typeof part === 'string' ? part : h('a.pz-link', { href: part.site.page, ...AWAY }, part.text)));

/** The site that a link made by withLinks leads to. */
export const siteOf = (clicked: EventTarget | null): Site | undefined => {
  const link = clicked instanceof Element ? clicked.closest<HTMLAnchorElement>('a.pz-link') : null;
  return link ? SITES.find((s) => s.page === link.href) : undefined;
};
