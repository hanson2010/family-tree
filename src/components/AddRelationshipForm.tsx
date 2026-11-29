'use client';

import * as React from 'react';
import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import type { Relationship, RelationshipFormData, RelationshipType, Person } from '@/types';
import { RelationshipType as RelType } from '@/types';
import { Loader2 } from 'lucide-react';
import { PersonAutocomplete } from '@/components/PersonAutocomplete';
import { DateInputs, FormGrid, RowLabel, RowNote } from '@/components/FormLayout';
import { useLocale } from '@/components/LocaleProvider';
import { relationshipHints } from '@/lib/candidates';
import { RELATIONSHIP_TYPE_DESCRIPTIONS, RELATIONSHIP_TYPE_LABELS } from '@/lib/relationship-labels';

interface RelationshipFormProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  relationship?: Relationship | null;
  persons: Person[];
  /** Ids of persons in at least one relationship; the others are suggested first */
  linkedIds: Set<string>;
  preselectedPersonA?: string;
  preselectedPersonB?: string;
  onSubmit: (data: RelationshipFormData) => Promise<void>;
  onClose: () => void;
}

// Siblings are also known through shared parents; a sibling relationship is for parents not in the tree
const SIBLING_TYPES = [RelType.SIBLING, RelType.HALF_SIBLING];
const DATE_FIELDS = {
  start: { year: 'startYear', month: 'startMonth', day: 'startDay' },
  end: { year: 'endYear', month: 'endMonth', day: 'endDay' },
} as const;

export function AddRelationshipForm({
  isOpen,
  mode,
  relationship,
  persons,
  linkedIds,
  preselectedPersonA,
  preselectedPersonB,
  onSubmit,
  onClose,
}: RelationshipFormProps) {
  const { t } = useLocale();
  const { toast } = useToast();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState<RelationshipFormData>({
    personAId: relationship?.personAId || preselectedPersonA || '',
    personBId: relationship?.personBId || preselectedPersonB || '',
    type: relationship?.type || RelType.PARENT_CHILD,
    startYear: relationship?.startYear || null,
    startMonth: relationship?.startMonth || null,
    startDay: relationship?.startDay || null,
    endYear: relationship?.endYear || null,
    endMonth: relationship?.endMonth || null,
    endDay: relationship?.endDay || null,
  });

  // Reset form when relationship changes
  useEffect(() => {
    if (relationship) {
      setFormData({
        personAId: relationship.personAId,
        personBId: relationship.personBId,
        type: relationship.type,
        startYear: relationship.startYear || null,
        startMonth: relationship.startMonth || null,
        startDay: relationship.startDay || null,
        endYear: relationship.endYear || null,
        endMonth: relationship.endMonth || null,
        endDay: relationship.endDay || null,
      });
    } else {
      setFormData({
        personAId: preselectedPersonA || '',
        personBId: preselectedPersonB || '',
        type: RelType.PARENT_CHILD,
        startYear: null,
        startMonth: null,
        startDay: null,
        endYear: null,
        endMonth: null,
        endDay: null,
      });
    }
  }, [relationship, preselectedPersonA, preselectedPersonB]);

  // Track previous relationship type for clearing start date
  const prevTypeRef = React.useRef<RelationshipType>(formData.type);

  // Auto-fill start date with child's birth date for PARENT_CHILD relationship
  // Clear start date when switching from PARENT_CHILD to other types
  useEffect(() => {
    const prevType = prevTypeRef.current;
    prevTypeRef.current = formData.type;

    if (formData.type === RelType.PARENT_CHILD && formData.personBId && !relationship) {
      // Auto-fill start date with child's birth date
      const child = persons.find(p => p.id === formData.personBId);
      if (child && (child.birthYear || child.birthMonth || child.birthDay)) {
        setFormData(prev => ({
          ...prev,
          startYear: child.birthYear || null,
          startMonth: child.birthMonth || null,
          startDay: child.birthDay || null,
        }));
      }
    } else if (prevType === RelType.PARENT_CHILD && formData.type !== RelType.PARENT_CHILD && !relationship) {
      // Clear start date when switching from PARENT_CHILD to other types
      setFormData(prev => ({
        ...prev,
        startYear: null,
        startMonth: null,
        startDay: null,
      }));
    }
  }, [formData.type, formData.personBId, persons, relationship]);

  const hints = relationshipHints(
    formData.type,
    persons.find((p) => p.id === formData.personAId),
    persons.find((p) => p.id === formData.personBId)
  );

  const handleInputChange = (field: keyof RelationshipFormData, value: string | number | null) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.personAId || !formData.personBId) {
      toast({
        variant: 'destructive',
        title: t('validationError'),
        description: t('chooseTwoPersons'),
      });
      return;
    }

    if (formData.personAId === formData.personBId) {
      toast({
        variant: 'destructive',
        title: t('validationError'),
        description: t('twoDifferentPersons'),
      });
      return;
    }

    setIsSubmitting(true);

    try {
      await onSubmit(formData);
      toast({
        title: mode === 'create' ? t('relationshipCreated') : t('relationshipUpdated'),
        description: t('relationshipSaved'),
      });
      // Reset form after successful submission in create mode
      if (mode === 'create') {
        setFormData({
          personAId: preselectedPersonA || '',
          personBId: preselectedPersonB || '',
          type: RelType.PARENT_CHILD,
          startYear: null,
          startMonth: null,
          startDay: null,
          endYear: null,
          endMonth: null,
          endDay: null,
        });
      }
      onClose();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: t('error'),
        description: error instanceof Error ? error.message : t('failedToSaveRelationship'),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent size="form">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create' ? t('addRelationship') : t('editRelationship')}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <FormGrid>
            <PersonAutocomplete
              inline
              value={formData.personAId}
              onChange={(value) => handleInputChange('personAId', value)}
              persons={persons}
              linkedIds={linkedIds}
              hint={hints.a}
              excludeIds={formData.personBId ? [formData.personBId] : []}
              placeholder={t('searchNamePlaceholder')}
              label={t('relPersonA')}
            />

            <RowLabel htmlFor="relationship-type">{t('relationshipType')}</RowLabel>
            <Select
              value={formData.type}
              onValueChange={(value) => handleInputChange('type', value as RelationshipType)}
            >
              <SelectTrigger id="relationship-type">
                <SelectValue placeholder={t('selectRelationshipType')} />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(RELATIONSHIP_TYPE_LABELS) as RelationshipType[]).map((value) => (
                  <SelectItem key={value} value={value}>
                    <div>
                      <div>{t(RELATIONSHIP_TYPE_LABELS[value])}</div>
                      <div className="text-xs text-muted-foreground">
                        {t(RELATIONSHIP_TYPE_DESCRIPTIONS[value])}
                      </div>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {formData.type && (
              <RowNote>
                <p>{t(RELATIONSHIP_TYPE_DESCRIPTIONS[formData.type])}</p>
                {SIBLING_TYPES.includes(formData.type) && <p>{t('relSiblingHint')}</p>}
              </RowNote>
            )}

            <PersonAutocomplete
              inline
              value={formData.personBId}
              onChange={(value) => handleInputChange('personBId', value)}
              persons={persons}
              linkedIds={linkedIds}
              hint={hints.b}
              excludeIds={formData.personAId ? [formData.personAId] : []}
              placeholder={t('searchNamePlaceholder')}
              label={t('relPersonB')}
            />

            <RowLabel htmlFor="relationship-start">{t('startDate')}</RowLabel>
            <DateInputs
              id="relationship-start"
              value={{ year: formData.startYear, month: formData.startMonth, day: formData.startDay }}
              onChange={(part, value) => handleInputChange(DATE_FIELDS.start[part], value)}
            />

            <RowLabel htmlFor="relationship-end">{t('endDate')}</RowLabel>
            <DateInputs
              id="relationship-end"
              value={{ year: formData.endYear, month: formData.endMonth, day: formData.endDay }}
              onChange={(part, value) => handleInputChange(DATE_FIELDS.end[part], value)}
            />
          </FormGrid>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {t('saving')}
                </>
              ) : (
                t('save')
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
