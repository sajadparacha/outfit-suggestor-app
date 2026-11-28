/**
 * Which wardrobe items a suggestion can be tried on with.
 *
 * Suggestions do not always carry `shirt_id` / `trouser_id` (the AI and
 * wardrobe-only paths often leave them null), but the matched wardrobe items are
 * always present. Try-on therefore falls back to the first matched item so the
 * entry point is not hidden for perfectly valid outfits.
 */
import { OutfitSuggestion } from '../models/OutfitModels';
import { GarmentCategory } from './contracts';

export interface TryOnTargets {
  readonly shirtId: number | null;
  readonly trouserId: number | null;
}

export type TryOnSuggestion = Pick<
  OutfitSuggestion,
  'shirt_id' | 'trouser_id' | 'matching_wardrobe_items'
>;

const isItemId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

function firstMatchedId(
  suggestion: TryOnSuggestion,
  category: 'shirt' | 'trouser'
): number | null {
  const matches = suggestion.matching_wardrobe_items?.[category];
  if (!matches) return null;
  const match = matches.find((item) => isItemId(item.id));
  return match ? match.id : null;
}

export function resolveTryOnTargets(suggestion: TryOnSuggestion | null): TryOnTargets {
  if (!suggestion) return { shirtId: null, trouserId: null };
  const shirtId = isItemId(suggestion.shirt_id)
    ? suggestion.shirt_id
    : firstMatchedId(suggestion, 'shirt');
  const trouserId = isItemId(suggestion.trouser_id)
    ? suggestion.trouser_id
    : firstMatchedId(suggestion, 'trouser');
  return { shirtId, trouserId };
}

export function hasTryOnTargets(targets: TryOnTargets): boolean {
  return targets.shirtId != null || targets.trouserId != null;
}

export function tryOnCategories(targets: TryOnTargets): GarmentCategory[] {
  const categories: GarmentCategory[] = [];
  if (targets.shirtId != null) categories.push('tee');
  if (targets.trouserId != null) categories.push('trousers');
  return categories;
}

/** Deep link for the dressing room, or `null` when there is nothing to wear. */
export function tryOnPath(targets: TryOnTargets): string | null {
  const params = new URLSearchParams();
  if (targets.shirtId != null) params.set('shirt', String(targets.shirtId));
  if (targets.trouserId != null) params.set('trouser', String(targets.trouserId));
  const query = params.toString();
  return query ? `/try-on?${query}` : null;
}
