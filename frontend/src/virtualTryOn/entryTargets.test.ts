import {
  hasTryOnTargets,
  resolveTryOnTargets,
  tryOnCategories,
  tryOnPath,
  type TryOnSuggestion,
} from './entryTargets';

const matching = (shirtIds: number[], trouserIds: number[]) => ({
  shirt: shirtIds.map((id) => ({ id, category: 'shirt', color: null, description: null, image_data: null })),
  trouser: trouserIds.map((id) => ({
    id,
    category: 'trouser',
    color: null,
    description: null,
    image_data: null,
  })),
  blazer: [],
  shoes: [],
  belt: [],
});

describe('resolveTryOnTargets', () => {
  it('prefers explicit category ids', () => {
    const suggestion: TryOnSuggestion = {
      shirt_id: 12,
      trouser_id: 34,
      matching_wardrobe_items: matching([99], [98]),
    };
    expect(resolveTryOnTargets(suggestion)).toEqual({ shirtId: 12, trouserId: 34 });
  });

  it('falls back to the first matched wardrobe item when ids are null', () => {
    const suggestion: TryOnSuggestion = {
      shirt_id: null,
      trouser_id: null,
      matching_wardrobe_items: matching([7, 8], [21, 22]),
    };
    expect(resolveTryOnTargets(suggestion)).toEqual({ shirtId: 7, trouserId: 21 });
  });

  it('returns nulls when nothing is linked', () => {
    expect(resolveTryOnTargets({ shirt_id: null, trouser_id: null })).toEqual({
      shirtId: null,
      trouserId: null,
    });
    expect(resolveTryOnTargets(null)).toEqual({ shirtId: null, trouserId: null });
  });

  it('ignores non-positive and non-integer ids', () => {
    const suggestion = {
      shirt_id: 0,
      trouser_id: -3,
      matching_wardrobe_items: matching([0, -1, 42], []),
    } as unknown as TryOnSuggestion;
    expect(resolveTryOnTargets(suggestion)).toEqual({ shirtId: 42, trouserId: null });
  });
});

describe('try-on entry helpers', () => {
  it('detects whether anything is wearable', () => {
    expect(hasTryOnTargets({ shirtId: null, trouserId: null })).toBe(false);
    expect(hasTryOnTargets({ shirtId: 3, trouserId: null })).toBe(true);
  });

  it('maps targets to garment categories', () => {
    expect(tryOnCategories({ shirtId: 3, trouserId: null })).toEqual(['tee']);
    expect(tryOnCategories({ shirtId: 3, trouserId: 4 })).toEqual(['tee', 'trousers']);
  });

  it('builds a deep link with only the available slots', () => {
    expect(tryOnPath({ shirtId: 3, trouserId: null })).toBe('/try-on?shirt=3');
    expect(tryOnPath({ shirtId: 3, trouserId: 4 })).toBe('/try-on?shirt=3&trouser=4');
    expect(tryOnPath({ shirtId: null, trouserId: null })).toBeNull();
  });
});
