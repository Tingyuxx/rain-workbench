import {
  extractWikiTitles,
  normalizeTitle,
  sortByUpdatedDesc,
  stripCodeFromBody,
  type Note,
  type NoteLinks,
} from './notes-format';

export function buildLinks(all: Note[], id: string): NoteLinks {
  const target = all.find((note) => note.id === id);
  if (!target) throw new Error('无效的笔记 id');

  const byTitle = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const note of all) {
    const key = normalizeTitle(note.title);
    if (!key) continue;
    if (byTitle.has(key)) ambiguous.add(key);
    else byTitle.set(key, note.id);
  }

  const outgoing = extractWikiTitles(target.body).map((title) => {
    const key = normalizeTitle(title);
    return {
      title,
      id: ambiguous.has(key) ? null : byTitle.get(key) ?? null,
      ambiguous: ambiguous.has(key),
    };
  });

  const targetKey = normalizeTitle(target.title);
  const backlinks = all
    .filter(
      (note) =>
        note.id !== id &&
        Boolean(targetKey) &&
        extractWikiTitles(note.body).some(
          (title) => normalizeTitle(title) === targetKey,
        ),
    )
    .map(({ body: _body, ...summary }) => summary);

  // 未链接提及：正文出现标题文本但不是 [[双链]]
  const backlinkIds = new Set(backlinks.map((note) => note.id));
  const targetText = target.title.trim().toLowerCase();
  const mentions =
    targetText.length >= 2
      ? all
          .filter(
            (note) =>
              note.id !== id &&
              !backlinkIds.has(note.id) &&
              stripCodeFromBody(note.body).toLowerCase().includes(targetText),
          )
          .map(({ body: _body, ...summary }) => summary)
      : [];

  return {
    outgoing,
    backlinks: sortByUpdatedDesc(backlinks),
    // 先按更新时间排序，再取前 20 条
    mentions: sortByUpdatedDesc(mentions).slice(0, 20),
  };
}
