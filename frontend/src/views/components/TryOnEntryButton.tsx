import React from 'react';
import { useVirtualTryOnFlag } from '../../services/featureFlags';

interface TryOnEntryButtonProps {
  onClick: () => void;
}

/**
 * "Try on" entry point. Renders nothing unless the authenticated capability
 * endpoint reports `virtual_try_on_enabled: true`, so a disabled rollout never
 * exposes a dead control or loads try-on code.
 */
const TryOnEntryButton: React.FC<TryOnEntryButtonProps> = ({ onClick }) => {
  const { enabled } = useVirtualTryOnFlag();
  if (!enabled) return null;
  return (
    <button
      type="button"
      data-testid="try-on-entry"
      onClick={onClick}
      className="rounded-full border border-teal-300/50 px-4 py-2 text-sm font-medium text-teal-100 hover:bg-teal-300/10"
    >
      Try on
    </button>
  );
};

export default TryOnEntryButton;
