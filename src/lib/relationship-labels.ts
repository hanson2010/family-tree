import { RelationshipType } from '@/types';
import type { TranslationKey } from '@/lib/i18n';

/** Relationship type names, in the order of the type list in the relationship dialogs */
export const RELATIONSHIP_TYPE_LABELS: Record<RelationshipType, TranslationKey> = {
  [RelationshipType.PARENT_CHILD]: 'relParentChild',
  [RelationshipType.SPOUSE]: 'relSpouse',
  [RelationshipType.CONCUBINE]: 'relConcubine',
  [RelationshipType.BETROTHED]: 'relBetrothed',
  [RelationshipType.PARTNER]: 'relPartner',
  [RelationshipType.ADOPTIVE_PARENT]: 'relAdoptiveParent',
  [RelationshipType.FOSTER_PARENT]: 'relFosterParent',
  [RelationshipType.SIBLING]: 'relSibling',
  [RelationshipType.HALF_SIBLING]: 'relHalfSibling',
  [RelationshipType.SWORN_SIBLING]: 'relSwornSibling',
};

/** What a type says about persons A (甲) and B (乙) */
export const RELATIONSHIP_TYPE_DESCRIPTIONS: Record<RelationshipType, TranslationKey> = {
  [RelationshipType.PARENT_CHILD]: 'relParentChildDesc',
  [RelationshipType.SPOUSE]: 'relSpouseDesc',
  [RelationshipType.CONCUBINE]: 'relConcubineDesc',
  [RelationshipType.BETROTHED]: 'relBetrothedDesc',
  [RelationshipType.PARTNER]: 'relPartnerDesc',
  [RelationshipType.ADOPTIVE_PARENT]: 'relAdoptiveParentDesc',
  [RelationshipType.FOSTER_PARENT]: 'relFosterParentDesc',
  [RelationshipType.SIBLING]: 'relSiblingDesc',
  [RelationshipType.HALF_SIBLING]: 'relHalfSiblingDesc',
  [RelationshipType.SWORN_SIBLING]: 'relSwornSiblingDesc',
};
