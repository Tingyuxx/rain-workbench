import type { NoteLinks } from './types';

interface NoteLinksProps {
  links: NoteLinks | null;
  onOpen: (id: string) => void;
  onCreate: (title: string) => void;
}

export function NoteLinks({ links, onOpen, onCreate }: NoteLinksProps) {
  if (!links) return null;

  const hasLinks =
    links.backlinks.length > 0 ||
    links.outgoing.length > 0 ||
    links.mentions.length > 0;
  if (!hasLinks) {
    return (
      <p className="notes-links-empty">
        用 <code>[[笔记标题]]</code> 可以链接到其他笔记
      </p>
    );
  }

  return (
    <div className="notes-links">
      {links.backlinks.length > 0 && (
        <section data-testid="notes-backlinks">
          <h3>
            反向链接
            <span className="notes-links-count">{links.backlinks.length}</span>
          </h3>
          <div className="notes-links-list">
            {links.backlinks.map((note) => (
              <button
                key={note.id}
                className="notes-link-item"
                data-testid={`notes-backlink-${note.id}`}
                onClick={() => onOpen(note.id)}
              >
                <strong>{note.title}</strong>
                {note.excerpt && <small>{note.excerpt}</small>}
              </button>
            ))}
          </div>
        </section>
      )}

      {links.mentions.length > 0 && (
        <section data-testid="notes-mentions">
          <h3>
            未链接提及
            <span className="notes-links-count">{links.mentions.length}</span>
          </h3>
          <div className="notes-links-list">
            {links.mentions.map((note) => (
              <button
                key={note.id}
                className="notes-link-item"
                data-testid={`notes-mention-${note.id}`}
                onClick={() => onOpen(note.id)}
              >
                <strong>{note.title}</strong>
                {note.excerpt && <small>{note.excerpt}</small>}
              </button>
            ))}
          </div>
        </section>
      )}

      {links.outgoing.length > 0 && (
        <section data-testid="notes-outgoing">
          <h3>链接到</h3>
          <div className="notes-links-list">
            {links.outgoing.map((link) =>
              link.id ? (
                <button
                  key={link.title}
                  className="notes-link-item"
                  data-testid={`notes-outlink-${link.id}`}
                  onClick={() => onOpen(link.id!)}
                >
                  <strong>{link.title}</strong>
                </button>
              ) : link.ambiguous ? (
                <div key={link.title} className="notes-link-missing">
                  <span>{link.title}</span>
                  <span className="notes-link-ambiguous">重名，无法自动打开</span>
                </div>
              ) : (
                <div key={link.title} className="notes-link-missing">
                  <span>{link.title}</span>
                  <button onClick={() => onCreate(link.title)}>新建</button>
                </div>
              ),
            )}
          </div>
        </section>
      )}
    </div>
  );
}
