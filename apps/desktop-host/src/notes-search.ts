import type { Note } from './notes-format';

type TermKind = 'text' | 'phrase' | 'tag' | 'title' | 'property' | 'regex';

interface SearchTerm {
  negate: boolean;
  kind: TermKind;
  value?: string;
  key?: string;
  regex?: RegExp;
}

const MAX_QUERY_LENGTH = 500;
const MAX_TERMS = 100;
const MAX_REGEX_LENGTH = 200;

function readQuoted(
  input: string,
  start: number,
): { value: string; next: number } | null {
  let value = '';
  for (let index = start + 1; index < input.length; index += 1) {
    const char = input[index];
    if (char === '\\' && index + 1 < input.length) {
      value += input[index + 1];
      index += 1;
      continue;
    }
    if (char === '"') return { value, next: index + 1 };
    value += char;
  }
  return null;
}

function readRegexEnd(input: string, start: number): number {
  for (let index = start; index < input.length; index += 1) {
    if (input[index] === '\\') {
      index += 1;
      continue;
    }
    if (input[index] === '/') return index;
  }
  return -1;
}

function hasNestedQuantifier(pattern: string): boolean {
  // 粗略拦截 (a+)+、(a*)* 、(a{1,}){2,} 这类可导致灾难回溯的写法
  return (
    /\([^()]*[+*][^()]*\)[+*{]/.test(pattern) ||
    /\([^()]*\{[^}]*\}[^()]*\)[+*{]/.test(pattern)
  );
}

function compileRegex(pattern: string, flags: string): RegExp | null {
  if (hasNestedQuantifier(pattern)) return null;
  try {
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

export function parseQuery(query: string): SearchTerm[] {
  const input = query.slice(0, MAX_QUERY_LENGTH);
  const terms: SearchTerm[] = [];
  let index = 0;

  while (index < input.length) {
    while (index < input.length && /\s/.test(input[index])) index += 1;
    if (index >= input.length) break;
    // 条件过多时直接报错，避免静默丢弃条件导致结果变宽
    if (terms.length >= MAX_TERMS) throw new Error('查询条件过多');

    let negate = false;
    if (
      input[index] === '-' &&
      index + 1 < input.length &&
      !/\s/.test(input[index + 1])
    ) {
      negate = true;
      index += 1;
    }

    if (input[index] === '"') {
      const quoted = readQuoted(input, index);
      if (quoted && quoted.value.trim()) {
        terms.push({
          negate,
          kind: 'phrase',
          value: quoted.value.trim().toLowerCase(),
        });
        index = quoted.next;
        continue;
      }
    }

    if (input[index] === '/') {
      const end = readRegexEnd(input, index + 1);
      if (end > 0) {
        const pattern = input.slice(index + 1, end);
        let flags = '';
        let next = end + 1;
        if (input[next] === 'i') {
          flags = 'i';
          next += 1;
        }
        const regex =
          pattern.length <= MAX_REGEX_LENGTH
            ? compileRegex(pattern, flags)
            : null;
        if (regex) {
          terms.push({ negate, kind: 'regex', regex });
          index = next;
          continue;
        }
      }
    }

    if (input[index] === '[') {
      const end = input.indexOf(']', index + 1);
      if (end > 0) {
        const inner = input.slice(index + 1, end).trim();
        const colon = inner.indexOf(':');
        if (colon > 0) {
          const key = inner.slice(0, colon).trim();
          const value = inner.slice(colon + 1).trim().toLowerCase();
          if (key) {
            terms.push({
              negate,
              kind: 'property',
              key,
              value: value || undefined,
            });
          }
        } else if (inner) {
          terms.push({ negate, kind: 'property', key: inner });
        }
        index = end + 1;
        continue;
      }
    }

    // 支持 tag:"带空格的标签" 这类前缀 + 引号写法
    const quotedPrefix = input
      .slice(index)
      .match(/^(tag|title|path):"/i);
    if (quotedPrefix) {
      const quoteStart = index + quotedPrefix[0].length - 1;
      const quoted = readQuoted(input, quoteStart);
      if (quoted && quoted.value.trim()) {
        terms.push({
          negate,
          kind: quotedPrefix[1].toLowerCase() === 'tag' ? 'tag' : 'title',
          value: quoted.value.trim().toLowerCase(),
        });
        index = quoted.next;
        continue;
      }
    }

    let end = index;
    while (end < input.length && !/\s/.test(input[end])) end += 1;
    const word = input.slice(index, end);
    index = end;

    if (word === '-') continue;

    const prefixed = word.match(/^(tag|title|path):(.+)$/i);
    if (prefixed) {
      let value = prefixed[2];
      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1);
      }
      terms.push({
        negate,
        kind: prefixed[1].toLowerCase() === 'tag' ? 'tag' : 'title',
        value: value.toLowerCase(),
      });
    } else {
      terms.push({ negate, kind: 'text', value: word.toLowerCase() });
    }
  }

  return terms;
}

function matchesTerm(note: Note, term: SearchTerm): boolean {
  const title = note.title.toLowerCase();
  const body = note.body.toLowerCase();
  const tags = note.tags.map((tag) => tag.toLowerCase());

  switch (term.kind) {
    case 'text':
    case 'phrase': {
      const value = term.value ?? '';
      return (
        title.includes(value) ||
        body.includes(value) ||
        tags.some((tag) => tag.includes(value))
      );
    }
    case 'tag':
      return tags.includes(term.value ?? '');
    case 'title':
      return title.includes(term.value ?? '');
    case 'regex':
      return term.regex ? term.regex.test(note.title) || term.regex.test(note.body) : false;
    case 'property': {
      const key = term.key ?? '';
      if (!Object.prototype.hasOwnProperty.call(note.properties, key)) {
        return false;
      }
      if (!term.value) return true;
      return note.properties[key].toLowerCase().includes(term.value);
    }
    default:
      return false;
  }
}

export function matchesQuery(note: Note, terms: SearchTerm[]): boolean {
  return terms.every((term) => {
    const matched = matchesTerm(note, term);
    return term.negate ? !matched : matched;
  });
}
