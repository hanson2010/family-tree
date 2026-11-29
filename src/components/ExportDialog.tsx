'use client';

import * as React from 'react';
import { FileCode2, FileText } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useLocale } from '@/components/LocaleProvider';
import { toExportJson, toGedcom } from '@/lib/export';
import type { Person, Relationship } from '@/types';

interface ExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** The person whose family is exported */
  root: Person | null;
  /** Their family: everyone connected to them, and the relationships between them */
  persons: Person[];
  relationships: Relationship[];
}

/** Save `text` as a file named `name` */
function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Export the selected person's family as GEDCOM or JSON */
export function ExportDialog({ isOpen, onClose, root, persons, relationships }: ExportDialogProps) {
  const { t } = useLocale();
  if (!root) return null;

  const version = process.env.NEXT_PUBLIC_APP_VERSION ?? '';
  const base = `${root.name}-家谱-${new Date().toISOString().slice(0, 10)}`;
  const save = (format: 'gedcom' | 'json') => {
    const date = new Date();
    if (format === 'gedcom') {
      download(`${base}.ged`, toGedcom(persons, relationships, { version, date }), 'text/plain;charset=utf-8');
    } else {
      const json = toExportJson(persons, relationships, { origin: window.location.origin, version, date, rootId: root.id });
      download(`${base}.json`, json, 'application/json');
    }
    onClose();
  };

  const choice = (format: 'gedcom' | 'json', Icon: typeof FileText, title: string, hint: string) => (
    <button
      type="button"
      onClick={() => save(format)}
      className="flex w-full items-start gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent"
    >
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  );

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="confirm">
        <DialogHeader>
          <DialogTitle>{t('exportTree')}</DialogTitle>
          <DialogDescription>
            {t('exportSummary')
              .replace('{name}', root.name)
              .replace('{persons}', String(persons.length))
              .replace('{relationships}', String(relationships.length))}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {choice('gedcom', FileText, t('exportGedcom'), t('exportGedcomHint'))}
          {choice('json', FileCode2, t('exportJson'), t('exportJsonHint'))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
