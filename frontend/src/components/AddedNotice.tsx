import { Link, useLocation } from 'react-router-dom';

/** Set by the add form on the page it returns to (Collection rule 1, #180 B2). */
export interface JustAdded { added: number; title: string; leftWishlist?: boolean; stillWanted?: boolean; needsCondition?: boolean }

export function useJustAdded(): JustAdded | null {
  const state = useLocation().state as Partial<JustAdded> | null;
  return typeof state?.added === 'number' ? state as JustAdded : null;
}

/** "Added … to your collection", what happened to the wishlist (rule 6), and a way to the new copy. */
export function AddedNotice({ added }: { added: JustAdded }) {
  return <p className="notice notice--ok" role="status">
    Added {added.title} to your collection.
    {added.leftWishlist && ' It moved off your wishlist.'}
    {added.stillWanted && ' It stays on your wishlist for the other pressing you want.'}
    {' '}<Link to={`/collection/${added.added}`}>{added.needsCondition ? 'Add its condition' : 'Edit your copy'}</Link>
  </p>;
}
