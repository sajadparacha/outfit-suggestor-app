import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import TryOnEntryButton from './TryOnEntryButton';

jest.mock('../../services/featureFlags', () => ({
  useVirtualTryOnFlag: jest.fn(),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { useVirtualTryOnFlag } = require('../../services/featureFlags');
const mockFlag = useVirtualTryOnFlag as jest.Mock;

describe('TryOnEntryButton', () => {
  it('is hidden while the server flag is off', () => {
    mockFlag.mockReturnValue({ enabled: false, checking: false });
    render(<TryOnEntryButton onClick={jest.fn()} />);
    expect(screen.queryByTestId('try-on-entry')).not.toBeInTheDocument();
  });

  it('is hidden while the capability check is in flight', () => {
    mockFlag.mockReturnValue({ enabled: false, checking: true });
    render(<TryOnEntryButton onClick={jest.fn()} />);
    expect(screen.queryByTestId('try-on-entry')).not.toBeInTheDocument();
  });

  it('opens the dressing room once the flag is enabled', () => {
    const onClick = jest.fn();
    mockFlag.mockReturnValue({ enabled: true, checking: false });
    render(<TryOnEntryButton onClick={onClick} />);
    fireEvent.click(screen.getByTestId('try-on-entry'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
