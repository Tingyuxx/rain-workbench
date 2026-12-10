import {
  extractWikiTitles,
  normalizeTitle,
  sortByUpdatedDesc,
  stripCodeFromBody,
  type Note,
  type NoteLinks,
} from './notes-format';

const asciiWord = /[A-Za-z0-9_]/;

function stripWikiLinks(body: string): string {
  return body.replace(/\[\[[^\]]*\]\]/g, ' ');
}

/** ASCII 字母数字标题要求词边界，避免 “Note 1” 命中 “Note 10 / MyNote 1”。 */
function containsMention(body: string, needle: string): boolean {
  if (!needle) return false;
  const hay = stripWikiLinks(stripCodeFromBody(body)).toLowerCase();
  const needLeft = asciiWord.test(needle[0]);
  const needRight = asciiWord.test(needle[needle.length - 1]);

  let index = hay.indexOf(needle);
  while (index !== -1) {
    const before = index > 0 ? hay[index - 1] : '';
    const after =
      index + needle.length < hay.length ? hay[index + needle.length] : '';
    const leftOk = !needLeft || !before || !asciiWord.test(before);
    const rightOk = !needRight || !after || !asciiWord.test(after);
    if (leftOk && rightOk) return true;
    index = hay.indexOf(needle, index + 1);
  }
  return false;
}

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
              containsMention(note.body, targetText),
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
