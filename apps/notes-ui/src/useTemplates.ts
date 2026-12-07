import { useCallback, useEffect, useState } from 'react';
import { invoke } from './rpc';
import { errorMessage } from './notes-utils';
import type { NoteTemplate } from './types';

export function useTemplates() {
  const [templates, setTemplates] = useState<NoteTemplate[]>([]);
  const [error, setError] = useState('');

  const reload = useCallback(async (): Promise<NoteTemplate[]> => {
    try {
      const result = await invoke<{ templates: NoteTemplate[] }>(
        'notes.templates',
        { action: 'list' },
      );
      const list = result?.templates ?? [];
      setTemplates(list);
      setError('');
      return list;
    } catch (loadError) {
      setError(errorMessage(loadError));
      return [];
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function save(input: {
    id?: string;
    name: string;
    body: string;
  }): Promise<NoteTemplate | null> {
    try {
      const result = await invoke<{ template: NoteTemplate }>(
        'notes.templates',
        { action: 'save', ...input },
      );
      setError('');
      await reload();
      return result?.template ?? null;
    } catch (saveError) {
      setError(errorMessage(saveError));
      return null;
    }
  }

  async function remove(id: string): Promise<void> {
    try {
      await invoke('notes.templates', { action: 'delete', id });
      setError('');
      await reload();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  return { templates, error, setError, reload, save, remove };
}
