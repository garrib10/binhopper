import { Link } from 'react-router-dom';
import { FlashNotice, useFlashState } from './FlashNotice';

/** Set by the add form on the page it returns to (Collection rule 1, #180 B2). */
export interface JustAdded { added: number; title: string; leftWishlist?: boolean; stillWanted?: boolean; needsCondition?: boolean }

/** This visit only: a reload or Back doesn't show it again (SPEC › Messages). */
export function useJustAdded(): JustAdded | null {
  return useFlashState((state) => typeof state.added === 'number' ? state as unknown as JustAdded : null);
}

/** "Added … to your collection", what happened to the wishlist (rule 6), and a way to the new copy. */
export function AddedNotice({ added }: { added: JustAdded }) {
  return <FlashNotice tone="ok">
    Added {added.title} to your collection.
    {added.leftWishlist && ' It moved off your wishlist.'}
    {added.stillWanted && ' It stays on your wishlist for the other pressing you want.'}
    {' '}<Link to={`/collection/${added.added}`}>{added.needsCondition ? 'Add its condition' : 'Edit your copy'}</Link>
  </FlashNotice>;
}
